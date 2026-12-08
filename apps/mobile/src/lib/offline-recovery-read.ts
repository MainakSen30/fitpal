import type { OfflineRecoverySession } from "./offline-recovery-session";
import type { WorkoutMutationCoordinator } from "./workout-mutation-coordinator";
import type { WorkoutDraftDocument } from "./workout-draft-storage";

export type OfflineDraftReadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; document: WorkoutDraftDocument }
  | { status: "error"; reason: string };

export type OfflineDraftReadController = {
  start: () => void;
  cancel: () => void;
  getState: () => OfflineDraftReadState;
  subscribe: (listener: () => void) => () => void;
};

/**
 * Reads the authorized draft once through the coordinator's restricted path.
 * A stale result (lock/background/unmount/newer read/expired capability) is
 * discarded and never published.
 */
export function createOfflineDraftReadController(options: {
  session: OfflineRecoverySession;
  coordinator: Pick<WorkoutMutationCoordinator, "readRestrictedDraft">;
}): OfflineDraftReadController {
  let state: OfflineDraftReadState = { status: "idle" };
  let generation = 0;
  const listeners = new Set<() => void>();

  function setState(next: OfflineDraftReadState): void {
    state = next;
    for (const l of listeners) l();
  }

  function cancel(): void {
    generation += 1;
    if (state.status !== "idle") setState({ status: "idle" });
  }

  function start(): void {
    const current = options.session.getState();
    if (current.status !== "unlocked") {
      cancel();
      return;
    }

    const run = ++generation;
    const workoutId = current.workoutId;
    setState({ status: "loading" });

    void (async () => {
      let result: Awaited<ReturnType<typeof options.coordinator.readRestrictedDraft>>;
      try {
        result = await options.coordinator.readRestrictedDraft({ workoutId });
      } catch {
        result = { kind: "rejected", reason: "draft-storage-error" };
      }

      if (run !== generation) return;
      const now = options.session.getState();
      if (now.status !== "unlocked" || now.workoutId !== workoutId) {
        if (state.status !== "idle") setState({ status: "idle" });
        return;
      }

      if (result.kind === "ok") {
        setState({ status: "ready", document: result.document });
        return;
      }
      if (
        result.reason === "offline-authorization-invalid" ||
        result.reason === "offline-authorization-required"
      ) {
        options.session.lock();
        if (state.status !== "idle") setState({ status: "idle" });
        return;
      }
      setState({ status: "error", reason: result.reason });
    })();
  }

  return {
    start,
    cancel,
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}