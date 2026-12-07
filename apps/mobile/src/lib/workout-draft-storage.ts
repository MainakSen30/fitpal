import type { Workout, WorkoutExercise, WorkoutSet } from './workout';

export const WORKOUT_DRAFT_SCHEMA_VERSION = 1;
export const WORKOUT_DRAFT_STORAGE_KEY_PREFIX = 'fitpal.workout-draft.v1';

/**
 * AsyncStorage-like interface for testing and production.
 * AsyncStorage is unencrypted — do not store credentials or secrets.
 */
export type WorkoutDraftStorageLike = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

export type WorkoutDraftOperationState =
  | 'pending'
  | 'ambiguous'
  | 'server_rejected'
  | 'confirmed_unfinalized';

export const WORKOUT_DRAFT_OPERATION_STATES = [
  'pending',
  'ambiguous',
  'server_rejected',
  'confirmed_unfinalized',
] as const;

export function isWorkoutDraftOperationState(value: unknown): value is WorkoutDraftOperationState {
  return typeof value === 'string' && (WORKOUT_DRAFT_OPERATION_STATES as readonly string[]).includes(value);
}

/**
 * Pending operation types map to actual backend contracts.
 * Phase 2A supports only: set completion toggle, add set, complete workout.
 */
export type WorkoutDraftOperation =
  | {
      type: 'update-set';
      workoutId: string;
      setId: string;
      payload: { completed: boolean };
      /** Stable UUID generated once, never changes across persistence/retries. */
      clientOpId?: string;
      /**
       * Explicit execution state. Missing = 'pending' for backward compat.
       * - pending: awaiting execution.
       * - ambiguous: request may have applied; do not blindly resend as fresh.
       * - server_rejected: definitively rejected; requires explicit resolution.
       * - confirmed_unfinalized: server accepted but local finalization incomplete.
       */
      state?: WorkoutDraftOperationState;
    }
  | {
      type: 'add-set';
      workoutId: string;
      workoutExerciseId: string;
      payload: { reps?: number; weightKg?: number };
      /** Stable UUID generated once, never changes across persistence/retries. */
      clientOpId: string;
      state?: WorkoutDraftOperationState;
      /** Server set UUID recorded when known; never fabricated. */
      serverSetId?: string;
    }
  | {
      type: 'complete-workout';
      workoutId: string;
      /** Stable UUID generated once, never changes across persistence/retries. */
      clientOpId?: string;
      state?: WorkoutDraftOperationState;
    };

/**
 * Versioned JSON document per user: snapshot + ordered pending operations.
 * Reuses existing mobile/API types. AsyncStorage is unencrypted.
 */
export type WorkoutDraftDocument = {
  schemaVersion: typeof WORKOUT_DRAFT_SCHEMA_VERSION;
  userId: string;
  /** Monotonically increasing local revision for write ordering. */
  revision: number;
  savedAt: number;
  /** Cached already-started workout snapshot. */
  workoutSnapshot: {
    workout: Workout;
    exercises: WorkoutExercise[];
  } | null;
  /** Ordered pending operations; preserve order, never coalesce/reorder. */
  pendingOperations: WorkoutDraftOperation[];
};

export type WorkoutDraftInvalidReason =
  | 'corrupted'
  | 'unsupported-schema'
  | 'invalid-shape'
  | 'user-mismatch';

export type WorkoutDraftReadResult =
  | {
      kind: 'missing';
      /** Highest revision seen for ordering after explicit-logout clear. */
      latestKnownRevision?: number | null;
    }
  | { kind: 'ok'; document: WorkoutDraftDocument }
  | { kind: 'invalid'; reason: WorkoutDraftInvalidReason }
  | { kind: 'storage-error'; operation: 'read' | 'remove'; error: unknown };

export type WorkoutDraftWriteResult =
  | { kind: 'ok' }
  | { kind: 'stale'; latestKnownRevision: number | null }
  | { kind: 'invalid'; reason: WorkoutDraftInvalidReason }
  | { kind: 'storage-error'; operation: 'read' | 'write'; error: unknown };

export type WorkoutDraftClearResult =
  | { kind: 'ok' }
  | { kind: 'stale'; latestKnownRevision: number | null }
  | { kind: 'invalid'; reason: WorkoutDraftInvalidReason }
  | { kind: 'storage-error'; operation: 'read' | 'remove'; error: unknown };

export type WorkoutDraftStorage = {
  read: (userId: string) => Promise<WorkoutDraftReadResult>;
  write: (document: WorkoutDraftDocument) => Promise<WorkoutDraftWriteResult>;
  clear: (userId: string, revision: number) => Promise<WorkoutDraftClearResult>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

export const LOCAL_WORKOUT_SET_ID_PREFIX = 'local_set:';

/** Local-only provisional set id. Never a server UUID, never sent to server set-ID routes. */
export function isProvisionalSetId(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith(LOCAL_WORKOUT_SET_ID_PREFIX)) return false;
  const clientOpId = value.slice(LOCAL_WORKOUT_SET_ID_PREFIX.length);
  return isValidUuid(clientOpId);
}

/** Deterministic/stable provisional id derived from the add-set op's clientOpId. */
export function createProvisionalSetId(clientOpId: string): string {
  if (!isValidUuid(clientOpId)) throw new Error('clientOpId must be a UUID');
  return `${LOCAL_WORKOUT_SET_ID_PREFIX}${clientOpId}`;
}

export function clientOpIdFromProvisionalSetId(setId: string): string | null {
  if (!isProvisionalSetId(setId)) return null;
  return setId.slice(LOCAL_WORKOUT_SET_ID_PREFIX.length);
}

export function isServerWorkoutSetId(value: unknown): value is string {
  return isValidUuid(value);
}

/** Guard for future call sites: provisional ids must never hit server set-ID routes. */
export function assertServerWorkoutSetId(value: unknown): asserts value is string {
  if (!isValidUuid(value)) {
    throw new Error('Server workout set id must be a UUID');
  }
}

function isWorkoutSetId(value: unknown): value is string {
  return isValidUuid(value) || isProvisionalSetId(value);
}

function validateWorkoutSet(value: unknown): value is WorkoutSet {
  if (!isRecord(value)) return false;
  if (!isWorkoutSetId(value.id)) return false;
  if (!isValidUuid(value.workoutExerciseId)) return false;
  if (!isFiniteNumber(value.setNumber) || !Number.isInteger(value.setNumber) || value.setNumber < 1)
    return false;
  if (value.reps !== null && (!isFiniteNumber(value.reps) || !Number.isInteger(value.reps)))
    return false;
  if (value.weightKg !== null && typeof value.weightKg !== 'string') return false;
  if (typeof value.completed !== 'boolean') return false;
  return true;
}

function validateWorkoutExercise(value: unknown): value is WorkoutExercise {
  if (!isRecord(value)) return false;
  if (!isValidUuid(value.id)) return false;
  if (!isValidUuid(value.workoutId)) return false;
  if (value.exerciseId !== null && !isValidUuid(value.exerciseId)) return false;
  if (typeof value.exerciseNameSnapshot !== 'string' || value.exerciseNameSnapshot.length === 0)
    return false;
  if (!isNonNegativeInteger(value.position)) return false;
  if (!Array.isArray(value.sets)) return false;
  for (const set of value.sets) {
    if (!validateWorkoutSet(set)) return false;
  }
  return true;
}

function validateWorkout(value: unknown): value is Workout {
  if (!isRecord(value)) return false;
  if (!isValidUuid(value.id)) return false;
  if (value.routineId !== null && !isValidUuid(value.routineId)) return false;
  if (value.name !== null && typeof value.name !== 'string') return false;
  if (value.status !== 'in_progress' && value.status !== 'completed') return false;
  if (typeof value.startedAt !== 'string') return false;
  if (value.completedAt !== null && typeof value.completedAt !== 'string') return false;
  return true;
}

function validateWorkoutSnapshot(
  value: unknown,
): value is { workout: Workout; exercises: WorkoutExercise[] } {
  if (!isRecord(value)) return false;
  if (!validateWorkout(value.workout)) return false;
  if (!Array.isArray(value.exercises)) return false;
  for (const exercise of value.exercises) {
    if (!validateWorkoutExercise(exercise)) return false;
  }
  return true;
}

function validateOperation(value: unknown): value is WorkoutDraftOperation {
  if (!isRecord(value)) return false;
  if (typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'update-set': {
      if (!isValidUuid(value.workoutId)) return false;
      if (!isWorkoutSetId(value.setId)) return false;
      if (!isRecord(value.payload)) return false;
      if (typeof value.payload.completed !== 'boolean') return false;
      if (value.clientOpId !== undefined && !isValidUuid(value.clientOpId)) return false;
      if (value.state !== undefined && !isWorkoutDraftOperationState(value.state)) return false;
      // Check for unknown keys in operation
      const allowedOp = new Set(['type', 'workoutId', 'setId', 'payload', 'clientOpId', 'state']);
      if (Object.keys(value).some((k) => !allowedOp.has(k))) return false;
      // Check for unknown keys in payload
      const allowedPayload = new Set(['completed']);
      if (Object.keys(value.payload).some((k) => !allowedPayload.has(k))) return false;
      return true;
    }
    case 'add-set': {
      if (!isValidUuid(value.workoutId)) return false;
      if (!isValidUuid(value.workoutExerciseId)) return false;
      if (!isValidUuid(value.clientOpId)) return false;
      if (!isRecord(value.payload)) return false;
      if (value.payload.reps !== undefined) {
        if (!isFiniteNumber(value.payload.reps) || !Number.isInteger(value.payload.reps)) return false;
      }
      if (value.payload.weightKg !== undefined) {
        if (!isFiniteNumber(value.payload.weightKg)) return false;
      }
      if (value.state !== undefined && !isWorkoutDraftOperationState(value.state)) return false;
      if (value.serverSetId !== undefined && !isServerWorkoutSetId(value.serverSetId)) return false;
      // Check for unknown keys in operation
      const allowedOp = new Set(['type', 'workoutId', 'workoutExerciseId', 'clientOpId', 'payload', 'state', 'serverSetId']);
      if (Object.keys(value).some((k) => !allowedOp.has(k))) return false;
      // Check for unknown keys in payload
      const allowedPayload = new Set(['reps', 'weightKg']);
      if (Object.keys(value.payload).some((k) => !allowedPayload.has(k))) return false;
      return true;
    }
    case 'complete-workout': {
      if (!isValidUuid(value.workoutId)) return false;
      if (value.clientOpId !== undefined && !isValidUuid(value.clientOpId)) return false;
      if (value.state !== undefined && !isWorkoutDraftOperationState(value.state)) return false;
      // Check for unknown keys
      const allowedOp = new Set(['type', 'workoutId', 'clientOpId', 'state']);
      if (Object.keys(value).some((k) => !allowedOp.has(k))) return false;
      return true;
    }
    default:
      return false;
  }
}

export function workoutDraftStorageKey(userId: string): string {
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    throw new Error('Workout draft storage userId must be a non-empty string');
  }
  return `${WORKOUT_DRAFT_STORAGE_KEY_PREFIX}.${encodeURIComponent(userId)}`;
}

export function serializeWorkoutDraftDocument(document: WorkoutDraftDocument): string {
  const validated = validateWorkoutDraftDocument(document, document.userId);
  if (!validated.ok) {
    throw new Error(`Invalid workout draft document: ${validated.reason}`);
  }
  return JSON.stringify(validated.document);
}

export type WorkoutDraftValidation =
  | { ok: true; document: WorkoutDraftDocument }
  | {
      ok: false;
      reason: WorkoutDraftInvalidReason;
    };

export function validateWorkoutDraftDocument(
  value: unknown,
  expectedUserId: string,
): WorkoutDraftValidation {
  if (typeof expectedUserId !== 'string' || expectedUserId.trim().length === 0) {
    return { ok: false, reason: 'user-mismatch' };
  }
  if (!isRecord(value)) return { ok: false, reason: 'invalid-shape' };

  const version = value.schemaVersion;
  if (version !== WORKOUT_DRAFT_SCHEMA_VERSION) {
    if (typeof version === 'number' && Number.isInteger(version) && version > 0) {
      return { ok: false, reason: 'unsupported-schema' };
    }
    return { ok: false, reason: 'invalid-shape' };
  }

  if (!isPositiveInteger(value.revision)) return { ok: false, reason: 'invalid-shape' };
  if (typeof value.userId !== 'string' || value.userId.length === 0) {
    return { ok: false, reason: 'invalid-shape' };
  }
  if (value.userId !== expectedUserId) return { ok: false, reason: 'user-mismatch' };
  if (!isFiniteNumber(value.savedAt) || value.savedAt < 0) {
    return { ok: false, reason: 'invalid-shape' };
  }

  if (value.workoutSnapshot !== null && !validateWorkoutSnapshot(value.workoutSnapshot)) {
    return { ok: false, reason: 'invalid-shape' };
  }

  if (!Array.isArray(value.pendingOperations)) return { ok: false, reason: 'invalid-shape' };

  // Structural checks when snapshot is present
  if (value.workoutSnapshot !== null) {
    const snap = value.workoutSnapshot as { workout: Workout; exercises: WorkoutExercise[] };
    const workoutId = snap.workout.id;
    // All exercises must belong to workout and have unique ids
    const exerciseIds = new Set<string>();
    const allSetIds = new Set<string>();
    const provisionalSetIds = new Set<string>();
    for (const ex of snap.exercises) {
      if (ex.workoutId !== workoutId) return { ok: false, reason: 'invalid-shape' };
      if (exerciseIds.has(ex.id)) return { ok: false, reason: 'invalid-shape' };
      exerciseIds.add(ex.id);
      for (const s of ex.sets) {
        if (s.workoutExerciseId !== ex.id) return { ok: false, reason: 'invalid-shape' };
        if (allSetIds.has(s.id)) return { ok: false, reason: 'invalid-shape' };
        allSetIds.add(s.id);
        if (isProvisionalSetId(s.id)) provisionalSetIds.add(s.id);
      }
    }

    // Validate ops shape and collect add-set provisional ids.
    const addSetClientOpIds = new Set<string>();
    const addSetProvisionalIds = new Set<string>();
    for (const op of value.pendingOperations) {
      if (!validateOperation(op)) return { ok: false, reason: 'invalid-shape' };
      const o = op as WorkoutDraftOperation;
      if (o.workoutId !== workoutId) return { ok: false, reason: 'invalid-shape' };
      if (o.type === 'add-set') {
        if (addSetClientOpIds.has(o.clientOpId)) return { ok: false, reason: 'invalid-shape' };
        addSetClientOpIds.add(o.clientOpId);
        addSetProvisionalIds.add(createProvisionalSetId(o.clientOpId));
        const exExists = snap.exercises.some((ex) => ex.id === o.workoutExerciseId);
        if (!exExists) return { ok: false, reason: 'invalid-shape' };
      }
    }

    // Every provisional set in snapshot must have a corresponding pending add-set op.
    for (const provisionalId of provisionalSetIds) {
      if (!addSetProvisionalIds.has(provisionalId)) return { ok: false, reason: 'invalid-shape' };
      const clientOpId = clientOpIdFromProvisionalSetId(provisionalId);
      if (!clientOpId) return { ok: false, reason: 'invalid-shape' };
      // The corresponding add-set op must target the same exercise owning this provisional set.
      const owningExercise = snap.exercises.find((ex) => ex.sets.some((s) => s.id === provisionalId));
      const addOp = value.pendingOperations.find(
        (op) =>
          isRecord(op) &&
          op.type === 'add-set' &&
          (op as { clientOpId?: unknown }).clientOpId === clientOpId,
      ) as { workoutExerciseId?: string } | undefined;
      if (!owningExercise || !addOp || addOp.workoutExerciseId !== owningExercise.id) {
        return { ok: false, reason: 'invalid-shape' };
      }
    }

    // Validate update/complete ops against snapshot + provisional add-set ops.
    for (const op of value.pendingOperations) {
      const o = op as WorkoutDraftOperation;
      if (o.type === 'update-set') {
        if (isProvisionalSetId(o.setId)) {
          // Dependent update must reference a provisional set that exists and has a pending add-set.
          if (!provisionalSetIds.has(o.setId)) return { ok: false, reason: 'invalid-shape' };
          if (!addSetProvisionalIds.has(o.setId)) return { ok: false, reason: 'invalid-shape' };
        } else {
          const setExists = snap.exercises.some((ex) => ex.sets.some((s) => s.id === o.setId));
          if (!setExists) return { ok: false, reason: 'invalid-shape' };
        }
      }
      if (o.type === 'complete-workout') {
        if (o.workoutId !== workoutId) return { ok: false, reason: 'invalid-shape' };
      }
    }
  } else {
    // No snapshot: validate op shapes. Provisional set IDs in updates are rejected because
    // correspondence to a provisional set/add-set cannot be proven without a snapshot.
    for (const op of value.pendingOperations) {
      if (!validateOperation(op)) return { ok: false, reason: 'invalid-shape' };
      const o = op as WorkoutDraftOperation;
      if (o.type === 'update-set' && isProvisionalSetId(o.setId)) {
        return { ok: false, reason: 'invalid-shape' };
      }
    }
  }

  const allowed = new Set([
    'schemaVersion',
    'userId',
    'revision',
    'savedAt',
    'workoutSnapshot',
    'pendingOperations',
  ]);
  if (Object.keys(value).some((k) => !allowed.has(k))) {
    return { ok: false, reason: 'invalid-shape' };
  }

  return {
    ok: true,
    document: {
      schemaVersion: WORKOUT_DRAFT_SCHEMA_VERSION,
      userId: value.userId,
      revision: value.revision,
      savedAt: value.savedAt,
      workoutSnapshot: value.workoutSnapshot as WorkoutDraftDocument['workoutSnapshot'],
      pendingOperations: value.pendingOperations as WorkoutDraftOperation[],
    },
  };
}

export function parseWorkoutDraftDocument(
  raw: string | null,
  expectedUserId: string,
): WorkoutDraftReadResult {
  if (raw === null) return { kind: 'missing' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'invalid', reason: 'corrupted' };
  }
  const validated = validateWorkoutDraftDocument(parsed, expectedUserId);
  if (!validated.ok) return { kind: 'invalid', reason: validated.reason };
  return { kind: 'ok', document: validated.document };
}

export function createInMemoryWorkoutDraftStorage(): WorkoutDraftStorageLike & {
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    async getItem(key: string): Promise<string | null> {
      return values.get(key) ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      values.set(key, value);
    },
    async removeItem(key: string): Promise<void> {
      values.delete(key);
    },
  };
}

type QueueState = {
  tail: Promise<void>;
  /** Highest revision known to this controller instance for ordering/conflict checks. */
  latestKnownRevision: number | null;
  /** Highest revision known to have been durably persisted by this controller instance. */
  lastPersistedRevision: number | null;
  /** True once this controller has observed durable state for the user key. */
  initialized: boolean;
  /** If set, reads/writes are blocked until a successful valid read/overwrite is established. */
  blockedReason: WorkoutDraftInvalidReason | null;
};

function createQueueState(): QueueState {
  return {
    tail: Promise.resolve(),
    latestKnownRevision: null,
    lastPersistedRevision: null,
    initialized: false,
    blockedReason: null,
  };
}

/**
 * Serializes operations on the same storage key across every controller in this
 * JS runtime. AsyncStorage has no compare-and-set primitive, so external writers
 * or other processes remain outside this guarantee.
 */
const processKeyTails = new Map<string, Promise<void>>();

function withProcessKeyLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = processKeyTails.get(key) ?? Promise.resolve();
  const result = previous.then(operation, operation);
  const tail = result.then(
    () => undefined,
    () => undefined,
  );
  processKeyTails.set(key, tail);
  void tail.then(() => {
    if (processKeyTails.get(key) === tail) processKeyTails.delete(key);
  });
  return result;
}

export type WorkoutDraftStorageController = WorkoutDraftStorage & {
  /**
   * Test/debug helper: in-memory highest revision known to this controller
   * instance. Null means the controller has not observed durable state yet.
   */
  _getLatestKnownRevision(userId: string): number | null;
};

type SeedResult =
  | { kind: 'ok' }
  | { kind: 'invalid'; reason: WorkoutDraftInvalidReason }
  | { kind: 'storage-error'; operation: 'read'; error: unknown };

export function getDefaultWorkoutDraftAsyncStorage(): WorkoutDraftStorageLike {
  // Lazy require so pure helpers/tests do not import react-native.
  const AsyncStorage =
    require('@react-native-async-storage/async-storage').default as WorkoutDraftStorageLike;
  return AsyncStorage;
}

/**
 * Creates a per-user serialized workout draft storage controller.
 *
 * Revision contract:
 * - Revisions are positive integers allocated by the caller.
 * - A revision must be strictly greater than the latest known durable revision
 *   for that user. `revision <= latestKnownRevision` is stale/conflict.
 * - The controller seeds its revision guard from persisted AsyncStorage state on
 *   the first queued mutating operation in a fresh controller instance.
 * - Mutating operations are serialized per user within a controller instance.
 * - AsyncStorage has no compare-and-set primitive. Operations through this module
 *   are also serialized per storage key across controllers in the same JS runtime,
 *   but external processes/writers remain outside that guarantee. Production
 *   should use a single shared controller instance.
 * - A failed write/clear does not poison the queue. `latestKnownRevision` may
 *   advance for ordering, so callers should mint a new revision when retrying
 *   after a storage error.
 * - Cross-process or multi-device compare-and-swap cannot be guaranteed by
 *   AsyncStorage. This limitation is documented; do not claim support.
 */
export function createWorkoutDraftStorage(
  options: { asyncStorage?: WorkoutDraftStorageLike } = {},
): WorkoutDraftStorageController {
  const store = options.asyncStorage ?? getDefaultWorkoutDraftAsyncStorage();
  const queues = new Map<string, QueueState>();

  function queueFor(userId: string): QueueState {
    const existing = queues.get(userId);
    if (existing) return existing;
    const created = createQueueState();
    queues.set(userId, created);
    return created;
  }

  function enqueue<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const queue = queueFor(userId);
    const key = workoutDraftStorageKey(userId);
    const run = () => withProcessKeyLock(key, operation);
    const result = queue.tail.then(run, run);
    queue.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function seedLatestRevision(userId: string, queue: QueueState): Promise<SeedResult> {
    if (queue.initialized) return { kind: 'ok' };
    const key = workoutDraftStorageKey(userId);
    let raw: string | null;
    try {
      raw = await store.getItem(key);
    } catch (error) {
      return { kind: 'storage-error', operation: 'read', error };
    }
    const parsed = parseWorkoutDraftDocument(raw, userId);
    if (parsed.kind === 'storage-error') {
      return { kind: 'storage-error', operation: 'read', error: parsed.error };
    }
    if (parsed.kind === 'ok') {
      queue.latestKnownRevision = parsed.document.revision;
      queue.lastPersistedRevision = parsed.document.revision;
      queue.initialized = true;
      queue.blockedReason = null;
      return { kind: 'ok' };
    }
    if (parsed.kind === 'missing') {
      queue.latestKnownRevision = null;
      queue.lastPersistedRevision = null;
      queue.initialized = true;
      queue.blockedReason = null;
      return { kind: 'ok' };
    }
    // Any invalid/corrupt/mismatch/future schema blocks writes; never delete/overwrite.
    queue.latestKnownRevision = null;
    queue.lastPersistedRevision = null;
    queue.initialized = true;
    queue.blockedReason = parsed.reason;
    return { kind: 'invalid', reason: parsed.reason };
  }

  async function read(userId: string): Promise<WorkoutDraftReadResult> {
    if (typeof userId !== 'string' || userId.trim().length === 0) {
      return { kind: 'invalid', reason: 'user-mismatch' };
    }
    return enqueue(userId, async () => {
      const queue = queueFor(userId);
      const key = workoutDraftStorageKey(userId);
      let raw: string | null;
      try {
        raw = await store.getItem(key);
      } catch (error) {
        return { kind: 'storage-error', operation: 'read', error };
      }

      const parsed = parseWorkoutDraftDocument(raw, userId);
      if (parsed.kind === 'ok') {
        if (queue.latestKnownRevision === null || parsed.document.revision > queue.latestKnownRevision) {
          queue.latestKnownRevision = parsed.document.revision;
        }
        if (
          queue.lastPersistedRevision === null ||
          parsed.document.revision > queue.lastPersistedRevision
        ) {
          queue.lastPersistedRevision = parsed.document.revision;
        }
        queue.initialized = true;
        queue.blockedReason = null;
        return parsed;
      }

      if (parsed.kind === 'missing') {
        if (!queue.initialized) {
          queue.latestKnownRevision = null;
          queue.lastPersistedRevision = null;
          queue.initialized = true;
        }
        queue.blockedReason = null;
        return { kind: 'missing', latestKnownRevision: queue.latestKnownRevision };
      }

      if (parsed.kind === 'storage-error') return parsed;

      // Preserve invalid/corrupt/future/mismatch raw data; never delete/overwrite.
      queue.latestKnownRevision = null;
      queue.lastPersistedRevision = null;
      queue.initialized = true;
      queue.blockedReason = parsed.reason;
      return parsed;
    });
  }

  async function write(document: WorkoutDraftDocument): Promise<WorkoutDraftWriteResult> {
    const validation = validateWorkoutDraftDocument(document, document.userId);
    if (!validation.ok) {
      return { kind: 'invalid', reason: validation.reason };
    }
    const userId = validation.document.userId;
    return enqueue(userId, async () => {
      const queue = queueFor(userId);
      if (queue.blockedReason) {
        return { kind: 'invalid', reason: queue.blockedReason };
      }
      const seeded = await seedLatestRevision(userId, queue);
      if (seeded.kind === 'storage-error') return seeded;
      if (seeded.kind === 'invalid') {
        queue.blockedReason = seeded.reason;
        return seeded;
      }

      const latest = queue.latestKnownRevision;
      if (latest !== null && validation.document.revision <= latest) {
        return { kind: 'stale', latestKnownRevision: latest };
      }

      // Advance ordering guard before the durable write. If the write fails, the
      // caller must mint a new revision; this prevents stale lower/equal retries
      // from overwriting newer state after queue recovery.
      queue.latestKnownRevision = validation.document.revision;
      try {
        await store.setItem(
          workoutDraftStorageKey(userId),
          serializeWorkoutDraftDocument(validation.document),
        );
        queue.lastPersistedRevision = validation.document.revision;
        queue.initialized = true;
        queue.blockedReason = null;
        return { kind: 'ok' };
      } catch (error) {
        return { kind: 'storage-error', operation: 'write', error };
      }
    });
  }

  async function clear(userId: string, revision: number): Promise<WorkoutDraftClearResult> {
    if (typeof userId !== 'string' || userId.trim().length === 0) {
      return {
        kind: 'storage-error',
        operation: 'remove',
        error: new Error('Workout draft storage userId must be a non-empty string'),
      };
    }
    if (!isPositiveInteger(revision)) {
      return {
        kind: 'storage-error',
        operation: 'remove',
        error: new Error('Workout draft storage clear revision must be a positive integer'),
      };
    }
    return enqueue(userId, async () => {
      const queue = queueFor(userId);
      const seeded = await seedLatestRevision(userId, queue);
      if (seeded.kind === 'storage-error') {
        return { kind: 'storage-error', operation: 'read', error: seeded.error };
      }
      if (seeded.kind === 'invalid') return seeded;

      const latest = queue.latestKnownRevision;
      if (latest !== null && revision <= latest) {
        return { kind: 'stale', latestKnownRevision: latest };
      }

      // Advance ordering guard before durable delete. Same retry contract as write.
      queue.latestKnownRevision = revision;
      try {
        await store.removeItem(workoutDraftStorageKey(userId));
        queue.lastPersistedRevision = null;
        queue.initialized = true;
        return { kind: 'ok' };
      } catch (error) {
        return { kind: 'storage-error', operation: 'remove', error };
      }
    });
  }

  return {
    read,
    write,
    clear,
    _getLatestKnownRevision(userId: string): number | null {
      return queues.get(userId)?.latestKnownRevision ?? null;
    },
  };
}
