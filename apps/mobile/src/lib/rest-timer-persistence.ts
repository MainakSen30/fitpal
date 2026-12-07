/**
 * Phase 5.2B: provider-side transition persistence.
 *
 * The pure engine stays the only in-memory source of truth and the storage
 * controller stays the only writer. This module only allocates user-scoped,
 * strictly increasing revisions and snapshots the current engine state.
 *
 * Boundary of responsibility:
 * 1. Storage controller (`rest-timer-storage.ts`) serializes writes/clears per
 *    user and rejects revisions that are not greater than the latest durable
 *    revision. No second queue is created here.
 * 2. This module allocates one fresh revision per persisted transition, before
 *    the async write starts, so a failed write can never be retried with the
 *    same revision. Revisions are seeded from hydration and survive idle.
 * 3. The provider guards hydration/identity (`rest-timer-provider.tsx`): it
 *    never calls this module before hydration completes for the active user,
 *    resets it on identity change, and ignores results from an old user.
 */

import type { RestTimerState } from './rest-timer';
import {
  REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
  restTimerStateToPersistedTimer,
  type RestTimerSnapshotInvalidReason,
  type RestTimerSnapshotWriteResult,
  type RestTimerStorage,
} from './rest-timer-storage';

export type RestTimerPersistenceError =
  | 'conflict'
  | 'storage'
  | 'invalid'
  | 'unsupported-schema';

export type RestTimerPersistResult =
  | { kind: 'ok'; revision: number }
  /** No write happened: not seeded for this user, or identity changed. */
  | { kind: 'skipped' }
  | { kind: 'stale'; revision: number; latestKnownRevision: number | null }
  | {
      kind: 'failed';
      revision: number;
      operation: 'read' | 'write';
      error: unknown;
    }
  | {
      kind: 'invalid';
      revision: number;
      reason: RestTimerSnapshotInvalidReason;
    };

export type RestTimerPersistence = {
  /** Seeds the next revision for a hydrated user. Null means start at 1. */
  seed(userId: string, revision: number | null): void;
  /** Clears the in-memory seed on identity change; durable revisions are untouched. */
  reset(): void;
  persist(input: {
    userId: string;
    state: RestTimerState;
    configuredDurationSeconds: number;
    completionFeedbackDelivered?: boolean;
  }): Promise<RestTimerPersistResult>;
};

/** Users whose explicit logout is in progress; new writes are refused. */
const logoutBlockedUsers = new Set<string>();

/** Stops new persistence for a user whose explicit logout is underway. */
export function beginRestTimerLogout(userId: string): void {
  logoutBlockedUsers.add(userId);
}

/** Re-opens persistence when a logout is aborted or a new session hydrates. */
export function endRestTimerLogout(userId: string): void {
  logoutBlockedUsers.delete(userId);
}

export function isRestTimerLogoutBlocked(userId: string): boolean {
  return logoutBlockedUsers.has(userId);
}

export type RestTimerLogoutClearResult =
  | { kind: 'cleared'; revision: number }
  | { kind: 'skipped' }
  | {
      kind: 'failed';
      reason: 'read' | 'stale' | 'invalid' | 'storage';
      revision?: number;
    };

export type RestTimerLogoutCleanup = {
  clear(userId: string | null | undefined): Promise<RestTimerLogoutClearResult>;
  release(userId: string): void;
};

type RevisionFloorSource = {
  /** Storage controller's highest revision seen for a user, even if it failed. */
  _getLatestKnownRevision?: (userId: string) => number | null;
};

/**
 * Explicit-logout cleanup. Blocks new writes synchronously, forces the shared
 * storage controller to observe every already-accepted write, then clears with
 * a revision strictly greater than all of them. Serialization stays in the
 * storage controller's per-user queue; clear is therefore ordered after every
 * accepted write.
 */
export function createRestTimerLogoutCleanup(
  options: { storage: Pick<RestTimerStorage, 'read' | 'clear'> & RevisionFloorSource },
): RestTimerLogoutCleanup {
  return {
    async clear(userId) {
      if (typeof userId !== 'string' || userId.trim().length === 0) {
        // Never guess a key: no resolved id means no storage mutation at all.
        return { kind: 'skipped' };
      }

      // Block synchronously so no transition can be accepted between choosing
      // the clear revision and deleting the snapshot.
      beginRestTimerLogout(userId);

      // Force the shared controller to observe the durable revision. Any write
      // already accepted for this user runs first in the same per-user queue.
      const read = await options.storage.read(userId);
      if (read.kind === 'storage-error') {
        endRestTimerLogout(userId);
        return { kind: 'failed', reason: 'read' };
      }

      const durableRevision = read.kind === 'ok' ? read.snapshot.revision : null;
      const latestKnown = options.storage._getLatestKnownRevision?.(userId) ?? null;
      const revision = Math.max(durableRevision ?? 0, latestKnown ?? 0) + 1;

      const result = await options.storage.clear(userId, revision);
      switch (result.kind) {
        case 'ok':
          // Stay blocked after the clear. The next authenticated hydration for
          // this user re-opens writes, so a late outgoing-session transition
          // cannot recreate the snapshot.
          return { kind: 'cleared', revision };
        case 'stale':
          endRestTimerLogout(userId);
          return { kind: 'failed', reason: 'stale', revision };
        case 'invalid':
          endRestTimerLogout(userId);
          return { kind: 'failed', reason: 'invalid', revision };
        case 'storage-error':
          endRestTimerLogout(userId);
          return { kind: 'failed', reason: 'storage', revision };
      }
    },

    release(userId) {
      endRestTimerLogout(userId);
    },
  };
}

export function restTimerPersistenceError(
  result: RestTimerPersistResult,
): RestTimerPersistenceError | null {
  switch (result.kind) {
    case 'ok':
    case 'skipped':
      return null;
    case 'stale':
      return 'conflict';
    case 'failed':
      return 'storage';
    case 'invalid':
      return result.reason === 'unsupported-schema' ? 'unsupported-schema' : 'invalid';
  }
}

function normalizeWriteResult(
  result: RestTimerSnapshotWriteResult,
  revision: number,
): RestTimerPersistResult {
  switch (result.kind) {
    case 'ok':
      return { kind: 'ok', revision };
    case 'stale':
      return { kind: 'stale', revision, latestKnownRevision: result.latestKnownRevision };
    case 'invalid':
      return { kind: 'invalid', revision, reason: result.reason };
    case 'storage-error':
      return {
        kind: 'failed',
        revision,
        operation: result.operation,
        error: result.error,
      };
  }
}

export function createRestTimerPersistence(options: {
  storage: Pick<RestTimerStorage, 'write'>;
  now?: () => number;
}): RestTimerPersistence {
  const now = options.now ?? Date.now;
  let seededUserId: string | null = null;
  let lastRevision: number | null = null;

  return {
    seed(userId, revision) {
      // Re-seeding the same user must never move the revision hint backwards;
      // an unlucky read could otherwise reuse a revision already allocated by an
      // in-flight write.
      if (seededUserId === userId && lastRevision !== null) {
        lastRevision = revision === null ? lastRevision : Math.max(lastRevision, revision);
        return;
      }
      seededUserId = userId;
      lastRevision = revision;
    },

    reset() {
      seededUserId = null;
      lastRevision = null;
    },

    async persist(input) {
      // Refuse new writes once explicit logout has begun for this user.
      if (logoutBlockedUsers.has(input.userId)) {
        return { kind: 'skipped' };
      }
      if (seededUserId === null || seededUserId !== input.userId) {
        return { kind: 'skipped' };
      }

      // Allocate synchronously, before the async write. A failed write consumes
      // the revision so a later attempt must mint a higher one.
      const revision = (lastRevision ?? 0) + 1;
      lastRevision = revision;

      const result = await options.storage.write({
        schemaVersion: REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
        revision,
        userId: input.userId,
        configuredDurationSeconds: input.configuredDurationSeconds,
        timer: restTimerStateToPersistedTimer(
          input.state,
          input.completionFeedbackDelivered ?? false,
        ),
        savedAt: now(),
      });

      // A write that resolves after the identity changed must not touch the new
      // user's revision hints.
      if (seededUserId === input.userId && result.kind === 'stale') {
        const latest = result.latestKnownRevision;
        if (latest !== null) {
          lastRevision = lastRevision === null ? latest : Math.max(lastRevision, latest);
        }
      }

      return normalizeWriteResult(result, revision);
    },
  };
}
