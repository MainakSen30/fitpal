import {
  REST_TIMER_DEFAULT_SECONDS,
  createRestTimerState,
  syncRestTimer,
  type RestTimerState,
} from './rest-timer';
import {
  persistedTimerToRestTimerState,
  type RestTimerSnapshot,
  type RestTimerSnapshotInvalidReason,
  type RestTimerSnapshotReadResult,
  type RestTimerStorage,
} from './rest-timer-storage';

export type RestTimerHydrationStatus = 'loading' | 'ready' | 'error';

export type RestTimerHydrationError = 'unsupported-schema' | 'storage-read' | 'storage-delete';

export type RestTimerHydrationOutcome =
  | {
      kind: 'ready';
      source: 'missing' | 'snapshot' | 'invalid';
      state: RestTimerState;
      configuredDurationSeconds: number;
      /** Phase 5.2B handoff: next transition revision must be greater than this. */
      revision: number | null;
      feedbackPending: boolean;
      /** Restored feedback cannot be delivered until Phase 5.2B persists it first. */
      feedbackDeliveryBlocked: boolean;
      invalidReason?: RestTimerSnapshotInvalidReason;
    }
  | { kind: 'error'; reason: RestTimerHydrationError; error?: unknown };

function idleOutcome(
  source: 'missing' | 'invalid',
  invalidReason?: RestTimerSnapshotInvalidReason,
  revision: number | null = null,
): RestTimerHydrationOutcome {
  return {
    kind: 'ready',
    source,
    state: createRestTimerState(),
    configuredDurationSeconds: REST_TIMER_DEFAULT_SECONDS,
    revision,
    feedbackPending: false,
    feedbackDeliveryBlocked: false,
    ...(invalidReason ? { invalidReason } : {}),
  };
}

function restoreSnapshot(snapshot: RestTimerSnapshot, now: number): RestTimerHydrationOutcome {
  const timer = snapshot.timer;

  if (timer.status === 'idle') {
    return {
      kind: 'ready',
      source: 'snapshot',
      state: createRestTimerState(),
      configuredDurationSeconds: snapshot.configuredDurationSeconds,
      revision: snapshot.revision,
      feedbackPending: false,
      feedbackDeliveryBlocked: false,
    };
  }

  if (timer.status === 'complete') {
    if (timer.completionFeedbackDelivered) {
      return {
        kind: 'ready',
        source: 'snapshot',
        state: createRestTimerState(),
        configuredDurationSeconds: snapshot.configuredDurationSeconds,
        revision: snapshot.revision,
        feedbackPending: false,
        feedbackDeliveryBlocked: false,
      };
    }
    return {
      kind: 'ready',
      source: 'snapshot',
      state: persistedTimerToRestTimerState(timer),
      configuredDurationSeconds: snapshot.configuredDurationSeconds,
      revision: snapshot.revision,
      feedbackPending: true,
      feedbackDeliveryBlocked: true,
    };
  }

  if (timer.status === 'running') {
    const state = syncRestTimer(persistedTimerToRestTimerState(timer), now);
    const feedbackPending = state.status === 'complete';
    return {
      kind: 'ready',
      source: 'snapshot',
      state,
      configuredDurationSeconds: snapshot.configuredDurationSeconds,
      revision: snapshot.revision,
      feedbackPending,
      feedbackDeliveryBlocked: true,
    };
  }

  return {
    kind: 'ready',
    source: 'snapshot',
    state: persistedTimerToRestTimerState(timer),
    configuredDurationSeconds: snapshot.configuredDurationSeconds,
    revision: snapshot.revision,
    feedbackPending: false,
    feedbackDeliveryBlocked: true,
  };
}

export function resolveRestTimerHydration(
  result: RestTimerSnapshotReadResult,
  now: number,
): RestTimerHydrationOutcome {
  switch (result.kind) {
    case 'missing':
      // After an explicit-logout clear the durable snapshot is gone but the
      // controller's revision floor must still win, so a same-user re-login
      // writes above the clear instead of colliding with it.
      return idleOutcome('missing', undefined, result.latestKnownRevision ?? null);
    case 'ok':
      return restoreSnapshot(result.snapshot, now);
    case 'invalid':
      if (result.reason === 'unsupported-schema') {
        return { kind: 'error', reason: 'unsupported-schema' };
      }
      // Corrupted/invalid/user-mismatch snapshots were cleaned up by the storage
      // read (or replaced by a newer valid snapshot); fall back to a safe idle.
      return idleOutcome('invalid', result.reason);
    case 'storage-error':
      return {
        kind: 'error',
        reason: result.operation === 'delete' ? 'storage-delete' : 'storage-read',
        error: result.error,
      };
  }
}

/**
 * Reads and restores one user's timer. The result is discarded if `isCurrent`
 * turns false while the read is in flight (identity change or unmount).
 */
export async function loadRestTimerHydration(options: {
  storage: Pick<RestTimerStorage, 'read'>;
  userId: string;
  now?: () => number;
  isCurrent?: () => boolean;
}): Promise<RestTimerHydrationOutcome | null> {
  const isCurrent = options.isCurrent ?? (() => true);
  const result = await options.storage.read(options.userId);
  if (!isCurrent()) return null;
  const outcome = resolveRestTimerHydration(result, (options.now ?? Date.now)());
  return isCurrent() ? outcome : null;
}
