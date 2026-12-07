import type { OfflineWorkoutAuthorizationCapability } from "./offline-workout-authorization";
import {
  invalidateOfflineWorkoutAuthorization,
  isValidOfflineWorkoutAuthorizationCapability,
  type OfflineWorkoutAuthErrorCategory,
  type OfflineWorkoutAuthResult,
} from "./offline-workout-authorization-storage";

export type OfflineRecoveryDenial =
  | OfflineWorkoutAuthErrorCategory
  | "capability-invalid";

export type OfflineRecoveryState =
  | { status: "locked" }
  | { status: "unlocking" }
  | {
      status: "unlocked";
      capability: OfflineWorkoutAuthorizationCapability;
      workoutId: string;
      readOnly: boolean;
    }
  | { status: "denied"; reason: OfflineRecoveryDenial };

type OfflineRecoverySessionOptions = {
  unlock: () => Promise<OfflineWorkoutAuthResult>;
  now?: () => number;
  validate?: (
    value: unknown,
    input: { now: number; userId: string; workoutId: string },
  ) => boolean;
  invalidate?: typeof invalidateOfflineWorkoutAuthorization;
};

export type OfflineRecoverySession = ReturnType<
  typeof createOfflineRecoverySession
>;

/**
 * Offline route authorization state. The capability lives only in this
 * in-memory controller; it is never persisted, serialized or passed through
 * navigation. Locking bumps a local generation so a late unlock result cannot
 * revive a stale attempt, and invalidates the adapter capability when one may
 * exist.
 */
export function createOfflineRecoverySession(
  options: OfflineRecoverySessionOptions,
) {
  const now = options.now ?? Date.now;
  const validate =
    options.validate ?? isValidOfflineWorkoutAuthorizationCapability;
  const invalidate =
    options.invalidate ?? invalidateOfflineWorkoutAuthorization;

  let state: OfflineRecoveryState = { status: "locked" };
  let generation = 0;
  const listeners = new Set<() => void>();

  function setState(next: OfflineRecoveryState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function getState(): OfflineRecoveryState {
    return state;
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function lock(): void {
    generation += 1;
    if (state.status === "unlocking" || state.status === "unlocked")
      invalidate();
    if (state.status !== "locked") setState({ status: "locked" });
  }

  async function unlock(): Promise<void> {
    if (state.status === "unlocking" || state.status === "unlocked") return;

    const attempt = ++generation;
    setState({ status: "unlocking" });

    let result: OfflineWorkoutAuthResult;
    try {
      result = await options.unlock();
    } catch {
      if (attempt === generation)
        setState({ status: "denied", reason: "secure-store-failure" });
      return;
    }

    // A lock, background transition or newer unlock happened while waiting.
    if (attempt !== generation) return;

    if (!result.ok) {
      setState({ status: "denied", reason: result.reason });
      return;
    }

    let valid = false;
    try {
      valid = validate(result.capability, {
        now: now(),
        userId: result.record.userId,
        workoutId: result.workoutId,
      });
    } catch {
      valid = false;
    }
    if (!valid) {
      invalidate();
      setState({ status: "denied", reason: "capability-invalid" });
      return;
    }

    setState({
      status: "unlocked",
      capability: result.capability,
      workoutId: result.workoutId,
      readOnly: result.readOnly,
    });
  }

  function handleAppStateChange(next: string): void {
    if (next === "inactive" || next === "background") lock();
  }

  return { getState, subscribe, unlock, lock, handleAppStateChange };
}

/** Only a genuine network failure may offer the restricted offline route. */
export function canEnterOfflineRecovery(state: {
  status: string;
  errorReason?: string;
}): boolean {
  return state.status === "error" && state.errorReason === "network";
}
