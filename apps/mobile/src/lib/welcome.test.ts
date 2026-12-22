/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  UNAUTHENTICATED_ENTRY,
  WELCOME_STORAGE_KEY,
  loadWelcomeCompletion,
  parseWelcomeCompletion,
  persistWelcomeCompletion,
  removeWelcomeCompletion,
  resolveWelcomePhase,
  type WelcomeStorage,
} from './welcome';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    async getItem(key: string) {
      return data[key] ?? null;
    },
    async setItem(key: string, value: string) {
      data[key] = value;
    },
    async removeItem(key: string) {
      delete data[key];
    },
  } satisfies WelcomeStorage & { data: Record<string, string> };
}

describe('welcome completion persistence', () => {
  it('shows the intro when nothing has been stored', async () => {
    expect(await loadWelcomeCompletion(memoryStorage())).toBe(false);
  });

  it('persists under a non-session key and reloads as completed', async () => {
    const storage = memoryStorage();
    expect(WELCOME_STORAGE_KEY).toBe('fitpal-welcome-complete');
    expect(await persistWelcomeCompletion(storage)).toBe(true);
    expect(storage.data[WELCOME_STORAGE_KEY]).toBe('true');
    expect(await loadWelcomeCompletion(storage)).toBe(true);
  });

  it('only treats the stored true value as completed', () => {
    expect(parseWelcomeCompletion('true')).toBe(true);
    expect(parseWelcomeCompletion('false')).toBe(false);
    expect(parseWelcomeCompletion('1')).toBe(false);
    expect(parseWelcomeCompletion(null)).toBe(false);
  });

  it('clears only the welcome key for a development replay', async () => {
    const storage = memoryStorage({
      [WELCOME_STORAGE_KEY]: 'true',
      'fitpal-theme': 'dark',
    });
    expect(await removeWelcomeCompletion(storage)).toBe(true);
    expect(storage.data[WELCOME_STORAGE_KEY]).toBeUndefined();
    expect(storage.data['fitpal-theme']).toBe('dark');
  });

  it('cannot remove without a removeItem capability', async () => {
    const storage: WelcomeStorage = {
      async getItem() {
        return 'true';
      },
      async setItem() {},
    };
    expect(await removeWelcomeCompletion(storage)).toBe(false);
  });

  it('falls back to completed when storage cannot be read so startup never blocks', async () => {
    const failing: WelcomeStorage = {
      async getItem() {
        throw new Error('storage unavailable');
      },
      async setItem() {},
    };
    expect(await loadWelcomeCompletion(failing)).toBe(true);
  });

  it('reports a failed write without trapping the user', async () => {
    const failing: WelcomeStorage = {
      async getItem() {
        return null;
      },
      async setItem() {
        throw new Error('storage unavailable');
      },
    };
    expect(await persistWelcomeCompletion(failing)).toBe(false);
  });
});

describe('welcome phase routing', () => {
  it('stays hidden until hydration finishes', () => {
    expect(resolveWelcomePhase({ hydrated: false, completed: false })).toBe('hidden');
    expect(resolveWelcomePhase({ hydrated: false, completed: true })).toBe('hidden');
  });

  it('shows the intro on first launch and the choice for returning signed-out users', () => {
    expect(resolveWelcomePhase({ hydrated: true, completed: false })).toBe('intro');
    expect(resolveWelcomePhase({ hydrated: true, completed: true })).toBe('choice');
  });

  it('routes signed-out users to the welcome entry', () => {
    expect(UNAUTHENTICATED_ENTRY).toBe('/(auth)/welcome');
  });
});
