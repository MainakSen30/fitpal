import type { ConnectivityState } from './connectivity';
import {
  createWorkoutDraftStorage,
  createProvisionalSetId,
  isProvisionalSetId,
  isServerWorkoutSetId,
  WORKOUT_DRAFT_SCHEMA_VERSION,
  type WorkoutDraftDocument,
  type WorkoutDraftOperation,
  type WorkoutDraftOperationState,
  type WorkoutDraftStorageController,
} from './workout-draft-storage';
import { readLocalDraftOwnerForOfflineScope, resolveLocalDraftAccess } from './workout-draft-owner';
import type { WorkoutDraftOwnerStorageLike } from './workout-draft-owner';
import type { OfflineWorkoutAuthorizationCapability } from './offline-workout-authorization';
import { isValidOfflineWorkoutAuthorizationCapability } from './offline-workout-authorization-storage';
import type { Workout, WorkoutExercise, WorkoutSet } from './workout';

export type WorkoutDraftSnapshot = { workout: Workout; exercises: WorkoutExercise[] };

export type WorkoutMutationType = 'update-set' | 'add-set' | 'complete-workout';

export type WorkoutMutationOutcome =
  | { kind: 'persisted-pending'; operationId: string; snapshot: WorkoutDraftSnapshot }
  | { kind: 'server-confirmed'; operationId: string; snapshot: WorkoutDraftSnapshot }
  | { kind: 'rejected'; reason: string; error?: unknown; operationId?: string; snapshot?: WorkoutDraftSnapshot };

export type UpdateSetInput = {
  type: 'update-set';
  workoutId: string;
  setId: string;
  completed: boolean;
  /** Current snapshot seed if no local draft exists. */
  snapshot: WorkoutDraftSnapshot;
};

export type AddSetInput = {
  type: 'add-set';
  workoutId: string;
  workoutExerciseId: string;
  reps?: number;
  weightKg?: number;
  snapshot: WorkoutDraftSnapshot;
};

export type CompleteWorkoutInput = {
  type: 'complete-workout';
  workoutId: string;
  snapshot: WorkoutDraftSnapshot;
};

export type WorkoutMutationInput = UpdateSetInput | AddSetInput | CompleteWorkoutInput;

export type WorkoutServerApi = {
  updateWorkoutSet: (workoutId: string, setId: string, data: { completed: boolean }) => Promise<unknown>;
  addWorkoutSet: (
    workoutId: string,
    workoutExerciseId: string,
    data: { reps?: number; weightKg?: number; clientOpId: string },
  ) => Promise<{ id?: string; setNumber?: number; reps?: number | null; weightKg?: string | null; completed?: boolean; workoutExerciseId?: string } | undefined>;
  completeWorkout: (workoutId: string) => Promise<unknown>;
};

export type WorkoutMutationCoordinatorDeps = {
  storage: WorkoutDraftStorageController;
  ownerStore?: WorkoutDraftOwnerStorageLike;
  api: WorkoutServerApi;
  now: () => number;
  generateId: () => string;
  getConnectivity: () => ConnectivityState;
  /** Server-resolved authenticated user id, or null when not server-authenticated. */
  getServerUserId: () => string | null | undefined;
  /** True only when the session is server-authenticated. */
  isServerAuthenticated: () => boolean;
  /**
   * Current in-memory restricted capability, if the caller is in offline
   * recovery. Never persisted. Absent/expired/invalidated capabilities cannot
   * authorize a mutation; restricted mode is read-only in this phase.
   */
  getRestrictedCapability?: () => OfflineWorkoutAuthorizationCapability | null;
};

export type RestrictedDraftReadOutcome =
  | { kind: 'ok'; document: WorkoutDraftDocument }
  | { kind: 'rejected'; reason: string };

type QueueState = { tail: Promise<void> };
const userTails = new Map<string, QueueState>();

function enqueueUser<T>(userId: string, op: () => Promise<T>): Promise<T> {
  const q = userTails.get(userId) ?? { tail: Promise.resolve() };
  userTails.set(userId, q);
  const run = q.tail.then(op, op);
  q.tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function cloneSnapshot(snapshot: WorkoutDraftSnapshot): WorkoutDraftSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as WorkoutDraftSnapshot;
}

function snapshotsForSameWorkout(doc: WorkoutDraftDocument, workoutId: string): boolean {
  return doc.workoutSnapshot?.workout.id === workoutId;
}

function ensureSnapshot(doc: WorkoutDraftDocument | null, input: WorkoutMutationInput): WorkoutDraftSnapshot | null {
  if (doc?.workoutSnapshot) {
    if (doc.workoutSnapshot.workout.id !== input.workoutId) return null;
    return cloneSnapshot(doc.workoutSnapshot);
  }
  if (input.snapshot.workout.id !== input.workoutId) return null;
  return cloneSnapshot(input.snapshot);
}

/**
 * Storage keeps an ordering floor that advances even when a write fails, so a
 * retry must mint a revision above it or it is rejected as stale forever.
 */
function nextWriteRevision(
  storage: WorkoutDraftStorageController,
  userId: string,
  doc: WorkoutDraftDocument | null,
): number {
  const persisted = doc?.revision ?? 0;
  const floor = storage._getLatestKnownRevision(userId) ?? 0;
  return Math.max(persisted, floor) + 1;
}

function applyUpdateSet(snapshot: WorkoutDraftSnapshot, input: UpdateSetInput): WorkoutDraftSnapshot | 'missing' {
  let found = false;
  const exercises = snapshot.exercises.map((ex) => ({
    ...ex,
    sets: ex.sets.map((s) => {
      if (s.id !== input.setId) return s;
      found = true;
      return { ...s, completed: input.completed };
    }),
  }));
  if (!found) return 'missing';
  return { workout: snapshot.workout, exercises };
}

function applyAddSet(
  snapshot: WorkoutDraftSnapshot,
  input: AddSetInput,
  provisionalSetId: string,
): WorkoutDraftSnapshot | 'missing' {
  let found = false;
  const exercises = snapshot.exercises.map((ex) => {
    if (ex.id !== input.workoutExerciseId) return ex;
    found = true;
    const nextSetNumber = ex.sets.reduce((m, s) => Math.max(m, s.setNumber), 0) + 1;
    const newSet: WorkoutSet = {
      id: provisionalSetId,
      workoutExerciseId: ex.id,
      setNumber: nextSetNumber,
      reps: input.reps ?? null,
      weightKg: input.weightKg != null ? String(input.weightKg) : null,
      completed: false,
    };
    return { ...ex, sets: [...ex.sets, newSet] };
  });
  if (!found) return 'missing';
  return { workout: snapshot.workout, exercises };
}

function applyCompleteWorkout(snapshot: WorkoutDraftSnapshot): WorkoutDraftSnapshot {
  // completedAt is set only when the server-confirmed transition is persisted.
  return {
    workout: { ...snapshot.workout, status: 'completed' },
    exercises: snapshot.exercises,
  };
}

function findSet(snapshot: WorkoutDraftSnapshot, setId: string): { exercise: WorkoutExercise; set: WorkoutSet } | null {
  for (const ex of snapshot.exercises) {
    for (const s of ex.sets) {
      if (s.id === setId) return { exercise: ex, set: s };
    }
  }
  return null;
}

export function classifyWorkoutApiError(error: unknown): 'network' | 'unauthorized' | 'validation' | 'conflict' | 'server' | 'unknown' {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 400 || status === 404 || status === 422) return 'validation';
  if (status === 409) return 'conflict';
  if (status !== undefined && status >= 500) return 'server';
  if (status === undefined) {
    // Axios network/no-response errors have no status.
    const code = (error as { code?: string } | null)?.code;
    const message = error instanceof Error ? error.message : String(error);
    if (code === 'ERR_NETWORK' || /network/i.test(message) || /timeout/i.test(message)) return 'network';
    return 'unknown';
  }
  return 'unknown';
}

export function isAmbiguousWorkoutApiError(error: unknown): boolean {
  const kind = classifyWorkoutApiError(error);
  // Network/timeout/unknown(no response) are ambiguous (request may have reached server).
  // 5xx is also treated as ambiguous for side-effecting mutations (server may have applied).
  return kind === 'network' || kind === 'unknown' || kind === 'server';
}

function isDefinitiveRejection(error: unknown): boolean {
  const kind = classifyWorkoutApiError(error);
  return kind === 'unauthorized' || kind === 'validation' || kind === 'conflict';
}

function buildDocument(
  userId: string,
  revision: number,
  savedAt: number,
  snapshot: WorkoutDraftSnapshot,
  pendingOperations: WorkoutDraftOperation[],
): WorkoutDraftDocument {
  return {
    schemaVersion: WORKOUT_DRAFT_SCHEMA_VERSION,
    userId,
    revision,
    savedAt,
    workoutSnapshot: snapshot,
    pendingOperations,
  };
}

async function persistOrReject(
  storage: WorkoutDraftStorageController,
  doc: WorkoutDraftDocument,
): Promise<{ ok: true } | { ok: false; reason: string; error?: unknown }> {
  const res = await storage.write(doc);
  if (res.kind === 'ok') return { ok: true };
  if (res.kind === 'stale') return { ok: false, reason: `stale-write (latest ${res.latestKnownRevision})` };
  if (res.kind === 'invalid') return { ok: false, reason: `invalid:${res.reason}` };
  return { ok: false, reason: 'storage-error', error: res.error };
}

function hasBlockingOps(doc: WorkoutDraftDocument | null): boolean {
  // Any recorded op (pending/ambiguous/rejected/confirmed_unfinalized) blocks direct bypass.
  return (doc?.pendingOperations.length ?? 0) > 0;
}

function removeOp(ops: WorkoutDraftOperation[], opIndex: number): WorkoutDraftOperation[] {
  return ops.filter((_, i) => i !== opIndex);
}

function replaceOpAt(ops: WorkoutDraftOperation[], opIndex: number, next: WorkoutDraftOperation): WorkoutDraftOperation[] {
  return ops.map((op, i) => (i === opIndex ? next : op));
}

function replaceProvisionalSetIdEverywhere(
  snapshot: WorkoutDraftSnapshot,
  ops: WorkoutDraftOperation[],
  provisionalId: string,
  serverSetId: string,
): { snapshot: WorkoutDraftSnapshot; ops: WorkoutDraftOperation[] } {
  const nextSnapshot: WorkoutDraftSnapshot = {
    workout: snapshot.workout,
    exercises: snapshot.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => (s.id === provisionalId ? { ...s, id: serverSetId } : s)),
    })),
  };
  const nextOps = ops.map((op) => {
    if (op.type === 'update-set' && op.setId === provisionalId) {
      return { ...op, setId: serverSetId };
    }
    return op;
  });
  return { snapshot: nextSnapshot, ops: nextOps };
}

export function createWorkoutMutationCoordinator(deps: WorkoutMutationCoordinatorDeps) {
  // In-memory send lock per user: prevents concurrent direct API attempts.
  const sendingUsers = new Set<string>();

  async function resolveAuthenticatedOwner(): Promise<
    | { ok: true; userId: string }
    | { ok: false; reason: string; notServerAuthenticated?: boolean }
  > {
    const serverUserId = deps.getServerUserId();
    if (!deps.isServerAuthenticated() || typeof serverUserId !== 'string' || serverUserId.length === 0) {
      return { ok: false, reason: 'not-server-authenticated', notServerAuthenticated: true };
    }
    const access = await resolveLocalDraftAccess(serverUserId, deps.ownerStore);
    if (access.kind === 'allowed') return { ok: true, userId: serverUserId };
    // Missing/corrupt owner or a different account: fail closed, leave the draft untouched.
    return { ok: false, reason: access.kind === 'owner-mismatch' ? 'owner-mismatch' : 'no-owner' };
  }

  type RestrictedAccess =
    | { ok: true; userId: string; capability: OfflineWorkoutAuthorizationCapability }
    | { ok: false; reason: string };

  /**
   * Binds the in-memory capability to the actual local owner and requested
   * workout. Callers never supply a user id; the owner record is the scope.
   */
  async function authorizeRestrictedAccess(workoutId: string): Promise<RestrictedAccess> {
    const userId = await readLocalDraftOwnerForOfflineScope(deps.ownerStore);
    if (!userId) return { ok: false, reason: 'no-owner' };
    const capability = deps.getRestrictedCapability?.() ?? null;
    if (!capability) return { ok: false, reason: 'offline-authorization-required' };
    if (!isValidOfflineWorkoutAuthorizationCapability(capability, { now: deps.now(), userId, workoutId })) {
      return { ok: false, reason: 'offline-authorization-invalid' };
    }
    return { ok: true, userId, capability };
  }

  /** Re-check after an async read so lock/invalidation/expiry mid-read fails closed. */
  async function restrictedAccessStillValid(
    access: { userId: string; capability: OfflineWorkoutAuthorizationCapability },
    workoutId: string,
  ): Promise<boolean> {
    const ownerNow = await readLocalDraftOwnerForOfflineScope(deps.ownerStore);
    if (ownerNow !== access.userId) return false;
    return isValidOfflineWorkoutAuthorizationCapability(access.capability, {
      now: deps.now(),
      userId: access.userId,
      workoutId,
    });
  }

  async function readDraftForUser(
    userId: string,
    workoutId: string,
  ): Promise<RestrictedDraftReadOutcome> {
    const read = await deps.storage.read(userId);
    if (read.kind === 'storage-error') return { kind: 'rejected', reason: 'storage-read-error' };
    if (read.kind === 'missing') return { kind: 'rejected', reason: 'draft-missing' };
    if (read.kind === 'invalid') return { kind: 'rejected', reason: `invalid-draft:${read.reason}` };
    if (read.document.userId !== userId) return { kind: 'rejected', reason: 'owner-mismatch' };
    const snapshot = read.document.workoutSnapshot;
    if (!snapshot || snapshot.workout.id !== workoutId) {
      return { kind: 'rejected', reason: 'workout-mismatch' };
    }
    return { kind: 'ok', document: read.document };
  }

  /**
   * Restricted recovery is read-only in this phase: a valid capability may read,
   * but never create, update or enqueue a draft mutation, and never touches the API.
   */
  async function rejectRestrictedMutation(input: WorkoutMutationInput): Promise<WorkoutMutationOutcome> {
    const access = await authorizeRestrictedAccess(input.workoutId);
    if (!access.ok) return { kind: 'rejected', reason: access.reason };
    const stored = await readDraftForUser(access.userId, input.workoutId);
    if (stored.kind !== 'ok') return { kind: 'rejected', reason: stored.reason };
    if (!(await restrictedAccessStillValid(access, input.workoutId))) {
      return { kind: 'rejected', reason: 'offline-authorization-invalid' };
    }
    return { kind: 'rejected', reason: 'restricted-read-only' };
  }

  /**
   * Minimum restricted read: the persisted draft for the local owner, bound to
   * the requested workout and revalidated after the async storage read.
   */
  async function readRestrictedDraft(input: { workoutId: string }): Promise<RestrictedDraftReadOutcome> {
    const access = await authorizeRestrictedAccess(input.workoutId);
    if (!access.ok) return { kind: 'rejected', reason: access.reason };
    const stored = await readDraftForUser(access.userId, input.workoutId);
    if (stored.kind !== 'ok') return stored;
    if (!(await restrictedAccessStillValid(access, input.workoutId))) {
      return { kind: 'rejected', reason: 'offline-authorization-invalid' };
    }
    return stored;
  }

  async function canAttemptServer(userId: string): Promise<boolean> {
    if (!deps.isServerAuthenticated()) return false;
    const serverUserId = deps.getServerUserId();
    if (typeof serverUserId !== 'string' || serverUserId !== userId) return false;
    const access = await resolveLocalDraftAccess(serverUserId, deps.ownerStore);
    // A local owner record never authorizes by itself; an explicit match with the
    // server-resolved account is required. Missing/corrupt owner fails closed.
    return access.kind === 'allowed';
  }

  async function mutate(input: WorkoutMutationInput): Promise<WorkoutMutationOutcome> {
    const owner = await resolveAuthenticatedOwner();
    if (!owner.ok) {
      // No server session: this is restricted/ambiguous local access. Even a
      // valid capability is read-only here, so no draft write or API work starts.
      if (owner.notServerAuthenticated) return rejectRestrictedMutation(input);
      return { kind: 'rejected', reason: owner.reason };
    }
    const userId = owner.userId;

    return enqueueUser(userId, async () => {
      const read = await deps.storage.read(userId);
      if (read.kind === 'storage-error') {
        return { kind: 'rejected', reason: 'storage-read-error', error: read.error };
      }
      if (read.kind === 'invalid') {
        return { kind: 'rejected', reason: `invalid-draft:${read.reason}` };
      }
      const existing = read.kind === 'ok' ? read.document : null;

      // Account isolation: existing draft belongs to this userId by key; read() enforces match.
      // If existing snapshot is for a different workout, reject (single-draft-per-user model).
      if (existing?.workoutSnapshot && existing.workoutSnapshot.workout.id !== input.workoutId) {
        return { kind: 'rejected', reason: 'workout-mismatch' };
      }

      const baseSnapshot = ensureSnapshot(existing, input);
      if (!baseSnapshot) return { kind: 'rejected', reason: 'missing-snapshot' };

      const connectivity = deps.getConnectivity();
      const hadBlockingBefore = hasBlockingOps(existing);
      const opId = deps.generateId();
      if (!isUuid(opId)) return { kind: 'rejected', reason: 'invalid-operation-id' };

      let nextSnapshot: WorkoutDraftSnapshot;
      let operation: WorkoutDraftOperation;

      if (input.type === 'update-set') {
        const found = findSet(baseSnapshot, input.setId);
        if (!found) return { kind: 'rejected', reason: 'set-not-found' };
        if (isProvisionalSetId(input.setId)) {
          // Must have corresponding add-set op in existing pending ops.
          const provisionalOpExists = (existing?.pendingOperations ?? []).some(
            (op) => op.type === 'add-set' && createProvisionalSetId(op.clientOpId) === input.setId,
          );
          if (!provisionalOpExists) return { kind: 'rejected', reason: 'orphan-provisional-set' };
        }
        const applied = applyUpdateSet(baseSnapshot, input);
        if (applied === 'missing') return { kind: 'rejected', reason: 'set-not-found' };
        nextSnapshot = applied;
        operation = {
          type: 'update-set',
          workoutId: input.workoutId,
          setId: input.setId,
          payload: { completed: input.completed },
          clientOpId: opId,
        };
      } else if (input.type === 'add-set') {
        const exercise = baseSnapshot.exercises.find((ex) => ex.id === input.workoutExerciseId);
        if (!exercise) return { kind: 'rejected', reason: 'exercise-not-found' };
        const provisionalSetId = createProvisionalSetId(opId);
        const applied = applyAddSet(baseSnapshot, input, provisionalSetId);
        if (applied === 'missing') return { kind: 'rejected', reason: 'exercise-not-found' };
        nextSnapshot = applied;
        operation = {
          type: 'add-set',
          workoutId: input.workoutId,
          workoutExerciseId: input.workoutExerciseId,
          payload: {
            ...(input.reps !== undefined ? { reps: input.reps } : {}),
            ...(input.weightKg !== undefined ? { weightKg: input.weightKg } : {}),
          },
          clientOpId: opId,
        };
      } else {
        // complete-workout
        if (baseSnapshot.workout.id !== input.workoutId) return { kind: 'rejected', reason: 'workout-mismatch' };
        nextSnapshot = applyCompleteWorkout(baseSnapshot);
        operation = { type: 'complete-workout', workoutId: input.workoutId, clientOpId: opId };
      }

      // Pending operation must reference the same workout.
      const pendingOps = [...(existing?.pendingOperations ?? []), operation];
      const doc = buildDocument(
        userId,
        nextWriteRevision(deps.storage, userId, existing),
        deps.now(),
        nextSnapshot,
        pendingOps,
      );
      const persisted = await persistOrReject(deps.storage, doc);
      if (!persisted.ok) {
        return { kind: 'rejected', reason: persisted.reason, error: persisted.error };
      }

      // Decide whether to attempt direct server execution.
      const canSendNow =
        !hadBlockingBefore &&
        !sendingUsers.has(userId) &&
        connectivity === 'online' &&
        (await canAttemptServer(userId));

      if (!canSendNow) {
        return { kind: 'persisted-pending', operationId: opId, snapshot: nextSnapshot };
      }

      // Attempt server execution for the just-persisted op (only when it was the only pending op).
      sendingUsers.add(userId);
      try {
        return await attemptServerForSingleOp({ deps, userId, doc, operation });
      } finally {
        sendingUsers.delete(userId);
      }
    });
  }

  return { mutate, readRestrictedDraft };
}

async function markOperationState(
  deps: WorkoutMutationCoordinatorDeps,
  userId: string,
  operation: WorkoutDraftOperation,
  state: WorkoutDraftOperationState,
  fallbackDoc: WorkoutDraftDocument,
): Promise<{ snapshot: WorkoutDraftSnapshot }> {
  const fallback = fallbackDoc.workoutSnapshot;
  if (!fallback) {
    // should not happen; caller provides doc with snapshot
    throw new Error('missing snapshot');
  }
  const latest = await deps.storage.read(userId);
  if (latest.kind !== 'ok') {
    return { snapshot: fallback };
  }
  const current = latest.document;
  const actualIndex = current.pendingOperations.findIndex((op) => {
    if (!('clientOpId' in op) || !('clientOpId' in operation)) return false;
    return op.clientOpId === operation.clientOpId && op.type === operation.type;
  });
  if (actualIndex === -1) {
    return { snapshot: current.workoutSnapshot ?? fallback };
  }
  const existing = current.pendingOperations[actualIndex];
  const nextOp = { ...existing, state } as WorkoutDraftOperation;
  const nextDoc = buildDocument(
    userId,
    nextWriteRevision(deps.storage, userId, current),
    deps.now(),
    current.workoutSnapshot ?? fallback,
    replaceOpAt(current.pendingOperations, actualIndex, nextOp),
  );
  const persisted = await persistOrReject(deps.storage, nextDoc);
  if (!persisted.ok) {
    return { snapshot: current.workoutSnapshot ?? fallback };
  }
  return { snapshot: nextDoc.workoutSnapshot ?? fallback };
}

async function attemptServerForSingleOp(args: {
  deps: WorkoutMutationCoordinatorDeps;
  userId: string;
  doc: WorkoutDraftDocument;
  operation: WorkoutDraftOperation;
}): Promise<WorkoutMutationOutcome> {
  const { deps, userId, doc, operation } = args;
  const opId = 'clientOpId' in operation && operation.clientOpId ? operation.clientOpId : 'unknown';

  try {
    if (operation.type === 'update-set') {
      // Never send provisional ids to server.
      if (isProvisionalSetId(operation.setId)) {
        const snap = doc.workoutSnapshot;
        if (!snap) return { kind: 'rejected', reason: 'missing-snapshot' };
        return { kind: 'persisted-pending', operationId: opId, snapshot: snap };
      }
      await deps.api.updateWorkoutSet(operation.workoutId, operation.setId, operation.payload);
      return await confirmAndRemoveOp(deps, userId, doc, operation, null);
    }

    if (operation.type === 'add-set') {
      const result = await deps.api.addWorkoutSet(operation.workoutId, operation.workoutExerciseId, {
        ...operation.payload,
        clientOpId: operation.clientOpId,
      });
      return await confirmAndRemoveOp(deps, userId, doc, operation, result ?? null);
    }

    // complete-workout
    await deps.api.completeWorkout(operation.workoutId);
    return await confirmAndRemoveOp(deps, userId, doc, operation, null);
  } catch (error) {
    if (isAmbiguousWorkoutApiError(error)) {
      // Keep the original operation and identity. Mark ambiguous (may have applied). No retry.
      const marked = await markOperationState(deps, userId, operation, 'ambiguous', doc);
      return { kind: 'persisted-pending', operationId: opId, snapshot: marked.snapshot };
    }
    if (isDefinitiveRejection(error)) {
      // Server definitively rejected. Mark explicitly; keep durable (no silent loss), no auto-retry.
      const marked = await markOperationState(deps, userId, operation, 'server_rejected', doc);
      return {
        kind: 'rejected',
        reason: `server-rejected:${classifyWorkoutApiError(error)}`,
        error,
        operationId: opId,
        snapshot: marked.snapshot,
      };
    }
    // Unknown non-ambiguous classification: keep durable as ambiguous (safe default).
    const marked = await markOperationState(deps, userId, operation, 'ambiguous', doc);
    return { kind: 'persisted-pending', operationId: opId, snapshot: marked.snapshot };
  }
}

async function confirmAndRemoveOp(
  deps: WorkoutMutationCoordinatorDeps,
  userId: string,
  doc: WorkoutDraftDocument,
  operation: WorkoutDraftOperation,
  serverResult: unknown,
): Promise<WorkoutMutationOutcome> {
  const opId = 'clientOpId' in operation && operation.clientOpId ? operation.clientOpId : 'unknown';
  // Re-read latest doc to avoid clobbering concurrent local appends.
  const latest = await deps.storage.read(userId);
  if (latest.kind !== 'ok') {
    // Cannot safely finalize; keep original durable op.
    const snap = doc.workoutSnapshot;
    if (!snap) return { kind: 'rejected', reason: 'missing-snapshot' };
    return { kind: 'persisted-pending', operationId: opId, snapshot: snap };
  }
  const current = latest.document;
  // Find the op by identity (clientOpId) rather than index.
  const actualIndex = current.pendingOperations.findIndex((op) => {
    if (!('clientOpId' in op) || !('clientOpId' in operation)) return false;
    return op.clientOpId === operation.clientOpId && op.type === operation.type;
  });
  if (actualIndex === -1) {
    // Already gone; treat as confirmed.
    const snap = current.workoutSnapshot ?? doc.workoutSnapshot;
    if (!snap) return { kind: 'rejected', reason: 'missing-snapshot' };
    return { kind: 'server-confirmed', operationId: opId, snapshot: snap };
  }

  const base = current.workoutSnapshot ?? doc.workoutSnapshot;
  if (!base) return { kind: 'rejected', reason: 'missing-snapshot' };
  let nextSnapshot = cloneSnapshot(base);
  let nextOps = removeOp(current.pendingOperations, actualIndex);

  if (operation.type === 'add-set') {
    const provisionalId = createProvisionalSetId(operation.clientOpId);
    const serverId =
      isRecord(serverResult) && isServerWorkoutSetId(serverResult.id) ? (serverResult.id as string) : null;
    const responseExerciseId =
      isRecord(serverResult) && typeof serverResult.workoutExerciseId === 'string'
        ? serverResult.workoutExerciseId
        : null;
    const exerciseMatches =
      responseExerciseId === null || responseExerciseId === operation.workoutExerciseId;
    // The provisional set is the local half of the identity transition. Without it
    // there is no transition to durably persist, so finalization must not claim success.
    const provisionalPresent = nextSnapshot.exercises.some((ex) =>
      ex.sets.some((s) => s.id === provisionalId),
    );
    const responseConsistent = serverId !== null && exerciseMatches && provisionalPresent;

    if (!responseConsistent) {
      // Server may have accepted, but we cannot safely map provisional->server id.
      // Keep operation durable with explicit state for Phase 2C reconciliation. Never fabricate.
      const unresolved: WorkoutDraftOperation = {
        ...operation,
        state: 'confirmed_unfinalized',
        // A set id reported for another exercise is not safe reconciliation evidence.
        ...(serverId && exerciseMatches ? { serverSetId: serverId } : {}),
      };
      nextOps = replaceOpAt(current.pendingOperations, actualIndex, unresolved);
      nextSnapshot = cloneSnapshot(base);
      const nextDoc = buildDocument(
        userId,
        nextWriteRevision(deps.storage, userId, current),
        deps.now(),
        nextSnapshot,
        nextOps,
      );
      const persisted = await persistOrReject(deps.storage, nextDoc);
      const snap = persisted.ok ? nextSnapshot : (doc.workoutSnapshot ?? nextSnapshot);
      return { kind: 'persisted-pending', operationId: opId, snapshot: snap };
    }

    const replaced = replaceProvisionalSetIdEverywhere(nextSnapshot, nextOps, provisionalId, serverId);
    nextSnapshot = replaced.snapshot;
    nextOps = replaced.ops;
  }

  // For complete-workout, ensure snapshot status reflects completion.
  if (operation.type === 'complete-workout') {
    nextSnapshot = {
      ...nextSnapshot,
      workout: { ...nextSnapshot.workout, status: 'completed', completedAt: nextSnapshot.workout.completedAt ?? new Date(deps.now()).toISOString() },
    };
  }

  const nextDoc = buildDocument(
    userId,
    nextWriteRevision(deps.storage, userId, current),
    deps.now(),
    nextSnapshot,
    nextOps,
  );
  const persisted = await persistOrReject(deps.storage, nextDoc);
  if (!persisted.ok) {
    // Server confirmed but local confirmation persist failed; keep durable info.
    // For add-set, preserve the known serverSetId so Phase 2C can reconcile without refabrication.
    if (operation.type === 'add-set') {
      const serverId =
        isRecord(serverResult) && isServerWorkoutSetId(serverResult.id) ? (serverResult.id as string) : null;
      const unresolved: WorkoutDraftOperation = {
        ...operation,
        state: 'confirmed_unfinalized',
        ...(serverId ? { serverSetId: serverId } : {}),
      };
      // Re-read not needed: we know current had the op; best-effort mark on current.
      const fallbackOps = replaceOpAt(current.pendingOperations, actualIndex, unresolved);
      const fallbackDoc = buildDocument(
        userId,
        nextWriteRevision(deps.storage, userId, current),
        deps.now(),
        current.workoutSnapshot ?? base,
        fallbackOps,
      );
      const marked = await persistOrReject(deps.storage, fallbackDoc);
      const snap = marked.ok ? (fallbackDoc.workoutSnapshot ?? base) : (doc.workoutSnapshot ?? base);
      return { kind: 'persisted-pending', operationId: opId, snapshot: snap };
    }
    const marked = await markOperationState(deps, userId, operation, 'confirmed_unfinalized', doc);
    return { kind: 'persisted-pending', operationId: opId, snapshot: marked.snapshot };
  }
  return { kind: 'server-confirmed', operationId: opId, snapshot: nextSnapshot };
}

export type WorkoutMutationCoordinator = ReturnType<typeof createWorkoutMutationCoordinator>;

export function createDefaultWorkoutMutationCoordinator(options?: {
  getConnectivity?: () => ConnectivityState;
}): WorkoutMutationCoordinator {
  // Lazy require to avoid cycles / react-native import in tests.
  const { session } = require('./session') as typeof import('./session');
  const { addWorkoutSet, updateWorkoutSet, completeWorkout } = require('./workout') as typeof import('./workout');
  return createWorkoutMutationCoordinator({
    storage: createWorkoutDraftStorage(),
    api: {
      updateWorkoutSet,
      addWorkoutSet: async (workoutId, workoutExerciseId, data) => {
        const { api } = require('./api') as typeof import('./api');
        const res = await api.post(`/workouts/${workoutId}/sets`, { workoutExerciseId, ...data });
        return res.data?.set as { id?: string } | undefined;
      },
      completeWorkout,
    },
    now: () => Date.now(),
    generateId: () => {
      const g = globalThis as unknown as { crypto?: { randomUUID?: () => string } };
      if (g.crypto?.randomUUID) return g.crypto.randomUUID();
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
    },
    getConnectivity: options?.getConnectivity ?? (() => 'unknown'),
    getServerUserId: () => {
      const snap = session.getSnapshot();
      return snap.status === 'authenticated' ? snap.user?.id ?? null : null;
    },
    isServerAuthenticated: () => {
      const snap = session.getSnapshot();
      return snap.status === 'authenticated' && !!snap.user?.id;
    },
  });
}
