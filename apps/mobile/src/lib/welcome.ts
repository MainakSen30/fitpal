export const WELCOME_STORAGE_KEY = 'fitpal-welcome-complete';

/** Unauthenticated landing route; the welcome screen decides intro vs choice. */
export const UNAUTHENTICATED_ENTRY = '/(auth)/welcome' as const;

export type WelcomeStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
};

export function parseWelcomeCompletion(value: string | null): boolean {
  return value === 'true';
}

/**
 * Read failure counts as completed: the app must never block or loop on a
 * broken preference store, and Skip is still available if it does replay.
 */
export async function loadWelcomeCompletion(storage: WelcomeStorage): Promise<boolean> {
  try {
    return parseWelcomeCompletion(await storage.getItem(WELCOME_STORAGE_KEY));
  } catch {
    return true;
  }
}

export async function persistWelcomeCompletion(storage: WelcomeStorage): Promise<boolean> {
  try {
    await storage.setItem(WELCOME_STORAGE_KEY, 'true');
    return true;
  } catch {
    return false;
  }
}

/** Development replay helper: clears only the welcome key. */
export async function removeWelcomeCompletion(storage: WelcomeStorage): Promise<boolean> {
  if (!storage.removeItem) return false;
  try {
    await storage.removeItem(WELCOME_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export type WelcomePhase = 'hidden' | 'intro' | 'choice';

/** Routes on hydration and completion only; authentication is SessionGate's job. */
export function resolveWelcomePhase({
  hydrated,
  completed,
}: {
  hydrated: boolean;
  completed: boolean;
}): WelcomePhase {
  if (!hydrated) return 'hidden';
  return completed ? 'choice' : 'intro';
}
