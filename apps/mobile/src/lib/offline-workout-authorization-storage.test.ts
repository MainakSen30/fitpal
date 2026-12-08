/// <reference types="bun-types" />
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
  canUseBiometricAuthentication: () => true,
}));

import {
  OFFLINE_WORKOUT_AUTH_PROMPT,
  _resetOfflineWorkoutAuthorizationAdapterForTests,
  clearOfflineWorkoutAuthorizationRecord,
  invalidateOfflineWorkoutAuthorization,
  isValidOfflineWorkoutAuthorizationCapability,
  revokeOfflineWorkoutAuthorizationForUser,
  unlockOfflineWorkoutAuthorization,
  type OfflineWorkoutAuthSecureStoreLike,
} from "./offline-workout-authorization-storage";
import * as adapter from "./offline-workout-authorization-storage";
import {
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  createOfflineWorkoutAuthorizationRecord,
  offlineWorkoutAuthEpochStorageKey,
  parseOfflineWorkoutAuthorizationEpochRecord,
  serializeOfflineWorkoutAuthorizationEpochRecord,
  type OfflineWorkoutAuthorizationEpochRecord,
  type OfflineWorkoutAuthorizationRecord,
} from "./offline-workout-authorization";
import {
  WORKOUT_DRAFT_OWNER_KEY,
  type WorkoutDraftOwnerStorageLike,
} from "./workout-draft-owner";
import type {
  WorkoutDraftDocument,
  WorkoutDraftReadResult,
  WorkoutDraftStorageController,
} from "./workout-draft-storage";
import type { Workout, WorkoutExercise } from "./workout";

const NOW = 1_700_000_000_000;
const TTL = OFFLINE_WORKOUT_AUTH_TTL_MS;
const USER = "user-1";
const OTHER_USER = "user-2";
const WORKOUT_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
const OTHER_WORKOUT_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12";
const EXERCISE_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21";
const SET_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31";
const GEN = "11111111-1111-4111-8111-111111111111";
const GEN2 = "22222222-2222-4222-8222-222222222222";

function record(
  overrides: Partial<OfflineWorkoutAuthorizationRecord> = {},
): OfflineWorkoutAuthorizationRecord {
  const created = createOfflineWorkoutAuthorizationRecord({
    userId: USER,
    workoutId: WORKOUT_ID,
    now: NOW,
    ttlMs: TTL,
    authorizationEpoch: 1,
    authorizationGeneration: GEN,
  });
  if (!created.ok) throw new Error("fixture");
  return { ...created.record, ...overrides };
}

function epochRecord(
  overrides: Partial<OfflineWorkoutAuthorizationEpochRecord> = {},
): OfflineWorkoutAuthorizationEpochRecord {
  return {
    schemaVersion: 1,
    userId: USER,
    epoch: 1,
    authorizationGeneration: GEN,
    state: "active",
    updatedAt: NOW,
    ...overrides,
  };
}

function workout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: WORKOUT_ID,
    routineId: null,
    name: "Test Workout",
    status: "in_progress",
    startedAt: "2024-12-06T10:00:00Z",
    completedAt: null,
    ...overrides,
  };
}

function exercise(overrides: Partial<WorkoutExercise> = {}): WorkoutExercise {
  return {
    id: EXERCISE_ID,
    workoutId: WORKOUT_ID,
    exerciseId: null,
    exerciseNameSnapshot: "Squat",
    position: 0,
    sets: [
      {
        id: SET_ID,
        workoutExerciseId: EXERCISE_ID,
        setNumber: 1,
        reps: 5,
        weightKg: "100",
        completed: false,
      },
    ],
    ...overrides,
  };
}

function draftDoc(
  options: {
    userId?: string;
    status?: "in_progress" | "completed";
    workoutId?: string;
    pendingOps?: WorkoutDraftDocument["pendingOperations"];
  } = {},
): WorkoutDraftDocument {
  const {
    userId = USER,
    status = "in_progress",
    workoutId = WORKOUT_ID,
    pendingOps = [],
  } = options;
  return {
    schemaVersion: 1,
    userId,
    revision: 1,
    savedAt: NOW,
    workoutSnapshot: {
      workout: workout({ id: workoutId, status }),
      exercises: [exercise({ workoutId })],
    },
    pendingOperations: pendingOps,
  };
}

type Deferred = { promise: Promise<void>; resolve: () => void };
function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

type SecureState = {
  values: Map<string, string>;
  getCalls: Array<{ key: string; options?: unknown }>;
  setCalls: Array<{ key: string; value: string; options?: unknown }>;
  deleteCalls: Array<{ key: string; options?: unknown }>;
  failGet?: unknown;
  failSet?: unknown;
  failDelete?: unknown;
  failGetForKey?: Record<string, unknown>;
  failSetForKey?: Record<string, unknown>;
  getEntered?: Deferred;
  getGate?: Deferred;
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
  };
  const store: OfflineWorkoutAuthSecureStoreLike = {
    async getItemAsync(key, options) {
      state.getCalls.push({ key, options });
      state.getEntered?.resolve();
      if (state.getGate) await state.getGate.promise;
      if (state.failGet !== undefined) throw state.failGet;
      const keyFail = state.failGetForKey?.[key];
      if (keyFail !== undefined) throw keyFail;
      return state.values.get(key) ?? null;
    },
    async setItemAsync(key, value, options) {
      state.setCalls.push({ key, value, options });
      if (state.failSet !== undefined) throw state.failSet;
      const keyFail = state.failSetForKey?.[key];
      if (keyFail !== undefined) throw keyFail;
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

type OwnerState = {
  values: Map<string, string>;
  failGet?: unknown;
  failDelete?: unknown;
  getEntered?: Deferred;
  getGate?: Deferred;
};
function makeOwnerStore(initial: Record<string, string> = {}): {
  store: WorkoutDraftOwnerStorageLike;
  values: Map<string, string>;
  state: OwnerState;
} {
  const state: OwnerState = { values: new Map(Object.entries(initial)) };
  const store: WorkoutDraftOwnerStorageLike = {
    async getItemAsync(key) {
      state.getEntered?.resolve();
      if (state.getGate) await state.getGate.promise;
      if (state.failGet !== undefined) throw state.failGet;
      return state.values.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      state.values.set(key, value);
    },
    async deleteItemAsync(key) {
      if (state.failDelete !== undefined) throw state.failDelete;
      state.values.delete(key);
    },
  };
  return { store, values: state.values, state };
}

function makeDraftStorage(
  result: WorkoutDraftReadResult | Error,
  controls: { entered?: Deferred; gate?: Deferred } = {},
): Pick<WorkoutDraftStorageController, "read"> & { calls: string[] } {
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

function ownerRaw(userId = USER): string {
  return JSON.stringify({ userId });
}

function validSetup() {
  const rec = record();
  const epoch = epochRecord();
  const secure = makeSecureStore({
    [OFFLINE_WORKOUT_AUTH_STORAGE_KEY]: JSON.stringify(rec),
    [offlineWorkoutAuthEpochStorageKey(USER)]:
      serializeOfflineWorkoutAuthorizationEpochRecord(epoch),
  });
  const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
  const draft = makeDraftStorage({ kind: "ok", document: draftDoc() });
  return {
    rec,
    epoch,
    ...secure,
    owner,
    ownerStore: owner.store,
    draft,
    deps: {
      secureStore: secure.store,
      ownerStore: owner.store,
      draftStorage: draft,
      now: () => NOW,
    },
  };
}

beforeEach(() => {
  _resetOfflineWorkoutAuthorizationAdapterForTests();
});

describe("unlockOfflineWorkoutAuthorization", () => {
  it("reads protected record with requireAuthentication and issues capability only with active matching epoch marker", async () => {
    const { deps, state, draft, rec } = validSetup();
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state.getCalls[0]).toEqual({
      key: OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      options: {
        requireAuthentication: true,
        authenticationPrompt: OFFLINE_WORKOUT_AUTH_PROMPT,
      },
    });
    expect(draft.calls).toEqual([USER]);
    expect(result.record).toEqual(rec);
    expect(result.workoutId).toBe(WORKOUT_ID);
    expect(result.readOnly).toBe(false);
    expect(
      isValidOfflineWorkoutAuthorizationCapability(result.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(true);
  });

  it("fails closed when epoch marker is missing", async () => {
    const rec = record();
    const secure = makeSecureStore({
      [OFFLINE_WORKOUT_AUTH_STORAGE_KEY]: JSON.stringify(rec),
    });
    const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
    const draft = makeDraftStorage({ kind: "ok", document: draftDoc() });
    const result = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: owner.store,
      draftStorage: draft,
      now: () => NOW,
    });
    expect(result).toEqual({ ok: false, reason: "revocation-state-missing" });
  });

  it("fails closed when epoch marker is revoked", async () => {
    const { deps, state } = validSetup();
    state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      serializeOfflineWorkoutAuthorizationEpochRecord(
        epochRecord({
          state: "revoked",
          epoch: 2,
          authorizationGeneration: GEN2,
          updatedAt: NOW + 1,
        }),
      ),
    );
    const result = await unlockOfflineWorkoutAuthorization(deps);
    expect(result).toEqual({ ok: false, reason: "revocation-state-revoked" });
  });

  it("fails closed when epoch marker is unreadable/invalid", async () => {
    const a = validSetup();
    a.state.failGetForKey = {
      [offlineWorkoutAuthEpochStorageKey(USER)]: new Error("store down"),
    };
    expect(await unlockOfflineWorkoutAuthorization(a.deps)).toEqual({
      ok: false,
      reason: "revocation-state-unreadable",
    });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const b = validSetup();
    b.state.values.set(offlineWorkoutAuthEpochStorageKey(USER), "{bad");
    expect(await unlockOfflineWorkoutAuthorization(b.deps)).toEqual({
      ok: false,
      reason: "revocation-state-invalid",
    });
  });

  it("fails closed on epoch/generation mismatch and legacy v1 records", async () => {
    const a = validSetup();
    a.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      serializeOfflineWorkoutAuthorizationEpochRecord(
        epochRecord({ epoch: 2, authorizationGeneration: GEN2 }),
      ),
    );
    expect(await unlockOfflineWorkoutAuthorization(a.deps)).toEqual({
      ok: false,
      reason: "authorization-epoch-mismatch",
    });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const b = validSetup();
    b.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      serializeOfflineWorkoutAuthorizationEpochRecord(
        epochRecord({ authorizationGeneration: GEN2 }),
      ),
    );
    expect(await unlockOfflineWorkoutAuthorization(b.deps)).toEqual({
      ok: false,
      reason: "authorization-generation-mismatch",
    });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const legacy = {
      schemaVersion: 1,
      userId: USER,
      workoutId: WORKOUT_ID,
      issuedAt: NOW,
      expiresAt: NOW + TTL,
    };
    const secure = makeSecureStore({
      [OFFLINE_WORKOUT_AUTH_STORAGE_KEY]: JSON.stringify(legacy),
      [offlineWorkoutAuthEpochStorageKey(USER)]:
        serializeOfflineWorkoutAuthorizationEpochRecord(epochRecord()),
    });
    const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
    const draft = makeDraftStorage({ kind: "ok", document: draftDoc() });
    expect(
      await unlockOfflineWorkoutAuthorization({
        secureStore: secure.store,
        ownerStore: owner.store,
        draftStorage: draft,
        now: () => NOW,
      }),
    ).toEqual({ ok: false, reason: "legacy-authorization-record" });
  });

  it("rejects owner/draft mismatch, missing/corrupt draft, wrong workout, and completed-finalized", async () => {
    const a = validSetup();
    a.owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    expect(await unlockOfflineWorkoutAuthorization(a.deps)).toEqual({
      ok: false,
      reason: "identity-mismatch",
    });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const b = validSetup();
    expect(
      await unlockOfflineWorkoutAuthorization({
        ...b.deps,
        draftStorage: makeDraftStorage({
          kind: "invalid",
          reason: "user-mismatch",
        }),
      }),
    ).toEqual({ ok: false, reason: "identity-mismatch" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const c = validSetup();
    expect(
      await unlockOfflineWorkoutAuthorization({
        ...c.deps,
        draftStorage: makeDraftStorage({ kind: "missing" }),
      }),
    ).toEqual({ ok: false, reason: "draft-missing" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const d = validSetup();
    expect(
      await unlockOfflineWorkoutAuthorization({
        ...d.deps,
        draftStorage: makeDraftStorage({
          kind: "invalid",
          reason: "corrupted",
        }),
      }),
    ).toEqual({ ok: false, reason: "draft-corrupt" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const e = validSetup();
    expect(
      await unlockOfflineWorkoutAuthorization({
        ...e.deps,
        draftStorage: makeDraftStorage({
          kind: "ok",
          document: draftDoc({ workoutId: OTHER_WORKOUT_ID }),
        }),
      }),
    ).toEqual({ ok: false, reason: "workout-mismatch" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const f = validSetup();
    expect(
      await unlockOfflineWorkoutAuthorization({
        ...f.deps,
        draftStorage: makeDraftStorage({
          kind: "ok",
          document: draftDoc({ status: "completed", pendingOps: [] }),
        }),
      }),
    ).toEqual({ ok: false, reason: "completed-finalized" });
  });

  it("returns a read-only capability for completed workouts with unresolved operations", async () => {
    const { deps } = validSetup();
    const result = await unlockOfflineWorkoutAuthorization({
      ...deps,
      draftStorage: makeDraftStorage({
        kind: "ok",
        document: draftDoc({
          status: "completed",
          pendingOps: [
            {
              type: "complete-workout",
              workoutId: WORKOUT_ID,
              state: "pending",
            },
          ],
        }),
      }),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.readOnly).toBe(true);
  });

  it("classifies missing/malformed/expired/clock rollback/auth errors", async () => {
    const secure = makeSecureStore({
      [offlineWorkoutAuthEpochStorageKey(USER)]:
        serializeOfflineWorkoutAuthorizationEpochRecord(epochRecord()),
    });
    const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
    const draft = makeDraftStorage({ kind: "ok", document: draftDoc() });
    expect(
      await unlockOfflineWorkoutAuthorization({
        secureStore: secure.store,
        ownerStore: owner.store,
        draftStorage: draft,
        now: () => NOW,
      }),
    ).toEqual({ ok: false, reason: "missing-record" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const bad = makeSecureStore({
      [OFFLINE_WORKOUT_AUTH_STORAGE_KEY]: "{not json",
      [offlineWorkoutAuthEpochStorageKey(USER)]:
        serializeOfflineWorkoutAuthorizationEpochRecord(epochRecord()),
    });
    expect(
      await unlockOfflineWorkoutAuthorization({
        secureStore: bad.store,
        ownerStore: owner.store,
        draftStorage: draft,
        now: () => NOW,
      }),
    ).toEqual({ ok: false, reason: "malformed-record" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const a = validSetup();
    expect(
      await unlockOfflineWorkoutAuthorization({
        ...a.deps,
        now: () => NOW + TTL,
      }),
    ).toEqual({ ok: false, reason: "expired-record" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const b = validSetup();
    expect(
      await unlockOfflineWorkoutAuthorization({
        ...b.deps,
        now: () => NOW - 1,
      }),
    ).toEqual({ ok: false, reason: "clock-rollback" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const c = validSetup();
    c.state.failGet = new Error("User canceled the authentication");
    const cancelled = await unlockOfflineWorkoutAuthorization(c.deps);
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok)
      expect(cancelled.reason).toBe("auth-cancelled-or-rejected");
  });
});

describe("capability validation / invalidation / races", () => {
  it("rejects forged, wrong-user, wrong-workout and expired capabilities", async () => {
    const { deps } = validSetup();
    const res = await unlockOfflineWorkoutAuthorization(deps);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const cap = res.capability;
    expect(
      isValidOfflineWorkoutAuthorizationCapability(
        { ...cap },
        { now: NOW, userId: USER, workoutId: WORKOUT_ID },
      ),
    ).toBe(false);
    expect(
      isValidOfflineWorkoutAuthorizationCapability(cap, {
        now: NOW,
        userId: OTHER_USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
    expect(
      isValidOfflineWorkoutAuthorizationCapability(cap, {
        now: NOW,
        userId: USER,
        workoutId: OTHER_WORKOUT_ID,
      }),
    ).toBe(false);
    expect(
      isValidOfflineWorkoutAuthorizationCapability(cap, {
        now: NOW + TTL,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
  });

  it("invalidates on logout/background/switch signal and on replacement", async () => {
    const a = validSetup();
    const r1 = await unlockOfflineWorkoutAuthorization(a.deps);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    invalidateOfflineWorkoutAuthorization();
    expect(
      isValidOfflineWorkoutAuthorizationCapability(r1.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);

    const b = validSetup();
    const r2 = await unlockOfflineWorkoutAuthorization(b.deps);
    const c = validSetup();
    const r3 = await unlockOfflineWorkoutAuthorization(c.deps);
    expect(r2.ok && r3.ok).toBe(true);
    if (!r2.ok || !r3.ok) return;
    expect(
      isValidOfflineWorkoutAuthorizationCapability(r2.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
    expect(
      isValidOfflineWorkoutAuthorizationCapability(r3.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(true);
  });
});

describe("logout durable revocation (2B.4.7)", () => {
  it("revokes active marker, invalidates capability, clears only matching owner, and keeps draft intact", async () => {
    const { deps, owner, draft } = validSetup();
    const unlocked = await unlockOfflineWorkoutAuthorization(deps);
    expect(unlocked.ok).toBe(true);
    if (!unlocked.ok) return;

    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: deps.secureStore,
      ownerStore: owner.store,
      now: () => NOW + 10,
    });
    expect(result).toEqual({ ok: true });
    expect(owner.values.has(WORKOUT_DRAFT_OWNER_KEY)).toBe(false);
    expect(
      isValidOfflineWorkoutAuthorizationCapability(unlocked.capability, {
        now: NOW + 10,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);

    // Draft is untouched (storage adapter never called clear/delete on draft).
    expect(draft.calls).toEqual([USER]);
  });

  it("durable revocation prevents same-user re-login/re-provisioned owner from unlocking old protected record", async () => {
    const setup = validSetup();
    const unlocked = await unlockOfflineWorkoutAuthorization(setup.deps);
    expect(unlocked.ok).toBe(true);

    // Force protected-record physical deletion to fail after durable marker write.
    // This proves revocation survives restart even when the protected record remains.
    const originalDelete = setup.deps.secureStore.deleteItemAsync.bind(
      setup.deps.secureStore,
    );
    setup.deps.secureStore.deleteItemAsync = async (
      key: string,
      options?: unknown,
    ) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY)
        throw new Error("delete failed");
      return originalDelete(key, options as never);
    };

    // Simulate explicit logout cleanup.
    const revoked = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
    });
    expect(revoked).toEqual({ ok: true });
    expect(setup.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(true); // physical record survived

    // Simulate same-user login restoring owner (session/bootstrap behavior), but no new provisioning.
    setup.owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(USER));
    _resetOfflineWorkoutAuthorizationAdapterForTests(); // restart/process boundary: in-memory only

    // Old protected record still exists physically; unlock must fail closed durably.
    const attempt = await unlockOfflineWorkoutAuthorization(setup.deps);
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) {
      expect([
        "revocation-state-revoked",
        "authorization-epoch-mismatch",
        "authorization-generation-mismatch",
        "legacy-authorization-record",
      ]).toContain(attempt.reason);
    }
  });

  it("fresh provisioning after durable revocation creates a new epoch/generation and allows unlock", async () => {
    const setup = validSetup();
    await unlockOfflineWorkoutAuthorization(setup.deps);
    await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
    });
    setup.owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(USER));

    // Simulate fresh provisioning after revocation: active marker + matching v2 record.
    const marker = {
      schemaVersion: 1 as const,
      userId: USER,
      epoch: 2,
      authorizationGeneration: GEN2,
      state: "active" as const,
      updatedAt: NOW + 20,
    };
    setup.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      serializeOfflineWorkoutAuthorizationEpochRecord(marker),
    );
    const newRec = createOfflineWorkoutAuthorizationRecord({
      userId: USER,
      workoutId: WORKOUT_ID,
      now: NOW + 20,
      ttlMs: TTL,
      authorizationEpoch: 2,
      authorizationGeneration: GEN2,
    });
    expect(newRec.ok).toBe(true);
    if (!newRec.ok) return;
    setup.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(newRec.record),
    );
    _resetOfflineWorkoutAuthorizationAdapterForTests();

    const unlocked = await unlockOfflineWorkoutAuthorization({
      ...setup.deps,
      now: () => NOW + 20,
    });
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) {
      expect(unlocked.record.authorizationEpoch).toBe(2);
      expect(unlocked.record.authorizationGeneration).toBe(GEN2);
    }
  });

  it("different-user logout does not revoke or delete another user's owner/protected record/draft scope", async () => {
    const setup = validSetup();
    // owner belongs to OTHER_USER; protected record belongs to USER.
    setup.owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));

    const result = await revokeOfflineWorkoutAuthorizationForUser(OTHER_USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
    });
    expect(result).toEqual({ ok: true }); // durable revocation marker for OTHER_USER recorded
    // USER's protected record remains (not deleted blindly) and USER's owner was not present; OTHER_USER owner cleared.
    expect(setup.owner.values.has(WORKOUT_DRAFT_OWNER_KEY)).toBe(false);
    expect(setup.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(true);
    const parsed = parseOfflineWorkoutAuthorizationEpochRecord(
      setup.state.values.get(offlineWorkoutAuthEpochStorageKey(OTHER_USER)),
      OTHER_USER,
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.record.state).toBe("revoked");
  });

  it("protected-record deletion failure after verified revocation is non-fatal and does not recreate authority", async () => {
    const setup = validSetup();
    // make record unreadable for user-match inspection? simulate delete failure by making delete throw for protected key
    setup.state.failDelete = new Error("delete failed");
    // But failDelete throws for any key; owner clear uses ownerStore not secureStore. epoch write uses setItemAsync.
    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
    });
    // Durable revocation was written before delete attempt; deletion failure is best-effort.
    expect(result).toEqual({ ok: true });
    const markerRaw = setup.state.values.get(
      offlineWorkoutAuthEpochStorageKey(USER),
    );
    const marker = parseOfflineWorkoutAuthorizationEpochRecord(markerRaw, USER);
    expect(marker.ok).toBe(true);
    if (marker.ok) expect(marker.record.state).toBe("revoked");
  });

  it("missing marker is not reusable as implicit active state; revocation creates a fresh marker", async () => {
    const secure = makeSecureStore();
    const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: secure.store,
      ownerStore: owner.store,
      now: () => NOW,
    });
    expect(result).toEqual({ ok: true });
    const marker = parseOfflineWorkoutAuthorizationEpochRecord(
      secure.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(marker.ok).toBe(true);
    if (marker.ok) {
      expect(marker.record.state).toBe("revoked");
      expect(marker.record.epoch).toBe(1);
      expect(marker.record.authorizationGeneration).not.toBe(GEN); // random
    }
  });
});
