/**
 * Process-lifetime launch marker. A module instance lives as long as the JS
 * runtime, so a component remount or Fast Refresh cannot start a second intro,
 * while a new process gets a fresh cycle.
 */
export type LaunchCycle = { started: boolean };

export function createLaunchCycle(): LaunchCycle {
  return { started: false };
}

export const appLaunchCycle = createLaunchCycle();

export function consumeLaunch(cycle: LaunchCycle): boolean {
  if (cycle.started) return false;
  cycle.started = true;
  return true;
}

export type LaunchState = 'intro' | 'waiting-for-session' | 'complete';

/** The intro holds the screen until both animation and session resolution end. */
export function resolveLaunchState({
  introDone,
  sessionReady,
}: {
  introDone: boolean;
  sessionReady: boolean;
}): LaunchState {
  if (!introDone) return 'intro';
  if (!sessionReady) return 'waiting-for-session';
  return 'complete';
}
