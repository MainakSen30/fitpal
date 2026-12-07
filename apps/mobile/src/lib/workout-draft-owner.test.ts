/// <reference types="bun-types" />
import { describe, expect, it, mock } from 'bun:test';

mock.module('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
import {
  WORKOUT_DRAFT_OWNER_KEY,
  clearLocalWorkoutDraftOwner,
  parseLocalWorkoutDraftOwner,
  readLocalWorkoutDraftOwner,
  recordLocalWorkoutDraftOwner,
  resolveLocalDraftAccess,
  readLocalDraftOwnerForOfflineScope,
  type WorkoutDraftOwnerStorageLike,
} from './workout-draft-owner';

function makeStore(initial: Record<string, string> = {}): WorkoutDraftOwnerStorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItemAsync: mock(async (key: string) => (key in data ? data[key] : null)),
    setItemAsync: mock(async (key: string, value: string) => {
      data[key] = value;
    }),
    deleteItemAsync: mock(async (key: string) => {
      delete data[key];
    }),
  };
}

describe('local workout draft owner record', () => {
  it('parses a valid owner record', () => {
    expect(parseLocalWorkoutDraftOwner(JSON.stringify({ userId: 'user-1' }))).toEqual({ userId: 'user-1' });
  });

  it('rejects missing/corrupt/invalid records', () => {
    expect(parseLocalWorkoutDraftOwner(null)).toBeNull();
    expect(parseLocalWorkoutDraftOwner('')).toBeNull();
    expect(parseLocalWorkoutDraftOwner('{')).toBeNull();
    expect(parseLocalWorkoutDraftOwner(JSON.stringify({ userId: '' }))).toBeNull();
    expect(parseLocalWorkoutDraftOwner(JSON.stringify({ userId: 1 }))).toBeNull();
    expect(parseLocalWorkoutDraftOwner(JSON.stringify({ userId: 'u', extra: true }))).toBeNull();
  });

  it('records and reads previously verified identity', async () => {
    const store = makeStore();
    expect(await recordLocalWorkoutDraftOwner('user-1', store)).toBe(true);
    expect(await readLocalWorkoutDraftOwner(store)).toEqual({ userId: 'user-1' });
    expect(store.data[WORKOUT_DRAFT_OWNER_KEY]).toContain('user-1');
  });

  it('missing identity does not authorize draft access', async () => {
    const store = makeStore();
    expect(await readLocalWorkoutDraftOwner(store)).toBeNull();
    expect(await resolveLocalDraftAccess('user-1', store)).toEqual({ kind: 'no-owner' });
  });

  it('corrupt identity metadata fails closed', async () => {
    const store = makeStore({ [WORKOUT_DRAFT_OWNER_KEY]: '{bad' });
    expect(await readLocalWorkoutDraftOwner(store)).toBeNull();
    expect(await resolveLocalDraftAccess('user-1', store)).toEqual({ kind: 'no-owner' });
  });

  it('unavailable storage fails closed', async () => {
    const store: WorkoutDraftOwnerStorageLike = {
      getItemAsync: async () => {
        throw new Error('SecureStore unavailable');
      },
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    };
    expect(await readLocalWorkoutDraftOwner(store)).toBeNull();
    expect(await resolveLocalDraftAccess('user-1', store)).toEqual({ kind: 'no-owner' });
  });

  it('different server-resolved user cannot access another user draft owner record', async () => {
    const store = makeStore();
    await recordLocalWorkoutDraftOwner('user-a', store);
    expect(await resolveLocalDraftAccess('user-b', store)).toEqual({
      kind: 'owner-mismatch',
      ownerUserId: 'user-a',
    });
  });

  it('matching server-resolved user is allowed for local draft scope check', async () => {
    const store = makeStore();
    await recordLocalWorkoutDraftOwner('user-a', store);
    expect(await resolveLocalDraftAccess('user-a', store)).toEqual({ kind: 'allowed', userId: 'user-a' });
  });

  it('credential/account switch overwrites owner record but does not grant cross-account access', async () => {
    const store = makeStore();
    await recordLocalWorkoutDraftOwner('user-a', store);
    // later a different server-verified user signs in on same device
    await recordLocalWorkoutDraftOwner('user-b', store);
    expect(await resolveLocalDraftAccess('user-a', store)).toEqual({ kind: 'owner-mismatch', ownerUserId: 'user-b' });
    expect(await resolveLocalDraftAccess('user-b', store)).toEqual({ kind: 'allowed', userId: 'user-b' });
  });

  it('no server-resolved user fails closed (local identity never authorizes API sync)', async () => {
    const store = makeStore();
    await recordLocalWorkoutDraftOwner('user-a', store);
    expect(await resolveLocalDraftAccess(null, store)).toEqual({ kind: 'no-owner' });
    expect(await resolveLocalDraftAccess(undefined, store)).toEqual({ kind: 'no-owner' });
    expect(await resolveLocalDraftAccess('', store)).toEqual({ kind: 'no-owner' });
  });

  it('offline scope returns owner only as a local storage namespace hint', async () => {
    const store = makeStore();
    expect(await readLocalDraftOwnerForOfflineScope(store)).toBeNull();
    await recordLocalWorkoutDraftOwner('user-a', store);
    expect(await readLocalDraftOwnerForOfflineScope(store)).toBe('user-a');
  });

  it('clear is best-effort and does not throw', async () => {
    const store = makeStore();
    await recordLocalWorkoutDraftOwner('user-a', store);
    expect(await clearLocalWorkoutDraftOwner(store)).toBe(true);
    expect(await readLocalWorkoutDraftOwner(store)).toBeNull();
  });
});
