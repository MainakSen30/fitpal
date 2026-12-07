import {
  REST_TIMER_MAX_SECONDS,
  REST_TIMER_MIN_SECONDS,
  assertRestTimerDurationSeconds,
  type RestTimerContext,
  type RestTimerState,
} from './rest-timer';

export const REST_TIMER_SNAPSHOT_SCHEMA_VERSION = 1;
export const REST_TIMER_STORAGE_KEY_PREFIX = 'fitpal.rest-timer.v1';

export type RestTimerStorageLike = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

export type RestTimerPersistedTimer =
  | { status: 'idle' }
  | {
      status: 'running';
      durationMs: number;
      deadline: number;
      context?: RestTimerContext;
    }
  | {
      status: 'paused';
      durationMs: number;
      remainingMs: number;
      context?: RestTimerContext;
    }
  | {
      status: 'complete';
      durationMs: number;
      context?: RestTimerContext;
      completionFeedbackDelivered: boolean;
    };

export type RestTimerSnapshot = {
  schemaVersion: typeof REST_TIMER_SNAPSHOT_SCHEMA_VERSION;
  revision: number;
  userId: string;
  configuredDurationSeconds: number;
  timer: RestTimerPersistedTimer;
  savedAt: number;
};

export type RestTimerSnapshotInvalidReason =
  | 'corrupted'
  | 'unsupported-schema'
  | 'invalid-shape'
  | 'user-mismatch';

export type RestTimerSnapshotReadResult =
  | {
      kind: 'missing';
      /**
       * Phase 5.4: highest revision this controller has seen for the user. After
       * an explicit-logout clear the durable value is gone but this floor keeps
       * the next same-user session's writes strictly higher.
       */
      latestKnownRevision?: number | null;
    }
  | { kind: 'ok'; snapshot: RestTimerSnapshot }
  | { kind: 'invalid'; reason: RestTimerSnapshotInvalidReason }
  | { kind: 'storage-error'; operation: 'read' | 'delete'; error: unknown };

export type RestTimerSnapshotWriteResult =
  | { kind: 'ok' }
  | { kind: 'stale'; latestKnownRevision: number | null }
  | { kind: 'invalid'; reason: RestTimerSnapshotInvalidReason }
  | { kind: 'storage-error'; operation: 'read' | 'write'; error: unknown };

export type RestTimerSnapshotClearResult =
  | { kind: 'ok' }
  | { kind: 'stale'; latestKnownRevision: number | null }
  | { kind: 'invalid'; reason: RestTimerSnapshotInvalidReason }
  | { kind: 'storage-error'; operation: 'read' | 'delete'; error: unknown };

export type RestTimerStorage = {
  read: (userId: string) => Promise<RestTimerSnapshotReadResult>;
  write: (snapshot: RestTimerSnapshot) => Promise<RestTimerSnapshotWriteResult>;
  clear: (userId: string, revision: number) => Promise<RestTimerSnapshotClearResult>;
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

function normalizeContext(context: unknown): RestTimerContext | undefined | null {
  if (context === undefined) return undefined;
  if (!isRecord(context)) return null;
  const exerciseNameRaw = context.exerciseName;
  const setNumberRaw = context.setNumber;
  if (exerciseNameRaw !== undefined && typeof exerciseNameRaw !== 'string') return null;
  if (
    setNumberRaw !== undefined &&
    (!isFiniteNumber(setNumberRaw) || !Number.isInteger(setNumberRaw) || setNumberRaw < 0)
  ) {
    return null;
  }
  const exerciseName = exerciseNameRaw?.trim();
  const normalized: RestTimerContext = {
    ...(exerciseName ? { exerciseName } : {}),
    ...(setNumberRaw !== undefined ? { setNumber: setNumberRaw } : {}),
  };
  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function isValidDurationMs(durationMs: unknown): durationMs is number {
  return (
    isFiniteNumber(durationMs) &&
    Number.isInteger(durationMs) &&
    durationMs >= REST_TIMER_MIN_SECONDS * 1000 &&
    durationMs <= REST_TIMER_MAX_SECONDS * 1000
  );
}

function validatePersistedTimer(value: unknown): RestTimerPersistedTimer | null {
  if (!isRecord(value) || typeof value.status !== 'string') return null;
  switch (value.status) {
    case 'idle':
      return Object.keys(value).length === 1 ? { status: 'idle' } : null;
    case 'running': {
      if (!isValidDurationMs(value.durationMs)) return null;
      if (!isFiniteNumber(value.deadline)) return null;
      const context = normalizeContext(value.context);
      if (context === null) return null;
      const allowed = new Set(['status', 'durationMs', 'deadline', 'context']);
      if (Object.keys(value).some((k) => !allowed.has(k))) return null;
      return {
        status: 'running',
        durationMs: value.durationMs,
        deadline: value.deadline,
        ...(context ? { context } : {}),
      };
    }
    case 'paused': {
      if (!isValidDurationMs(value.durationMs)) return null;
      if (!isNonNegativeInteger(value.remainingMs)) return null;
      if (value.remainingMs > value.durationMs) return null;
      const context = normalizeContext(value.context);
      if (context === null) return null;
      const allowed = new Set(['status', 'durationMs', 'remainingMs', 'context']);
      if (Object.keys(value).some((k) => !allowed.has(k))) return null;
      return {
        status: 'paused',
        durationMs: value.durationMs,
        remainingMs: value.remainingMs,
        ...(context ? { context } : {}),
      };
    }
    case 'complete': {
      if (!isValidDurationMs(value.durationMs)) return null;
      if (typeof value.completionFeedbackDelivered !== 'boolean') return null;
      const context = normalizeContext(value.context);
      if (context === null) return null;
      const allowed = new Set(['status', 'durationMs', 'context', 'completionFeedbackDelivered']);
      if (Object.keys(value).some((k) => !allowed.has(k))) return null;
      return {
        status: 'complete',
        durationMs: value.durationMs,
        completionFeedbackDelivered: value.completionFeedbackDelivered,
        ...(context ? { context } : {}),
      };
    }
    default:
      return null;
  }
}

export function restTimerStorageKey(userId: string): string {
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    throw new Error('Rest timer storage userId must be a non-empty string');
  }
  return `${REST_TIMER_STORAGE_KEY_PREFIX}.${encodeURIComponent(userId)}`;
}

export function serializeRestTimerSnapshot(snapshot: RestTimerSnapshot): string {
  const validated = validateRestTimerSnapshot(snapshot, snapshot.userId);
  if (!validated.ok) {
    throw new Error(`Invalid rest timer snapshot: ${validated.reason}`);
  }
  return JSON.stringify(validated.snapshot);
}

export type RestTimerSnapshotValidation =
  | { ok: true; snapshot: RestTimerSnapshot }
  | {
      ok: false;
      reason: RestTimerSnapshotInvalidReason;
    };

export function validateRestTimerSnapshot(
  value: unknown,
  expectedUserId: string,
): RestTimerSnapshotValidation {
  if (typeof expectedUserId !== 'string' || expectedUserId.trim().length === 0) {
    return { ok: false, reason: 'user-mismatch' };
  }
  if (!isRecord(value)) return { ok: false, reason: 'invalid-shape' };

  const version = value.schemaVersion;
  if (version !== REST_TIMER_SNAPSHOT_SCHEMA_VERSION) {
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

  let configuredDurationSeconds: number;
  try {
    configuredDurationSeconds = assertRestTimerDurationSeconds(
      value.configuredDurationSeconds as number,
    );
  } catch {
    return { ok: false, reason: 'invalid-shape' };
  }

  const timer = validatePersistedTimer(value.timer);
  if (!timer) return { ok: false, reason: 'invalid-shape' };

  const allowed = new Set([
    'schemaVersion',
    'revision',
    'userId',
    'configuredDurationSeconds',
    'timer',
    'savedAt',
  ]);
  if (Object.keys(value).some((k) => !allowed.has(k))) {
    return { ok: false, reason: 'invalid-shape' };
  }

  return {
    ok: true,
    snapshot: {
      schemaVersion: REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
      revision: value.revision,
      userId: value.userId,
      configuredDurationSeconds,
      timer,
      savedAt: value.savedAt,
    },
  };
}

export function parseRestTimerSnapshot(
  raw: string | null,
  expectedUserId: string,
): RestTimerSnapshotReadResult {
  if (raw === null) return { kind: 'missing' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'invalid', reason: 'corrupted' };
  }
  const validated = validateRestTimerSnapshot(parsed, expectedUserId);
  if (!validated.ok) return { kind: 'invalid', reason: validated.reason };
  return { kind: 'ok', snapshot: validated.snapshot };
}

export function restTimerStateToPersistedTimer(
  state: RestTimerState,
  completionFeedbackDelivered: boolean,
): RestTimerPersistedTimer {
  switch (state.status) {
    case 'idle':
      return { status: 'idle' };
    case 'running':
      return {
        status: 'running',
        durationMs: state.durationMs,
        deadline: state.deadline,
        ...(state.context ? { context: state.context } : {}),
      };
    case 'paused':
      return {
        status: 'paused',
        durationMs: state.durationMs,
        remainingMs: state.remainingMs,
        ...(state.context ? { context: state.context } : {}),
      };
    case 'complete':
      return {
        status: 'complete',
        durationMs: state.durationMs,
        completionFeedbackDelivered,
        ...(state.context ? { context: state.context } : {}),
      };
  }
}

export function persistedTimerToRestTimerState(timer: RestTimerPersistedTimer): RestTimerState {
  switch (timer.status) {
    case 'idle':
      return { status: 'idle' };
    case 'running':
      return {
        status: 'running',
        durationMs: timer.durationMs,
        deadline: timer.deadline,
        ...(timer.context ? { context: timer.context } : {}),
      };
    case 'paused':
      return {
        status: 'paused',
        durationMs: timer.durationMs,
        remainingMs: timer.remainingMs,
        ...(timer.context ? { context: timer.context } : {}),
      };
    case 'complete':
      return {
        status: 'complete',
        durationMs: timer.durationMs,
        ...(timer.context ? { context: timer.context } : {}),
      };
  }
}

export function createInMemoryRestTimerStorage(): RestTimerStorageLike & {
  values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    async getItemAsync(key: string): Promise<string | null> {
      return values.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      values.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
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
};

function createQueueState(): QueueState {
  return {
    tail: Promise.resolve(),
    latestKnownRevision: null,
    lastPersistedRevision: null,
    initialized: false,
  };
}

/**
 * Serializes operations on the same storage key across every controller in this
 * JS runtime. SecureStore has no compare-and-set primitive, so external writers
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

export type RestTimerStorageController = RestTimerStorage & {
  /**
   * Test/debug helper: in-memory highest revision known to this controller
   * instance. Null means the controller has not observed durable state yet.
   */
  _getLatestKnownRevision(userId: string): number | null;
};

type SeedResult =
  | { kind: 'ok' }
  | { kind: 'invalid'; reason: RestTimerSnapshotInvalidReason }
  | { kind: 'storage-error'; operation: 'read'; error: unknown };

export function getDefaultRestTimerSecureStore(): RestTimerStorageLike {
  // Lazy require so pure snapshot helpers/tests do not import react-native.
  const SecureStore = require('expo-secure-store') as RestTimerStorageLike;
  return SecureStore;
}

/**
 * Creates a per-user serialized rest timer storage controller.
 *
 * Revision contract (Phase 5.1.1, for future provider integration):
 * - Revisions are positive integers allocated by the caller.
 * - A revision must be strictly greater than the latest known durable revision
 *   for that user. `revision <= latestKnownRevision` is stale/conflict.
 * - The controller seeds its revision guard from persisted SecureStore state on
 *   the first queued mutating operation in a fresh controller instance.
 * - Mutating operations are serialized per user within a controller instance.
 * - SecureStore has no compare-and-set primitive. Operations through this module
 *   are also serialized per storage key across controllers in the same JS runtime,
 *   but external processes/writers remain outside that guarantee. Production
 *   should still use a single shared controller instance.
 * - A failed write/delete does not poison the queue. `latestKnownRevision` may
 *   advance for ordering, so callers should mint a new revision when retrying
 *   after a storage error.
 */
export function createRestTimerStorage(
  options: { secureStore?: RestTimerStorageLike } = {},
): RestTimerStorageController {
  const store = options.secureStore ?? getDefaultRestTimerSecureStore();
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
    const key = restTimerStorageKey(userId);
    const run = () => withProcessKeyLock(key, operation);
    const result = queue.tail.then(run, run);
    queue.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async function seedLatestRevision(userId: string, queue: QueueState): Promise<SeedResult> {
    if (queue.initialized) return { kind: 'ok' };
    const key = restTimerStorageKey(userId);
    let raw: string | null;
    try {
      raw = await store.getItemAsync(key);
    } catch (error) {
      return { kind: 'storage-error', operation: 'read', error };
    }
    const parsed = parseRestTimerSnapshot(raw, userId);
    if (parsed.kind === 'storage-error') {
      // parseRestTimerSnapshot currently returns read/delete/missing/ok/invalid,
      // but keep this defensive for type safety.
      return { kind: 'storage-error', operation: 'read', error: parsed.error };
    }
    if (parsed.kind === 'ok') {
      queue.latestKnownRevision = parsed.snapshot.revision;
      queue.lastPersistedRevision = parsed.snapshot.revision;
      queue.initialized = true;
      return { kind: 'ok' };
    }
    if (parsed.kind === 'missing') {
      queue.latestKnownRevision = null;
      queue.lastPersistedRevision = null;
      queue.initialized = true;
      return { kind: 'ok' };
    }
    // Unsupported future schema is never overwritten/deleted.
    if (parsed.reason === 'unsupported-schema') {
      return { kind: 'invalid', reason: parsed.reason };
    }
    // Corrupted/invalid-shape/user-mismatch snapshots are unsafe and have no
    // trustworthy revision. Allow mutating operations to replace them; read()
    // remains the compare-before-delete cleanup path.
    queue.latestKnownRevision = null;
    queue.lastPersistedRevision = null;
    queue.initialized = true;
    return { kind: 'ok' };
  }

  async function read(userId: string): Promise<RestTimerSnapshotReadResult> {
    if (typeof userId !== 'string' || userId.trim().length === 0) {
      return { kind: 'invalid', reason: 'user-mismatch' };
    }
    const key = restTimerStorageKey(userId);
    return enqueue(userId, async () => {
      const queue = queueFor(userId);
      let raw: string | null;
      try {
        raw = await store.getItemAsync(key);
      } catch (error) {
        return { kind: 'storage-error', operation: 'read', error };
      }

      const parsed = parseRestTimerSnapshot(raw, userId);
      if (parsed.kind === 'ok') {
        if (queue.latestKnownRevision === null || parsed.snapshot.revision > queue.latestKnownRevision) {
          queue.latestKnownRevision = parsed.snapshot.revision;
        }
        if (
          queue.lastPersistedRevision === null ||
          parsed.snapshot.revision > queue.lastPersistedRevision
        ) {
          queue.lastPersistedRevision = parsed.snapshot.revision;
        }
        queue.initialized = true;
        return parsed;
      }

      if (parsed.kind === 'missing') {
        if (!queue.initialized) {
          queue.latestKnownRevision = null;
          queue.lastPersistedRevision = null;
          queue.initialized = true;
        }
        return { kind: 'missing', latestKnownRevision: queue.latestKnownRevision };
      }

      if (parsed.kind === 'storage-error') return parsed;

      // Invalid snapshot cleanup: compare-before-delete, serialized in the same
      // per-user queue and process key lock as mutations. This prevents races
      // between controllers in this runtime. SecureStore has no CAS primitive, so
      // external-process writes between compare and delete cannot be ruled out.
      if (
        parsed.reason === 'corrupted' ||
        parsed.reason === 'invalid-shape' ||
        parsed.reason === 'user-mismatch'
      ) {
        let currentRaw: string | null;
        try {
          currentRaw = await store.getItemAsync(key);
        } catch (error) {
          return { kind: 'storage-error', operation: 'read', error };
        }
        if (currentRaw === raw) {
          try {
            await store.deleteItemAsync(key);
          } catch (error) {
            return { kind: 'storage-error', operation: 'delete', error };
          }
          const afterDelete = await store.getItemAsync(key).catch(() => null);
          // If another writer recreated the key between compare/delete (cross-controller
          // limitation), do not report missing; report observed state.
          if (afterDelete !== null) {
            const afterParsed = parseRestTimerSnapshot(afterDelete, userId);
            if (afterParsed.kind === 'ok') {
              queue.latestKnownRevision =
                queue.latestKnownRevision === null
                  ? afterParsed.snapshot.revision
                  : Math.max(queue.latestKnownRevision, afterParsed.snapshot.revision);
              queue.lastPersistedRevision =
                queue.lastPersistedRevision === null
                  ? afterParsed.snapshot.revision
                  : Math.max(queue.lastPersistedRevision, afterParsed.snapshot.revision);
              queue.initialized = true;
              return afterParsed;
            }
          }
          if (!queue.initialized) {
            queue.latestKnownRevision = null;
            queue.lastPersistedRevision = null;
            queue.initialized = true;
          }
          return parsed;
        }

        const currentParsed = parseRestTimerSnapshot(currentRaw, userId);
        if (currentParsed.kind === 'ok') {
          queue.latestKnownRevision =
            queue.latestKnownRevision === null
              ? currentParsed.snapshot.revision
              : Math.max(queue.latestKnownRevision, currentParsed.snapshot.revision);
          queue.lastPersistedRevision =
            queue.lastPersistedRevision === null
              ? currentParsed.snapshot.revision
              : Math.max(queue.lastPersistedRevision, currentParsed.snapshot.revision);
          queue.initialized = true;
          return currentParsed;
        }
        if (currentParsed.kind === 'missing') {
          if (!queue.initialized) {
            queue.latestKnownRevision = null;
            queue.lastPersistedRevision = null;
            queue.initialized = true;
          }
          return { kind: 'missing', latestKnownRevision: queue.latestKnownRevision };
        }
        if (currentParsed.kind === 'storage-error') {
          return { kind: 'storage-error', operation: 'read', error: currentParsed.error };
        }
        return currentParsed;
      }

      // Unsupported future schema is non-destructive.
      return parsed;
    });
  }

  async function write(snapshot: RestTimerSnapshot): Promise<RestTimerSnapshotWriteResult> {
    const validation = validateRestTimerSnapshot(snapshot, snapshot.userId);
    if (!validation.ok) {
      return { kind: 'invalid', reason: validation.reason };
    }
    const userId = validation.snapshot.userId;
    return enqueue(userId, async () => {
      const queue = queueFor(userId);
      const seeded = await seedLatestRevision(userId, queue);
      if (seeded.kind === 'storage-error') return seeded;
      if (seeded.kind === 'invalid') return seeded;

      const latest = queue.latestKnownRevision;
      if (latest !== null && validation.snapshot.revision <= latest) {
        return { kind: 'stale', latestKnownRevision: latest };
      }

      // Advance ordering guard before the durable write. If the write fails, the
      // caller must mint a new revision; this prevents stale lower/equal retries
      // from overwriting newer state after queue recovery.
      queue.latestKnownRevision = validation.snapshot.revision;
      try {
        await store.setItemAsync(
          restTimerStorageKey(userId),
          serializeRestTimerSnapshot(validation.snapshot),
        );
        queue.lastPersistedRevision = validation.snapshot.revision;
        queue.initialized = true;
        return { kind: 'ok' };
      } catch (error) {
        return { kind: 'storage-error', operation: 'write', error };
      }
    });
  }

  async function clear(userId: string, revision: number): Promise<RestTimerSnapshotClearResult> {
    if (typeof userId !== 'string' || userId.trim().length === 0) {
      return {
        kind: 'storage-error',
        operation: 'delete',
        error: new Error('Rest timer storage userId must be a non-empty string'),
      };
    }
    if (!isPositiveInteger(revision)) {
      return {
        kind: 'storage-error',
        operation: 'delete',
        error: new Error('Rest timer storage clear revision must be a positive integer'),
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
        await store.deleteItemAsync(restTimerStorageKey(userId));
        queue.lastPersistedRevision = null;
        queue.initialized = true;
        return { kind: 'ok' };
      } catch (error) {
        return { kind: 'storage-error', operation: 'delete', error };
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
