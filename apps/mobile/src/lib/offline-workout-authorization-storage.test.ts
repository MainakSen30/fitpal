/// <reference types="bun-types" />
import { beforeEach, describe, expect, it } from 'bun:test';
import {
  OFFLINE_WORKOUT_AUTH_PROMPT,
  _resetOfflineWorkoutAuthorizationAdapterForTests,
  deleteOfflineWorkoutAuthorizationRecord,
  invalidateOfflineWorkoutAuthorization,
  isValidOfflineWorkoutAuthorizationCapability,
  unlockOfflineWorkoutAuthorization,
  writeOfflineWorkoutAuthorizationRecord,
  type OfflineWorkoutAuthSecureStoreLike,
} from './offline-workout-authorization-storage';
import { OFFLINE_WORKOUT_AUTH_STORAGE_KEY } from './offline-workout-authorization';
import {
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  createOfflineWorkoutAuthorizationRecord,
  type OfflineWorkoutAuthorizationRecord,
} from './offline-workout-authorization';
import {
  WORKOUT_DRAFT_OWNER_KEY,
  type WorkoutDraftOwnerStorageLike,
} from './workout-draft-owner';
import type { WorkoutDraftDocument, WorkoutDraftReadResult, WorkoutDraftStorageController } from './workout-draft-storage';
import type { Workout, WorkoutExercise } from './workout';

const NOW = 1_700_000_000_000;
const TTL = OFFLINE_WORKOUT_AUTH_TTL_MS;
const USER = 'user-1';
const OTHER_USER = 'user-2';
const WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const OTHER_WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12';
const EXERCISE_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21';
const SET_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31';

function record(overrides: Partial<OfflineWorkoutAuthorizationRecord> = {}): OfflineWorkoutAuthorizationRecord {
  const created = createOfflineWorkoutAuthorizationRecord({
    userId: USER,
    workoutId: WORKOUT_ID,
    now: NOW,
    ttlMs: TTL,
  });
  if (!created.ok) throw new Error('fixture');
  return { ...created.record, ...overrides };
}

function workout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: WORKOUT_ID,
    routineId: null,
    name: 'Test Workout',
    status: 'in_progress',
    startedAt: '2024-12-06T10:00:00Z',
    completedAt: null,
    ...overrides,
  };
}

function exercise(overrides: Partial<WorkoutExercise> = {}): WorkoutExercise {
  return {
    id: EXERCISE_ID,
    workoutId: WORKOUT_ID,
    exerciseId: null,
    exerciseNameSnapshot: 'Squat',
    position: 0,
    sets: [
      {
        id: SET_ID,
        workoutExerciseId: EXERCISE_ID,
        setNumber: 1,
        reps: 5,
        weightKg: '100',
        completed: false,
      },
    ],
    ...overrides,
  };
}

function draftDoc(options: { userId?: string; status?: 'in_progress' | 'completed'; workoutId?: string; pendingOps?: WorkoutDraftDocument['pendingOperations'] } = {}): WorkoutDraftDocument {
  const { userId = USER, status = 'in_progress', workoutId = WORKOUT_ID, pendingOps = [] } = options;
  return {
    schemaVersion: 1,
    userId,
    revision: 1,
    savedAt: NOW,
    workoutSnapshot: { workout: workout({ id: workoutId, status }), exercises: [exercise({ workoutId })] },
    pendingOperations: pendingOps,
  };
}

type SecureState = {
  values: Map<string, string>;
  getCalls: Array<{ key: string; options?: unknown }>;
  setCalls: Array<{ key: string; value: string; options?: unknown }>;
  deleteCalls: Array<{ key: string; options?: unknown }>;
  failGet?: unknown;
  failSet?: unknown;
  failDelete?: unknown;
  delayGetMs?: number;
};

function makeSecureStore(initial: Record<string, string> = {}): { store: OfflineWorkoutAuthSecureStoreLike; state: SecureState } {
  const state: SecureState = {
    values: new Map(Object.entries(initial)),
    getCalls: [],
    setCalls: [],
    deleteCalls: [],
  };
  const store: OfflineWorkoutAuthSecureStoreLike = {
    async getItemAsync(key, options) {
      state.getCalls.push({ key, options });
      if (state.delayGetMs) await new Promise((r) => setTimeout(r, state.delayGetMs));
      if (state.failGet !== undefined) throw state.failGet;
      return state.values.get(key) ?? null;
    },
    async setItemAsync(key, value, options) {
      state.setCalls.push({ key, value, options });
      if (state.failSet !== undefined) throw state.failSet;
      state.values.set(key, value);
    },
    async deleteItemAsync(key, options) {
      state.deleteCalls.push({ key, options });
      if (state.failDelete !== undefined) throw state.failDelete;
      state.values.delete(key);
    },
  };
  return { store, state };
}

function makeOwnerStore(initial: Record<string, string> = {}): { store: WorkoutDraftOwnerStorageLike; values: Map<string, string>; failGet?: unknown } {
  const values = new Map(Object.entries(initial));
  const ref = { failGet: undefined as unknown };
  const store: WorkoutDraftOwnerStorageLike = {
    async getItemAsync(key) {
      if (ref.failGet !== undefined) throw ref.failGet;
      return values.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      values.set(key, value);
    },
    async deleteItemAsync(key) {
      values.delete(key);
    },
  };
  return Object.assign({ store, values }, ref);
}

function makeDraftStorage(result: WorkoutDraftReadResult | Error): Pick<WorkoutDraftStorageController, 'read'> & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async read(userId: string) {
      calls.push(userId);
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

function ownerRaw(userId = USER): string {
  return JSON.stringify({ userId });
}

function validSetup() {
  const rec = record();
  const secure = makeSecureStore({ [OFFLINE_WORKOUT_AUTH_STORAGE_KEY]: JSON.stringify(rec) });
  const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
  const draft = makeDraftStorage({ kind: 'ok', document: draftDoc() });
  return { rec, ...secure, owner, ownerStore: owner.store, draft, deps: { secureStore: secure.store, ownerStore: owner.store, draftStorage: draft, now: () => NOW } };
}

beforeEach(() => {
  _resetOfflineWorkoutAuthorizationAdapterForTests();
});

describe('unlockOfflineWorkoutAuthorization', () => {
  it('reads the protected record with requireAuthentication and issues a capability after all checks pass', async () => {
    const { deps, state, draft, rec } = validSetup();
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state.getCalls).toEqual([
      { key: OFFLINE_WORKOUT_AUTH_STORAGE_KEY, options: { requireAuthentication: true, authenticationPrompt: OFFLINE_WORKOUT_AUTH_PROMPT } },
    ]);
    expect(draft.calls).toEqual([USER]);
    expect(result.record).toEqual(rec);
    expect(result.workoutId).toBe(WORKOUT_ID);
    expect(result.readOnly).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(result.capability, { now: NOW, userId: USER, workoutId: WORKOUT_ID })).toBe(true);
  });

  it('uses the record userId only as a lookup hint and rejects owner mismatch', async () => {
    const { deps, owner } = validSetup();
    owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result).toEqual({ ok: false, reason: 'identity-mismatch' });
  });

  it('rejects when draft storage reports a user mismatch (identity binding is independent)', async () => {
    const { deps } = validSetup();
    const draft = makeDraftStorage({ kind: 'invalid', reason: 'user-mismatch' });
    const result = await unlockOfflineWorkoutAuthorization({ ...deps, draftStorage: draft });
    expect(result).toEqual({ ok: false, reason: 'identity-mismatch' });
  });

  it('rejects missing owner record', async () => {
    const { deps } = validSetup();
    const owner = makeOwnerStore();
    const result = await unlockOfflineWorkoutAuthorization({ ...deps, ownerStore: owner.store });
    expect(result).toEqual({ ok: false, reason: 'owner-missing' });
  });

  it('rejects missing draft and corrupt draft distinctly', async () => {
    const a = validSetup();
    const missing = await unlockOfflineWorkoutAuthorization({ ...a.deps, draftStorage: makeDraftStorage({ kind: 'missing' }) });
    expect(missing).toEqual({ ok: false, reason: 'draft-missing' });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const b = validSetup();
    const corrupt = await unlockOfflineWorkoutAuthorization({ ...b.deps, draftStorage: makeDraftStorage({ kind: 'invalid', reason: 'corrupted' }) });
    expect(corrupt).toEqual({ ok: false, reason: 'draft-corrupt' });
  });

  it('rejects workout mismatch and completed-finalized recovery', async () => {
    const a = validSetup();
    const mismatch = await unlockOfflineWorkoutAuthorization({
      ...a.deps,
      draftStorage: makeDraftStorage({ kind: 'ok', document: draftDoc({ workoutId: OTHER_WORKOUT_ID }) }),
    });
    expect(mismatch).toEqual({ ok: false, reason: 'workout-mismatch' });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const b = validSetup();
    const completed = await unlockOfflineWorkoutAuthorization({
      ...b.deps,
      draftStorage: makeDraftStorage({ kind: 'ok', document: draftDoc({ status: 'completed', pendingOps: [] }) }),
    });
    expect(completed).toEqual({ ok: false, reason: 'completed-finalized' });
  });

  it('returns a read-only capability for completed workouts with unresolved operations', async () => {
    const { deps } = validSetup();
    const result = await unlockOfflineWorkoutAuthorization({
      ...deps,
      draftStorage: makeDraftStorage({ kind: 'ok', document: draftDoc({ status: 'completed', pendingOps: [{ type: 'complete-workout', workoutId: WORKOUT_ID, state: 'pending' }] }) }),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.readOnly).toBe(true);
    expect(isValidOfflineWorkoutAuthorizationCapability(result.capability, { now: NOW, userId: USER, workoutId: WORKOUT_ID })).toBe(true);
  });

  it('classifies missing protected record', async () => {
    const secure = makeSecureStore();
    const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
    const draft = makeDraftStorage({ kind: 'ok', document: draftDoc() });
    const result = await unlockOfflineWorkoutAuthorization({ secureStore: secure.store, ownerStore: owner.store, draftStorage: draft, now: () => NOW });
    expect(result).toEqual({ ok: false, reason: 'missing-record' });
  });

  it('classifies auth cancellation/rejection as an auth outcome', async () => {
    const { deps, state } = validSetup();
    state.failGet = new Error('User canceled the authentication');
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('auth-cancelled-or-rejected');
  });

  it('classifies biometric-unavailable failures', async () => {
    const { deps, state } = validSetup();
    state.failGet = new Error('Biometry is not available on this device');
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('biometric-unavailable');
  });

  it('classifies unknown secure-store failures as secure-store-failure', async () => {
    const { deps, state } = validSetup();
    state.failGet = new Error('something weird');
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('secure-store-failure');
  });

  it('rejects malformed protected records without treating them as auth failures', async () => {
    const secure = makeSecureStore({ [OFFLINE_WORKOUT_AUTH_STORAGE_KEY]: '{not json' });
    const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
    const draft = makeDraftStorage({ kind: 'ok', document: draftDoc() });
    const result = await unlockOfflineWorkoutAuthorization({ secureStore: secure.store, ownerStore: owner.store, draftStorage: draft, now: () => NOW });
    expect(result).toEqual({ ok: false, reason: 'malformed-record' });
  });

  it('rejects expired records and clock rollback', async () => {
    const a = validSetup();
    const expired = await unlockOfflineWorkoutAuthorization({ ...a.deps, now: () => NOW + TTL });
    expect(expired).toEqual({ ok: false, reason: 'expired-record' });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const b = validSetup();
    const rollback = await unlockOfflineWorkoutAuthorization({ ...b.deps, now: () => NOW - 1 });
    expect(rollback).toEqual({ ok: false, reason: 'clock-rollback' });
  });

  it('rejects invalid clock', async () => {
    const { deps } = validSetup();
    const result = await unlockOfflineWorkoutAuthorization({ ...deps, now: () => 0 });
    expect(result).toEqual({ ok: false, reason: 'invalid-clock' });
  });

  it('does not trust a caller-supplied draft/owner: reads them from stores', async () => {
    const { deps, owner, state } = validSetup();
    // Even though no caller input exists, prove the adapter reads both stores.
    owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result.ok).toBe(false);
    expect(state.getCalls[0].key).toBe(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
  });
});

describe('capability validation / invalidation / races', () => {
  it('rejects forged, wrong-user, wrong-workout and expired capabilities', async () => {
    const { deps } = validSetup();
    const res = await unlockOfflineWorkoutAuthorization(deps);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const cap = res.capability;

    expect(isValidOfflineWorkoutAuthorizationCapability({ ...cap }, { now: NOW, userId: USER, workoutId: WORKOUT_ID })).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(cap, { now: NOW, userId: OTHER_USER, workoutId: WORKOUT_ID })).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(cap, { now: NOW, userId: USER, workoutId: OTHER_WORKOUT_ID })).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(cap, { now: NOW + TTL, userId: USER, workoutId: WORKOUT_ID })).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(cap, { now: NOW - 1, userId: USER, workoutId: WORKOUT_ID })).toBe(false);
  });

  it('invalidates on logout/background/switch signal and on replacement', async () => {
    const a = validSetup();
    const r1 = await unlockOfflineWorkoutAuthorization(a.deps);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    invalidateOfflineWorkoutAuthorization();
    expect(isValidOfflineWorkoutAuthorizationCapability(r1.capability, { now: NOW, userId: USER, workoutId: WORKOUT_ID })).toBe(false);

    const b = validSetup();
    const r2 = await unlockOfflineWorkoutAuthorization(b.deps);
    const c = validSetup();
    const r3 = await unlockOfflineWorkoutAuthorization(c.deps);
    expect(r2.ok && r3.ok).toBe(true);
    if (!r2.ok || !r3.ok) return;
    expect(isValidOfflineWorkoutAuthorizationCapability(r2.capability, { now: NOW, userId: USER, workoutId: WORKOUT_ID })).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(r3.capability, { now: NOW, userId: USER, workoutId: WORKOUT_ID })).toBe(true);
  });

  it('a late async unlock does not revive an invalidated generation', async () => {
    const { deps, state } = validSetup();
    state.delayGetMs = 30;
    const pending = unlockOfflineWorkoutAuthorization(deps);
    invalidateOfflineWorkoutAuthorization();
    const result = await pending;
    expect(result.ok).toBe(false);
  });

  it('a late async unlock does not override a newer successful unlock', async () => {
    const slow = validSetup();
    slow.state.delayGetMs = 40;
    const p1 = unlockOfflineWorkoutAuthorization(slow.deps);

    const fast = validSetup();
    const r2 = await unlockOfflineWorkoutAuthorization(fast.deps);
    expect(r2.ok).toBe(true);

    const r1 = await p1;
    expect(r1.ok).toBe(false);
    if (!r2.ok) return;
    expect(isValidOfflineWorkoutAuthorizationCapability(r2.capability, { now: NOW, userId: USER, workoutId: WORKOUT_ID })).toBe(true);
  });
});

describe('write/delete primitives', () => {
  it('writes and deletes using protected options', async () => {
    const secure = makeSecureStore();
    const rec = record();
    const w = await writeOfflineWorkoutAuthorizationRecord({ secureStore: secure.store }, rec);
    expect(w).toEqual({ ok: true });
    expect(secure.state.setCalls[0]).toEqual({
      key: OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      value: JSON.stringify(rec),
      options: { requireAuthentication: true, authenticationPrompt: OFFLINE_WORKOUT_AUTH_PROMPT },
    });

    const d = await deleteOfflineWorkoutAuthorizationRecord({ secureStore: secure.store });
    expect(d).toEqual({ ok: true });
    expect(secure.state.deleteCalls[0]).toEqual({
      key: OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      options: { requireAuthentication: true, authenticationPrompt: OFFLINE_WORKOUT_AUTH_PROMPT },
    });
  });

  it('classifies write/delete auth failures', async () => {
    const secure = makeSecureStore();
    secure.state.failSet = new Error('User canceled the operation.');
    const w = await writeOfflineWorkoutAuthorizationRecord({ secureStore: secure.store }, record());
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.reason).toBe('auth-cancelled-or-rejected');

    secure.state.failDelete = new Error('Biometry is not available');
    const d = await deleteOfflineWorkoutAuthorizationRecord({ secureStore: secure.store });
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.reason).toBe('biometric-unavailable');
  });
});