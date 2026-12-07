/// <reference types="bun-types" />
import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import {
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  createOfflineWorkoutAuthorizationRecord,
  type OfflineWorkoutAuthorizationRecord,
} from './offline-workout-authorization';
import { WORKOUT_DRAFT_OWNER_KEY } from './workout-draft-owner';
import type {
  OfflineWorkoutAuthSecureStoreLike,
  OfflineWorkoutProvisioningFailure,
} from './offline-workout-authorization-storage';
import type { WorkoutDraftDocument, WorkoutDraftReadResult } from './workout-draft-storage';

const NOW = 1_700_000_000_000;
const TTL = OFFLINE_WORKOUT_AUTH_TTL_MS;
const USER = 'user-1';
const OTHER_USER = 'user-2';
const WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const EXERCISE_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21';
const SET_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31';

type Deferred = { promise: Promise<void>; resolve: () => void };

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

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

function draftDoc(
  options: {
    userId?: string;
    status?: 'in_progress' | 'completed';
    workoutId?: string;
    pendingOps?: WorkoutDraftDocument['pendingOperations'];
  } = {},
): WorkoutDraftDocument {
  const { userId = USER, status = 'in_progress', workoutId = WORKOUT_ID, pendingOps = [] } = options;
  return {
    schemaVersion: 1,
    userId,
    revision: 1,
    savedAt: NOW,
    workoutSnapshot: {
      workout: {
        id: workoutId,
        routineId: null,
        name: 'Test Workout',
        status,
        startedAt: '2024-12-06T10:00:00Z',
        completedAt: null,
      },
      exercises: [
        {
          id: EXERCISE_ID,
          workoutId,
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
        },
      ],
    },
    pendingOperations: pendingOps,
  };
}

function ownerRaw(userId = USER): string {
  return JSON.stringify({ userId });
}

type SecureState = {
  values: Map<string, string>;
  getCalls: Array<{ key: string; options?: unknown }>;
  setCalls: Array<{ key: string; value: string; options?: unknown }>;
  deleteCalls: Array<{ key: string; options?: unknown }>;
  ops: string[];
  failGet?: unknown;
  failSet?: unknown;
  failDelete?: unknown;
  getEntered?: Deferred;
  getGate?: Deferred;
  setEntered?: Deferred;
  setGate?: Deferred;
  deleteEntered?: Deferred;
  deleteGate?: Deferred;
};

function makeSecureStore(initial: Record<string, string> = {}): {
  store: OfflineWorkoutAuthSecureStoreLike;
  state: SecureState;
} {
  const state: SecureState = {
    values: new Map(Object.entries(initial)),
    getCalls: [],
    setCalls: [],
    deleteCalls: [],
    ops: [],
  };
  const store: OfflineWorkoutAuthSecureStoreLike = {
    async getItemAsync(key, options) {
      state.getCalls.push({ key, options });
      state.getEntered?.resolve();
      if (state.getGate) await state.getGate.promise;
      if (state.failGet !== undefined) throw state.failGet;
      return state.values.get(key) ?? null;
    },
    async setItemAsync(key, value, options) {
      state.setCalls.push({ key, value, options });
      // Gate only the first native write so the queued attempt can run after it.
      if (state.setGate && state.setCalls.length === 1) {
        state.setEntered?.resolve();
        await state.setGate.promise;
      }
      if (state.failSet !== undefined) throw state.failSet;
      state.ops.push('set');
      state.values.set(key, value);
    },
    async deleteItemAsync(key, options) {
      state.deleteCalls.push({ key, options });
      state.deleteEntered?.resolve();
      if (state.deleteGate) await state.deleteGate.promise;
      if (state.failDelete !== undefined) throw state.failDelete;
      state.ops.push('delete');
      state.values.delete(key);
    },
  };
  return { store, state };
}

function makeDraftStorage(
  result: WorkoutDraftReadResult | Error,
  controls: { entered?: Deferred; gate?: Deferred } = {},
) {
  const calls: string[] = [];
  return {
    calls,
    async read(userId: string) {
      calls.push(userId);
      controls.entered?.resolve();
      if (controls.gate) await controls.gate.promise;
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';
type SessionSnapshotLike = { status: SessionStatus; user: { id: string } | null };

let snapshot: SessionSnapshotLike;
let secure: ReturnType<typeof makeSecureStore>;
let draft: ReturnType<typeof makeDraftStorage>;
let biometrics: () => boolean;
let biometricCalls = 0;

const REAL_NOW = Date.now;

// The production entry loads this wiring internally; replacing it is the only
// test seam. No dependency-injected provisioning API exists.
mock.module('./offline-workout-authorization-production-deps', () => ({
  createProvisioningDependencies: () => ({
    session: { getSnapshot: () => snapshot },
    secureStore: secure.store,
    ownerStore: secure.store,
    draftStorage: draft,
    canUseBiometrics: () => {
      biometricCalls += 1;
      return biometrics();
    },
    now: () => Date.now(),
  }),
}));

const adapter = await import('./offline-workout-authorization-storage');
const {
  clearOfflineWorkoutAuthorizationRecord,
  enableOfflineWorkoutAuthorization,
  isValidOfflineWorkoutAuthorizationCapability,
  unlockOfflineWorkoutAuthorization,
  _resetOfflineWorkoutAuthorizationAdapterForTests,
} = adapter;

function resetHarness(): void {
  _resetOfflineWorkoutAuthorizationAdapterForTests();
  snapshot = { status: 'authenticated', user: { id: USER } };
  secure = makeSecureStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
  draft = makeDraftStorage({ kind: 'ok', document: draftDoc() });
  biometrics = () => true;
  biometricCalls = 0;
  Date.now = () => NOW;
}

beforeEach(resetHarness);
afterAll(() => {
  Date.now = REAL_NOW;
  // Module mocks are process-global in Bun; restore so later test files see the
  // real wiring module.
  mock.restore();
});

function storedRecord(): OfflineWorkoutAuthorizationRecord {
  const raw = secure.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
  if (!raw) throw new Error('missing stored record');
  return JSON.parse(raw) as OfflineWorkoutAuthorizationRecord;
}

describe('enableOfflineWorkoutAuthorization boundary', () => {
  it('is the only zero-argument provisioning entry and exposes no DI workflow or raw writer', () => {
    expect(enableOfflineWorkoutAuthorization.length).toBe(0);
    expect('provisionOfflineWorkoutAuthorizationRecord' in adapter).toBe(false);
    expect('runProvisioningWorkflow' in adapter).toBe(false);
    expect('writeProtectedAuthorizationRecord' in adapter).toBe(false);
    expect('writeOfflineWorkoutAuthorizationRecord' in adapter).toBe(false);
    expect('ProvisionOfflineWorkoutAuthorizationDeps' in adapter).toBe(false);
    expect('OfflineWorkoutAuthSessionLike' in adapter).toBe(false);
  });

  it('binds the real session/store/draft/biometrics/clock and writes one protected record without a capability', async () => {
    const result = await enableOfflineWorkoutAuthorization();
    expect(result).toEqual({ ok: true, workoutId: WORKOUT_ID, readOnly: false });
    expect('capability' in result).toBe(false);
    expect(biometricCalls).toBe(1);
    expect(draft.calls).toEqual([USER]);
    expect(secure.state.getCalls.map((call) => call.key)).toContain(WORKOUT_DRAFT_OWNER_KEY);
    expect(secure.state.setCalls).toHaveLength(1);
    const call = secure.state.setCalls[0];
    expect(call.key).toBe(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
    expect(call.options).toEqual({
      requireAuthentication: true,
      authenticationPrompt: adapter.OFFLINE_WORKOUT_AUTH_PROMPT,
    });
    expect(JSON.parse(call.value)).toMatchObject({
      schemaVersion: 1,
      userId: USER,
      workoutId: WORKOUT_ID,
      issuedAt: NOW,
      expiresAt: NOW + TTL,
    });
  });

  it('denies loading, unauthenticated, error and token-only (unverified user) sessions', async () => {
    const cases: Array<{ status: SessionStatus; userId: string | null }> = [
      { status: 'loading', userId: null },
      { status: 'unauthenticated', userId: null },
      { status: 'error', userId: null },
      { status: 'authenticated', userId: null },
    ];
    for (const testCase of cases) {
      resetHarness();
      snapshot = {
        status: testCase.status,
        user: testCase.userId ? { id: testCase.userId } : null,
      };
      expect(await enableOfflineWorkoutAuthorization()).toEqual({
        ok: false,
        reason: 'not-server-authenticated',
      });
      expect(secure.state.setCalls).toHaveLength(0);
    }
  });

  it('denies owner mismatch, missing owner and owner storage failure', async () => {
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'identity-mismatch',
    });
    expect(secure.state.setCalls).toHaveLength(0);

    resetHarness();
    secure.state.values.delete(WORKOUT_DRAFT_OWNER_KEY);
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'owner-missing',
    });

    resetHarness();
    secure.state.failGet = new Error('owner read failed');
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'owner-storage-error',
    });
  });

  it('denies draft identity mismatch, missing, corrupt, storage error and invalid drafts', async () => {
    const cases: Array<{
      draftStorage: ReturnType<typeof makeDraftStorage>;
      reason: OfflineWorkoutProvisioningFailure;
    }> = [
      { draftStorage: makeDraftStorage({ kind: 'invalid', reason: 'user-mismatch' }), reason: 'identity-mismatch' },
      { draftStorage: makeDraftStorage({ kind: 'missing' }), reason: 'draft-missing' },
      { draftStorage: makeDraftStorage({ kind: 'invalid', reason: 'corrupted' }), reason: 'draft-corrupt' },
      { draftStorage: makeDraftStorage(new Error('draft read failed')), reason: 'draft-storage-error' },
      { draftStorage: makeDraftStorage({ kind: 'invalid', reason: 'invalid-shape' }), reason: 'invalid-draft' },
    ];
    for (const testCase of cases) {
      resetHarness();
      draft = testCase.draftStorage;
      expect(await enableOfflineWorkoutAuthorization()).toEqual({
        ok: false,
        reason: testCase.reason,
      });
      expect(secure.state.setCalls).toHaveLength(0);
    }
  });

  it('denies ambiguous workouts and completed-finalized drafts', async () => {
    const ambiguous = draftDoc();
    ambiguous.pendingOperations = [
      {
        type: 'update-set',
        workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12',
        setId: SET_ID,
        payload: { completed: true },
      },
    ];
    draft = makeDraftStorage({ kind: 'ok', document: ambiguous });
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'ambiguous-draft-workout',
    });

    resetHarness();
    draft = makeDraftStorage({
      kind: 'ok',
      document: draftDoc({ status: 'completed', pendingOps: [] }),
    });
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'completed-finalized',
    });
  });

  it('provisions a read-only record for completed drafts with unresolved operations', async () => {
    draft = makeDraftStorage({
      kind: 'ok',
      document: draftDoc({
        status: 'completed',
        pendingOps: [{ type: 'complete-workout', workoutId: WORKOUT_ID, state: 'pending' }],
      }),
    });
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: true,
    });
    expect(secure.state.setCalls).toHaveLength(1);
  });

  it('denies unavailable biometrics and availability-check failure without writing', async () => {
    biometrics = () => false;
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'biometrics-unavailable',
    });
    expect(secure.state.setCalls).toHaveLength(0);

    resetHarness();
    biometrics = () => {
      throw new Error('availability probe failed');
    };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'biometric-check-failed',
    });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it('replaces an existing record deterministically with one protected write', async () => {
    const previous = record({ issuedAt: NOW - 10_000, expiresAt: NOW - 10_000 + TTL });
    secure.state.values.set(OFFLINE_WORKOUT_AUTH_STORAGE_KEY, JSON.stringify(previous));
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);
    expect(secure.state.setCalls).toHaveLength(1);
    expect(storedRecord().issuedAt).toBe(NOW);
    expect(storedRecord().expiresAt).toBe(NOW + TTL);
  });

  it('reports typed write failures, never success, and does not poison the queue', async () => {
    const cases: Array<{ error: Error; reason: OfflineWorkoutProvisioningFailure }> = [
      { error: new Error('something weird'), reason: 'write-failed' },
      { error: new Error('User canceled the authentication'), reason: 'write-auth-cancelled' },
      { error: new Error('Biometry is not available'), reason: 'write-biometric-unavailable' },
    ];
    for (const testCase of cases) {
      resetHarness();
      secure.state.failSet = testCase.error;
      expect(await enableOfflineWorkoutAuthorization()).toEqual({
        ok: false,
        reason: testCase.reason,
      });
      expect(storedRecordSafe()).toBeNull();
    }

    resetHarness();
    secure.state.failSet = new Error('first write fails');
    expect(await enableOfflineWorkoutAuthorization()).toEqual({ ok: false, reason: 'write-failed' });
    secure.state.failSet = undefined;
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);
    expect(secure.state.setCalls).toHaveLength(2);
  });
});

function storedRecordSafe(): OfflineWorkoutAuthorizationRecord | null {
  const raw = secure.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as OfflineWorkoutAuthorizationRecord) : null;
}

describe('provisioning identity races', () => {
  it('denies when the session changes during the owner read', async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    snapshot = { status: 'authenticated', user: { id: OTHER_USER } };
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: 'superseded' });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it('denies when the session changes during the draft read', async () => {
    const entered = deferred();
    const gate = deferred();
    draft = makeDraftStorage({ kind: 'ok', document: draftDoc() }, { entered, gate });

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    snapshot = { status: 'authenticated', user: { id: OTHER_USER } };
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: 'superseded' });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it('denies success when the session changes during the protected write', async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.setEntered = entered;
    secure.state.setGate = gate;

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    snapshot = { status: 'authenticated', user: { id: OTHER_USER } };
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: 'superseded' });
    expect(secure.state.setCalls).toHaveLength(1);
  });

  it('denies when authorization is invalidated while provisioning is in flight', async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    adapter.invalidateOfflineWorkoutAuthorization();
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: 'superseded' });
    expect(secure.state.setCalls).toHaveLength(0);
  });
});

describe('protected mutation serialization', () => {
  it('lets a newer attempt become the final record when the older attempt is already writing', async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.setEntered = entered;
    secure.state.setGate = gate;

    Date.now = () => NOW;
    const older = enableOfflineWorkoutAuthorization();
    await entered.promise;

    Date.now = () => NOW + 1000;
    const newer = enableOfflineWorkoutAuthorization();
    const outcome = await Promise.race([
      newer.then(() => 'settled' as const),
      Promise.resolve('pending' as const),
    ]);
    expect(outcome).toBe('pending');
    expect(secure.state.setCalls).toHaveLength(1);

    gate.resolve();
    expect(await older).toEqual({ ok: false, reason: 'superseded' });
    expect(await newer).toEqual({ ok: true, workoutId: WORKOUT_ID, readOnly: false });
    expect(secure.state.setCalls).toHaveLength(2);
    expect(secure.state.ops).toEqual(['set', 'set']);
    expect(storedRecord().issuedAt).toBe(NOW + 1000);
  });

  it('skips the older write when a newer attempt supersedes it before it enters the queue', async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    Date.now = () => NOW;
    const older = enableOfflineWorkoutAuthorization();
    await entered.promise;

    // Let the newer attempt read normally and complete first.
    secure.state.getEntered = undefined;
    secure.state.getGate = undefined;
    Date.now = () => NOW + 1000;
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);

    gate.resolve();
    expect(await older).toEqual({ ok: false, reason: 'superseded' });
    expect(secure.state.setCalls).toHaveLength(1);
    expect(storedRecord().issuedAt).toBe(NOW + 1000);
  });

  it('does not let a failed newer attempt revive an older stale attempt', async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    const older = enableOfflineWorkoutAuthorization();
    await entered.promise;

    secure.state.getEntered = undefined;
    secure.state.getGate = undefined;
    biometrics = () => false;
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: 'biometrics-unavailable',
    });

    gate.resolve();
    expect(await older).toEqual({ ok: false, reason: 'superseded' });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it('invalidates immediately and deletes only after an in-flight write settles', async () => {
    secure.state.values.set(OFFLINE_WORKOUT_AUTH_STORAGE_KEY, JSON.stringify(record()));
    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: draft,
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
    if (!unlocked.ok) return;

    const setEntered = deferred();
    const setGate = deferred();
    secure.state.setEntered = setEntered;
    secure.state.setGate = setGate;
    const older = enableOfflineWorkoutAuthorization();
    await setEntered.promise;

    const deleteEntered = deferred();
    const deleteGate = deferred();
    secure.state.deleteEntered = deleteEntered;
    secure.state.deleteGate = deleteGate;
    const cleared = clearOfflineWorkoutAuthorizationRecord({ secureStore: secure.store });

    expect(
      isValidOfflineWorkoutAuthorizationCapability(unlocked.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
    expect(secure.state.deleteCalls).toHaveLength(0);

    setGate.resolve();
    expect(await older).toEqual({ ok: false, reason: 'superseded' });
    await deleteEntered.promise;
    deleteGate.resolve();
    expect(await cleared).toEqual({ ok: true });
    expect(secure.state.ops).toEqual(['set', 'delete']);
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(false);
  });

  it('reports typed clear failure, keeps in-memory invalidation and never claims success', async () => {
    secure.state.values.set(OFFLINE_WORKOUT_AUTH_STORAGE_KEY, JSON.stringify(record()));
    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: draft,
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
    if (!unlocked.ok) return;

    secure.state.failDelete = new Error('delete failed');
    const cleared = await clearOfflineWorkoutAuthorizationRecord({ secureStore: secure.store });

    expect(cleared).toEqual({ ok: false, reason: 'secure-store-failure', cause: expect.any(Error) });
    expect(
      isValidOfflineWorkoutAuthorizationCapability(unlocked.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(true);
  });

  it('orders a new provision after a clear and after the in-flight write', async () => {
    const setEntered = deferred();
    const setGate = deferred();
    secure.state.setEntered = setEntered;
    secure.state.setGate = setGate;

    Date.now = () => NOW;
    const older = enableOfflineWorkoutAuthorization();
    await setEntered.promise;

    const deleteEntered = deferred();
    const deleteGate = deferred();
    secure.state.deleteEntered = deleteEntered;
    secure.state.deleteGate = deleteGate;
    const cleared = clearOfflineWorkoutAuthorizationRecord({ secureStore: secure.store });

    Date.now = () => NOW + 2000;
    const newer = enableOfflineWorkoutAuthorization();

    setGate.resolve();
    expect(await older).toEqual({ ok: false, reason: 'superseded' });
    await deleteEntered.promise;
    deleteGate.resolve();
    expect(await cleared).toEqual({ ok: true });
    expect(await newer).toEqual({ ok: true, workoutId: WORKOUT_ID, readOnly: false });
    expect(secure.state.ops).toEqual(['set', 'delete', 'set']);
    expect(storedRecord().issuedAt).toBe(NOW + 2000);
  });

  it('keeps a stale attempt from writing after a new attempt succeeds', async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    const stale = enableOfflineWorkoutAuthorization();
    await entered.promise;

    const cleared = await clearOfflineWorkoutAuthorizationRecord({ secureStore: secure.store });
    expect(cleared).toEqual({ ok: true });

    secure.state.getEntered = undefined;
    secure.state.getGate = undefined;
    Date.now = () => NOW + 3000;
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);

    gate.resolve();
    expect(await stale).toEqual({ ok: false, reason: 'superseded' });
    expect(secure.state.setCalls).toHaveLength(1);
    expect(storedRecord().issuedAt).toBe(NOW + 3000);
  });
});