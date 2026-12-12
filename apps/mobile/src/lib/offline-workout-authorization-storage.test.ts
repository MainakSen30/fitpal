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
  clearOfflineWorkoutAuthorizationRecordForUser,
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
  recordLocalWorkoutDraftOwner,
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

let uuidSequence = 0;
function nextUuid(): string {
  uuidSequence += 1;
  return `00000000-0000-4000-8000-${String(uuidSequence).padStart(12, "0")}`;
}
let randomUuid: () => string = nextUuid;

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
  uuidSequence = 0;
  randomUuid = nextUuid;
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

  it("rejects legacy v2 records without mutating record, marker, owner, draft or operations", async () => {
    const rec = record();
    const epoch = epochRecord();
    const secure = makeSecureStore({
      [OFFLINE_WORKOUT_AUTH_STORAGE_KEY]: JSON.stringify({
        schemaVersion: 2,
        userId: rec.userId,
        workoutId: rec.workoutId,
        issuedAt: rec.issuedAt,
        expiresAt: rec.expiresAt,
        authorizationEpoch: rec.authorizationEpoch,
        authorizationGeneration: rec.authorizationGeneration,
      }),
      [offlineWorkoutAuthEpochStorageKey(USER)]:
        serializeOfflineWorkoutAuthorizationEpochRecord(epoch),
    });
    const owner = makeOwnerStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
    const draftDocument = draftDoc({
      status: "completed",
      pendingOps: [
        {
          type: "complete-workout",
          workoutId: WORKOUT_ID,
          state: "pending",
        },
      ],
    });
    const draft = makeDraftStorage({ kind: "ok", document: draftDocument });
    const recordBefore = secure.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
    const epochBefore = secure.state.values.get(offlineWorkoutAuthEpochStorageKey(USER));
    const ownerBefore = owner.values.get(WORKOUT_DRAFT_OWNER_KEY);
    const operationsBefore = structuredClone(draftDocument.pendingOperations);

    const result = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: owner.store,
      draftStorage: draft,
      now: () => NOW,
    });

    expect(result).toEqual({ ok: false, reason: "legacy-authorization-record" });
    expect(secure.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(recordBefore);
    expect(secure.state.values.get(offlineWorkoutAuthEpochStorageKey(USER))).toBe(epochBefore);
    expect(owner.values.get(WORKOUT_DRAFT_OWNER_KEY)).toBe(ownerBefore);
    expect(draftDocument.pendingOperations).toEqual(operationsBefore);
    expect(secure.state.setCalls).toHaveLength(0);
    expect(secure.state.deleteCalls).toHaveLength(0);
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
  it("does not delete another user's protected record when it lands during A's cleanup (critical cross-user race)", async () => {
    const a = validSetup();
    const unlockedA = await unlockOfflineWorkoutAuthorization(a.deps);
    expect(unlockedA.ok).toBe(true);

    // Pause A's protected-key inspection after its marker is revoked, so B's
    // record is already in place when A's conditional delete runs.
    const entered = deferred();
    const gate = deferred();
    let paused = false;
    const originalGet = a.deps.secureStore.getItemAsync.bind(
      a.deps.secureStore,
    );
    a.deps.secureStore.getItemAsync = async (key, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY && !paused) {
        const markerRaw = a.state.values.get(
          offlineWorkoutAuthEpochStorageKey(USER),
        );
        if (
          typeof markerRaw === "string" &&
          markerRaw.includes('"state":"revoked"')
        ) {
          paused = true;
          entered.resolve();
          await gate.promise;
        }
      }
      return originalGet(key, options);
    };

    const revokePromise = revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: a.deps.secureStore,
      ownerStore: a.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    await entered.promise;

    // B's record/marker/owner land while A's critical section is paused.
    a.state.values.set(
      offlineWorkoutAuthEpochStorageKey(OTHER_USER),
      serializeOfflineWorkoutAuthorizationEpochRecord(
        epochRecord({
          userId: OTHER_USER,
          authorizationGeneration: GEN2,
          epoch: 1,
          state: "active",
          updatedAt: NOW + 5,
        }),
      ),
    );
    a.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(
        record({
          userId: OTHER_USER,
          workoutId: OTHER_WORKOUT_ID,
          authorizationEpoch: 1,
          authorizationGeneration: GEN2,
          issuedAt: NOW + 5,
          expiresAt: NOW + 5 + TTL,
        }),
      ),
    );
    a.owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));

    gate.resolve();
    expect(await revokePromise).toEqual({ ok: true });

    const aMarker = parseOfflineWorkoutAuthorizationEpochRecord(
      a.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(aMarker.ok).toBe(true);
    if (aMarker.ok) expect(aMarker.record.state).toBe("revoked");

    const raw = a.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(
      raw as string,
    ) as OfflineWorkoutAuthorizationRecord;
    expect(parsed.userId).toBe(OTHER_USER);
    expect(parsed.authorizationGeneration).toBe(GEN2);
  });

  it("does not delete another user's already-present protected record during logout (opposite ordering)", async () => {
    const setup = validSetup();
    // B's record already occupies the fixed key before A logs out.
    setup.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(
        record({
          userId: OTHER_USER,
          workoutId: OTHER_WORKOUT_ID,
          authorizationEpoch: 1,
          authorizationGeneration: GEN2,
        }),
      ),
    );

    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(result).toEqual({ ok: true });

    const aMarker = parseOfflineWorkoutAuthorizationEpochRecord(
      setup.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(aMarker.ok).toBe(true);
    if (aMarker.ok) expect(aMarker.record.state).toBe("revoked");

    const raw = setup.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(
      (JSON.parse(raw as string) as OfflineWorkoutAuthorizationRecord).userId,
    ).toBe(OTHER_USER);
  });

  it("treats a different user's owner as non-fatal after verified durable revocation", async () => {
    const setup = validSetup();
    setup.owner.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    // B's protected record also occupies the fixed slot.
    setup.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(
        record({
          userId: OTHER_USER,
          workoutId: OTHER_WORKOUT_ID,
          authorizationEpoch: 1,
          authorizationGeneration: GEN2,
        }),
      ),
    );

    expect(
      await revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: setup.deps.secureStore,
        ownerStore: setup.owner.store,
        now: () => NOW + 10,
        randomUUID: () => randomUuid(),
      }),
    ).toEqual({ ok: true });

    const aMarker = parseOfflineWorkoutAuthorizationEpochRecord(
      setup.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(aMarker.ok).toBe(true);
    if (aMarker.ok) expect(aMarker.record.state).toBe("revoked");

    // Durable revocation is verified, so sign-out is not blocked; the other
    // user's owner and protected record are untouched.
    expect(setup.owner.values.get(WORKOUT_DRAFT_OWNER_KEY)).toBe(
      ownerRaw(OTHER_USER),
    );
    const raw = setup.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(
      (JSON.parse(raw as string) as OfflineWorkoutAuthorizationRecord).userId,
    ).toBe(OTHER_USER);
  });

  it("does not delete a legacy protected record during logout", async () => {
    const setup = validSetup();
    // Legacy v1 record: valid JSON but missing epoch/generation fields, so the
    // strict parser cannot prove ownership. It must be preserved, not deleted.
    const legacy = JSON.stringify({
      schemaVersion: 1,
      userId: USER,
      workoutId: WORKOUT_ID,
      issuedAt: NOW,
      expiresAt: NOW + TTL,
    });
    setup.state.values.set(OFFLINE_WORKOUT_AUTH_STORAGE_KEY, legacy);

    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(result).toEqual({ ok: true });
    expect(setup.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      legacy,
    );
  });

  it("fails an in-flight unlock when the protected record is mutated during the prompted read", async () => {
    const setup = validSetup();
    const entered = deferred();
    const gate = deferred();
    const originalGet = setup.deps.secureStore.getItemAsync.bind(
      setup.deps.secureStore,
    );
    let paused = false;
    setup.deps.secureStore.getItemAsync = async (key, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY && !paused) {
        paused = true;
        entered.resolve();
        await gate.promise;
      }
      return originalGet(key, options);
    };

    const unlockPromise = unlockOfflineWorkoutAuthorization(setup.deps);
    await entered.promise;

    // A protected-key mutation (compare-and-delete for this user) lands while
    // the authenticated read is in flight.
    const cleared = await clearOfflineWorkoutAuthorizationRecordForUser({
      secureStore: setup.deps.secureStore,
      userId: USER,
    });
    expect(cleared.ok).toBe(true);
    gate.resolve();

    const unlocked = await unlockPromise;
    expect(unlocked.ok).toBe(false);
  });

  it("clear helper does not delete another user's protected record", async () => {
    const setup = validSetup();
    setup.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(
        record({
          userId: OTHER_USER,
          authorizationEpoch: 1,
          authorizationGeneration: GEN2,
        }),
      ),
    );
    const res = await clearOfflineWorkoutAuthorizationRecordForUser({
      secureStore: setup.deps.secureStore,
      userId: USER,
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.status).toBe("skipped-other-user");
    expect(setup.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(true);
  });

  it("revocation fails closed on max-epoch marker (no epoch reuse)", async () => {
    const setup = validSetup();
    // create marker at max safe integer
    setup.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      JSON.stringify({
        schemaVersion: 1,
        userId: USER,
        epoch: Number.MAX_SAFE_INTEGER,
        authorizationGeneration: GEN,
        state: "active",
        updatedAt: NOW,
      }),
    );
    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(result.ok).toBe(false);
  });
  it("revocation skips malformed protected record (no blind delete) after durable marker", async () => {
    const setup = validSetup();
    setup.state.values.set(OFFLINE_WORKOUT_AUTH_STORAGE_KEY, "{not-json");
    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(result).toEqual({ ok: true });
    const marker = parseOfflineWorkoutAuthorizationEpochRecord(
      setup.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(marker.ok && marker.record.state).toBe("revoked");
    // malformed record left untouched (best-effort only, never blind delete)
    expect(setup.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      "{not-json",
    );
  });

  it("revocation skips missing protected record but still durably revokes marker", async () => {
    const setup = validSetup();
    setup.state.values.delete(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(result).toEqual({ ok: true });
    const marker = parseOfflineWorkoutAuthorizationEpochRecord(
      setup.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(marker.ok && marker.record.state).toBe("revoked");
  });

  it("revocation fails closed on malformed/unreadable owner record (no owner delete)", async () => {
    const setup = validSetup();
    setup.owner.values.set(WORKOUT_DRAFT_OWNER_KEY, "{broken");
    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("owner-storage-error");
    expect(setup.owner.values.get(WORKOUT_DRAFT_OWNER_KEY)).toBe("{broken");
  });

  it("owner write racing compare-and-clear does not delete the newer owner record", async () => {
    const setup = validSetup();
    const entered = deferred();
    const gate = deferred();
    let paused = false;
    const origGet = setup.owner.store.getItemAsync.bind(setup.owner.store);
    setup.owner.store.getItemAsync = async (key) => {
      if (key === WORKOUT_DRAFT_OWNER_KEY && !paused) {
        paused = true;
        entered.resolve();
        await gate.promise;
      }
      return origGet(key);
    };

    const revokePromise = revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    await entered.promise;

    // A newer owner write for B is issued while A's compare-and-clear is
    // paused inside the owner-key critical section; serialization makes it
    // wait, so the stale clear cannot delete it.
    const writePromise = recordLocalWorkoutDraftOwner(
      OTHER_USER,
      setup.owner.store,
    );

    gate.resolve();
    expect(await revokePromise).toEqual({ ok: true });
    expect(await writePromise).toBe(true);

    const finalOwner = await origGet(WORKOUT_DRAFT_OWNER_KEY);
    expect(finalOwner).toContain(OTHER_USER);
  });

  it("unlock fails closed when revocation happens during async draft read (stale unlock)", async () => {
    const setup = validSetup();
    // Pause draft read.
    const entered = (() => {
      let resolve!: () => void;
      return {
        promise: new Promise<void>((r) => {
          resolve = r;
        }),
        resolve,
      };
    })();
    const gate = (() => {
      let resolve!: () => void;
      return {
        promise: new Promise<void>((r) => {
          resolve = r;
        }),
        resolve,
      };
    })();
    setup.deps.draftStorage.read = async (userId: string) => {
      entered.resolve();
      await gate.promise;
      return { kind: "ok" as const, document: draftDoc() };
    };

    const unlockPromise = unlockOfflineWorkoutAuthorization(setup.deps);
    await entered.promise;
    const revoked = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(revoked).toEqual({ ok: true });
    gate.resolve();
    const unlocked = await unlockPromise;
    expect(unlocked.ok).toBe(false);
  });

  it("revocation during unlock after protected read but before issuance denies (no stale capability)", async () => {
    const setup = validSetup();
    // Pause owner read (after protected record read).
    const entered = (() => {
      let resolve!: () => void;
      return {
        promise: new Promise<void>((r) => {
          resolve = r;
        }),
        resolve,
      };
    })();
    const gate = (() => {
      let resolve!: () => void;
      return {
        promise: new Promise<void>((r) => {
          resolve = r;
        }),
        resolve,
      };
    })();
    const origGet = setup.owner.store.getItemAsync.bind(setup.owner.store);
    let ownerGets = 0;
    setup.owner.store.getItemAsync = async (key: string) => {
      ownerGets += 1;
      if (ownerGets === 1) {
        entered.resolve();
        await gate.promise;
      }
      return origGet(key);
    };
    const unlockPromise = unlockOfflineWorkoutAuthorization(setup.deps);
    await entered.promise;
    const revoked = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    expect(revoked).toEqual({ ok: true });
    gate.resolve();
    const unlocked = await unlockPromise;
    expect(unlocked.ok).toBe(false);
  });

  it("clear helper skips unreadable protected record (no blind delete)", async () => {
    const setup = validSetup();
    setup.deps.secureStore.getItemAsync = async (key: string) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) throw new Error("no-auth");
      return setup.state.values.get(key) ?? null;
    };
    const res = await clearOfflineWorkoutAuthorizationRecordForUser({
      secureStore: setup.deps.secureStore,
      userId: USER,
    });
    expect(res.ok).toBe(false);
  });
  it("overlapping logout retries are serialized/tokenized (no stale barrier release)", async () => {
    const setup = validSetup();
    // Two revocations for same user race; both should resolve without leaving barrier stuck.
    const [a, b] = await Promise.all([
      revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: setup.deps.secureStore,
        ownerStore: setup.owner.store,
        now: () => NOW + 10,
        randomUUID: () => randomUuid(),
      }),
      revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: setup.deps.secureStore,
        ownerStore: setup.owner.store,
        now: () => NOW + 11,
        randomUUID: () => randomUuid(),
      }),
    ]);
    expect(a.ok || b.ok).toBe(true);
    // A subsequent revocation still works (barrier not stuck).
    const c = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: setup.deps.secureStore,
      ownerStore: setup.owner.store,
      now: () => NOW + 12,
      randomUUID: () => randomUuid(),
    });
    expect(c).toEqual({ ok: true });
  });

  it("revokes active marker, invalidates capability, clears only matching owner, and keeps draft intact", async () => {
    const { deps, owner, draft } = validSetup();
    const unlocked = await unlockOfflineWorkoutAuthorization(deps);
    expect(unlocked.ok).toBe(true);
    if (!unlocked.ok) return;

    const result = await revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: deps.secureStore,
      ownerStore: owner.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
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
      randomUUID: () => randomUuid(),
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
      randomUUID: () => randomUuid(),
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
      randomUUID: () => randomUuid(),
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
      randomUUID: () => randomUuid(),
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
      randomUUID: () => randomUuid(),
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

  it("uses the injected secure random source for the durable revocation generation", async () => {
    const setup = validSetup();
    randomUuid = () => GEN2;

    expect(
      await revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: setup.deps.secureStore,
        ownerStore: setup.owner.store,
        randomUUID: () => randomUuid(),
        now: () => NOW + 10,
      }),
    ).toEqual({ ok: true });

    const marker = parseOfflineWorkoutAuthorizationEpochRecord(
      setup.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(marker.ok).toBe(true);
    if (marker.ok) {
      expect(marker.record.state).toBe("revoked");
      expect(marker.record.authorizationGeneration).toBe(GEN2);
    }
  });

  it("fails closed without writing when the random source throws", async () => {
    const setup = validSetup();
    const key = offlineWorkoutAuthEpochStorageKey(USER);
    const before = setup.state.values.get(key);
    const setCallsBefore = setup.state.setCalls.length;
    randomUuid = () => {
      throw new Error("rng unavailable");
    };

    expect(
      await revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: setup.deps.secureStore,
        ownerStore: setup.owner.store,
        randomUUID: () => randomUuid(),
        now: () => NOW + 10,
      }),
    ).toEqual({ ok: false, reason: "revocation-write-failed" });
    expect(setup.state.values.get(key)).toBe(before);
    expect(setup.state.setCalls.length).toBe(setCallsBefore);
  });

  it("fails closed without writing when the random source is not a valid UUID", async () => {
    const setup = validSetup();
    const key = offlineWorkoutAuthEpochStorageKey(USER);
    const before = setup.state.values.get(key);
    randomUuid = () => "not-a-uuid";

    expect(
      await revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: setup.deps.secureStore,
        ownerStore: setup.owner.store,
        randomUUID: () => randomUuid(),
        now: () => NOW + 10,
      }),
    ).toEqual({ ok: false, reason: "revocation-write-failed" });
    expect(setup.state.values.get(key)).toBe(before);
  });
});

describe("unlock-vs-unlock supersession and error classification (2B.4.7.4 F8)", () => {
  it("older unlock returns superseded after newer unlock and leaves the newer capability valid", async () => {
    const setup = validSetup();
    const entered = deferred();
    const gate = deferred();
    setup.deps.draftStorage.read = async () => {
      entered.resolve();
      await gate.promise;
      return { kind: "ok" as const, document: draftDoc() };
    };

    const older = unlockOfflineWorkoutAuthorization(setup.deps);
    await entered.promise;

    const newer = await unlockOfflineWorkoutAuthorization({
      ...setup.deps,
      draftStorage: makeDraftStorage({
        kind: "ok",
        document: draftDoc(),
      }),
    });
    expect(newer.ok).toBe(true);
    if (!newer.ok) return;
    expect(
      isValidOfflineWorkoutAuthorizationCapability(newer.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(true);

    gate.resolve();
    expect(await older).toEqual({ ok: false, reason: "superseded" });

    // The stale attempt did not bump the generation or invalidate the newer
    // capability; an explicit lock/revocation still does.
    expect(
      isValidOfflineWorkoutAuthorizationCapability(newer.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(true);
    invalidateOfflineWorkoutAuthorization();
    expect(
      isValidOfflineWorkoutAuthorizationCapability(newer.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
  });

  it("classifies biometric-unavailable and unknown SecureStore failures distinctly", async () => {
    const biometric = validSetup();
    biometric.state.failGet = new Error("Biometry is not available");
    expect(
      await unlockOfflineWorkoutAuthorization(biometric.deps),
    ).toMatchObject({ ok: false, reason: "biometric-unavailable" });

    _resetOfflineWorkoutAuthorizationAdapterForTests();
    const unknown = validSetup();
    unknown.state.failGet = new Error("totally unexpected platform failure");
    expect(await unlockOfflineWorkoutAuthorization(unknown.deps)).toMatchObject(
      { ok: false, reason: "secure-store-failure" },
    );
  });

  it("a clear queued at unlock's final gate invalidates immediately and prevents issuance", async () => {
    const setup = validSetup();
    const prior = await unlockOfflineWorkoutAuthorization(setup.deps);
    expect(prior.ok).toBe(true);

    const entered = deferred();
    const gate = deferred();
    setup.deps.draftStorage.read = async () => {
      entered.resolve();
      await gate.promise;
      return { kind: "ok" as const, document: draftDoc() };
    };
    const unlocking = unlockOfflineWorkoutAuthorization(setup.deps);
    await entered.promise;

    const cleared = clearOfflineWorkoutAuthorizationRecordForUser({
      secureStore: setup.deps.secureStore,
      userId: USER,
    });

    if (prior.ok) {
      expect(
        isValidOfflineWorkoutAuthorizationCapability(prior.capability, {
          now: NOW,
          userId: USER,
          workoutId: WORKOUT_ID,
        }),
      ).toBe(false);
    }

    gate.resolve();
    const result = await unlocking;
    expect(result.ok).toBe(false);
    expect(await cleared).toEqual({ ok: true, status: "deleted" });
    expect(setup.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      false,
    );
  });
});
