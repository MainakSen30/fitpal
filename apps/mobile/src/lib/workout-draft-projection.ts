import { resolveLocalDraftAccess, type WorkoutDraftOwnerStorageLike } from './workout-draft-owner';
import type {
  WorkoutDraftDocument,
  WorkoutDraftOperation,
  WorkoutDraftStorageController,
} from './workout-draft-storage';
import type { Workout, WorkoutDetail } from './workout';

/** Query keys carry the user id so a projection is never shared across accounts. */
export const workoutDraftProjectionKeys = {
  all: (userId: string) => ['workout-draft-projection', userId] as const,
  detail: (userId: string, workoutId: string) =>
    [...workoutDraftProjectionKeys.all(userId), workoutId] as const,
  /** One draft per user, so this lookup needs no server-provided workout id. */
  draft: (userId: string) => [...workoutDraftProjectionKeys.all(userId), 'draft'] as const,
};

export type WorkoutDraftProjection = {
  /** 'local' while the persisted draft has operations that are not durably confirmed. */
  source: 'server' | 'local';
  /** Effective detail for rendering. The server object is returned untouched for 'server'. */
  detail: WorkoutDetail;
  pendingOperationCount: number;
  rejectedOperations: WorkoutDraftOperation[];
  draftRevision: number | null;
};

/**
 * Reads the persisted draft for an authenticated user without creating,
 * modifying or deleting anything. Ownership must match; missing/corrupt/
 * future-version documents are treated as absent (storage preserves them).
 */
export async function loadWorkoutDraftForProjection(options: {
  userId: string;
  /** When provided, the persisted snapshot must belong to this workout. */
  workoutId?: string;
  storage: WorkoutDraftStorageController;
  ownerStore?: WorkoutDraftOwnerStorageLike;
}): Promise<WorkoutDraftDocument | null> {
  const access = await resolveLocalDraftAccess(options.userId, options.ownerStore);
  if (access.kind !== 'allowed') return null;
  const read = await options.storage.read(options.userId);
  if (read.kind !== 'ok') return null;
  const snapshot = read.document.workoutSnapshot;
  if (options.workoutId && snapshot && snapshot.workout.id !== options.workoutId) return null;
  return read.document;
}

/**
 * Workout that a persisted draft may anchor the screen with when the server
 * list is unavailable. Completed snapshots are only recovered while they still
 * carry unresolved operations, so finalized drafts do not resurrect a session.
 */
export function recoverableDraftWorkout(draft: WorkoutDraftDocument | null): Workout | null {
  const snapshot = draft?.workoutSnapshot;
  if (!snapshot) return null;
  if (snapshot.workout.status === 'in_progress') return snapshot.workout;
  return (draft?.pendingOperations.length ?? 0) > 0 ? snapshot.workout : null;
}

/** Scopes a persisted draft to the workout currently displayed. */
export function draftForWorkout(
  draft: WorkoutDraftDocument | null,
  workoutId: string | null,
): WorkoutDraftDocument | null {
  if (!draft || !workoutId) return null;
  const snapshotId = draft.workoutSnapshot?.workout.id;
  if (snapshotId) return snapshotId === workoutId ? draft : null;
  return draft.pendingOperations.some((op) => op.workoutId === workoutId) ? draft : null;
}

/**
 * Projects a persisted draft over a server response.
 *
 * The local snapshot wins only while unsynced operations exist; once the
 * coordinator durably confirms and removes them, the server response is
 * authoritative again. This deliberately uses operation state, not wall-clock
 * timestamps, to decide.
 */
export function projectWorkoutDetail(
  serverDetail: WorkoutDetail | null,
  draft: WorkoutDraftDocument | null,
): WorkoutDraftProjection | null {
  const snapshot = draft?.workoutSnapshot ?? null;
  const relevantOps = serverDetail
    ? (draft?.pendingOperations ?? []).filter((op) => op.workoutId === serverDetail.workout.id)
    : (draft?.pendingOperations ?? []);
  const rejectedOperations = relevantOps.filter((op) => op.state === 'server_rejected');
  const snapshotMatches =
    snapshot !== null && (serverDetail === null || snapshot.workout.id === serverDetail.workout.id);
  const hasUnresolvedOps = relevantOps.length > 0;

  if (snapshot && snapshotMatches && (hasUnresolvedOps || serverDetail === null)) {
    return {
      source: 'local',
      detail: { workout: snapshot.workout, exercises: snapshot.exercises },
      pendingOperationCount: relevantOps.length,
      rejectedOperations,
      draftRevision: draft?.revision ?? null,
    };
  }

  if (serverDetail) {
    return {
      source: 'server',
      detail: serverDetail,
      pendingOperationCount: relevantOps.length,
      rejectedOperations,
      draftRevision: draft?.revision ?? null,
    };
  }

  return null;
}

/** Safe, user-facing labels; never includes ids, payloads or server response data. */
export function describeRejectedOperations(operations: WorkoutDraftOperation[]): string[] {
  const counts = new Map<string, number>();
  for (const op of operations) {
    const label =
      op.type === 'add-set' ? 'Add set' : op.type === 'update-set' ? 'Update set' : 'Finish workout';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, count]) => (count === 1 ? label : `${label} ×${count}`));
}

/** UI policy: only a server-confirmed outcome may be treated as server truth. */
export function isServerConfirmedOutcome(outcome: { kind: string }): boolean {
  return outcome.kind === 'server-confirmed';
}
