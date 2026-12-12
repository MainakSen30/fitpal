/// <reference types="bun-types" />
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  createOfflineWorkoutAuthorizationRecord,
  offlineWorkoutAuthEpochStorageKey,
  parseOfflineWorkoutAuthorizationEpochRecord,
  type OfflineWorkoutAuthorizationRecord,
} from "./offline-workout-authorization";
import { WORKOUT_DRAFT_OWNER_KEY } from "./workout-draft-owner";
import type {
  OfflineWorkoutAuthSecureStoreLike,
  OfflineWorkoutProvisioningFailure,
} from "./offline-workout-authorization-storage";
import type {
  WorkoutDraftDocument,
  WorkoutDraftReadResult,
} from "./workout-draft-storage";

const NOW = 1_700_000_000_000;
const TTL = OFFLINE_WORKOUT_AUTH_TTL_MS;
const USER = "user-1";
const OTHER_USER = "user-2";
const WORKOUT_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
const EXERCISE_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21";
const SET_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31";

type Deferred = { promise: Promise<void>; resolve: () => void };

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function record(
  overrides: Partial<OfflineWorkoutAuthorizationRecord> = {},
): OfflineWorkoutAuthorizationRecord {
  const created = createOfflineWorkoutAuthorizationRecord({
    userId: USER,
    workoutId: WORKOUT_ID,
    now: NOW,
    ttlMs: TTL,
    authorizationEpoch: 1,
    authorizationGeneration: "11111111-1111-4111-8111-111111111111",
  });
  if (!created.ok) throw new Error("fixture");
  return { ...created.record, ...overrides };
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
      workout: {
        id: workoutId,
        routineId: null,
        name: "Test Workout",
        status,
        startedAt: "2024-12-06T10:00:00Z",
        completedAt: null,
      },
      exercises: [
        {
          id: EXERCISE_ID,
          workoutId,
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
  getGateKey?: string;
  getGateKeys?: string[];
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
      const gateKeys =
        state.getGateKeys ?? (state.getGateKey ? [state.getGateKey] : null);
      const shouldGate = !gateKeys || gateKeys.includes(key);
      if (shouldGate) state.getEntered?.resolve();
      if (shouldGate && state.getGate) await state.getGate.promise;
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
      state.ops.push("set");
      state.values.set(key, value);
    },
    async deleteItemAsync(key, options) {
      state.deleteCalls.push({ key, options });
      state.deleteEntered?.resolve();
      if (state.deleteGate) await state.deleteGate.promise;
      if (state.failDelete !== undefined) throw state.failDelete;
      state.ops.push("delete");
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

type SessionStatus = "loading" | "authenticated" | "unauthenticated" | "error";
type SessionSnapshotLike = {
  status: SessionStatus;
  user: { id: string; emailVerified?: boolean } | null;
};

let snapshot: SessionSnapshotLike;
let retryImpl: () => Promise<boolean>;
let secure: ReturnType<typeof makeSecureStore>;
let draft: ReturnType<typeof makeDraftStorage>;
let biometrics: () => boolean;
let biometricCalls = 0;

const REAL_NOW = Date.now;

let uuidSequence = 0;
function nextUuid(): string {
  uuidSequence += 1;
  return `00000000-0000-4000-8000-${String(uuidSequence).padStart(12, "0")}`;
}
let randomUuid: () => string = nextUuid;

// The production entry loads this wiring internally; replacing it is the only
// test seam. No dependency-injected provisioning API exists.
mock.module("./offline-workout-authorization-production-deps", () => ({
  createProvisioningDependencies: () => ({
    session: { getSnapshot: () => snapshot, retry: () => retryImpl() },
    secureStore: secure.store,
    ownerStore: secure.store,
    draftStorage: draft,
    canUseBiometrics: () => {
      biometricCalls += 1;
      return biometrics();
    },
    randomUUID: () => randomUuid(),
    now: () => Date.now(),
  }),
}));

const adapter = await import("./offline-workout-authorization-storage");
const {
  clearOfflineWorkoutAuthorizationRecord,
  enableOfflineWorkoutAuthorization,
  isValidOfflineWorkoutAuthorizationCapability,
  revokeOfflineWorkoutAuthorizationForUser,
  unlockOfflineWorkoutAuthorization,
  _resetOfflineWorkoutAuthorizationAdapterForTests,
} = adapter;

function resetHarness(): void {
  _resetOfflineWorkoutAuthorizationAdapterForTests();
  snapshot = { status: "authenticated", user: { id: USER, emailVerified: true } };
  retryImpl = async () => true;
  secure = makeSecureStore({ [WORKOUT_DRAFT_OWNER_KEY]: ownerRaw(USER) });
  draft = makeDraftStorage({ kind: "ok", document: draftDoc() });
  biometrics = () => true;
  biometricCalls = 0;
  uuidSequence = 0;
  randomUuid = nextUuid;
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
  if (!raw) throw new Error("missing stored record");
  return JSON.parse(raw) as OfflineWorkoutAuthorizationRecord;
}

describe("enableOfflineWorkoutAuthorization boundary", () => {
  it("is the only zero-argument provisioning entry and exposes no DI workflow or raw writer", () => {
    expect(enableOfflineWorkoutAuthorization.length).toBe(0);
    expect("provisionOfflineWorkoutAuthorizationRecord" in adapter).toBe(false);
    expect("runProvisioningWorkflow" in adapter).toBe(false);
    expect("writeProtectedAuthorizationRecord" in adapter).toBe(false);
    expect("writeOfflineWorkoutAuthorizationRecord" in adapter).toBe(false);
    expect("ProvisionOfflineWorkoutAuthorizationDeps" in adapter).toBe(false);
    expect("OfflineWorkoutAuthSessionLike" in adapter).toBe(false);
  });

  it("binds the real session/store/draft/biometrics/clock and writes one protected record without a capability", async () => {
    const result = await enableOfflineWorkoutAuthorization();
    expect(result).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: false,
    });
    expect("capability" in result).toBe(false);
    expect(biometricCalls).toBe(1);
    expect(draft.calls).toEqual([USER]);
    expect(secure.state.getCalls.map((call) => call.key)).toContain(
      WORKOUT_DRAFT_OWNER_KEY,
    );
    const protectedCall = secure.state.setCalls.find(
      (c) => c.key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
    );
    expect(protectedCall).toBeTruthy();
    expect(protectedCall).toMatchObject({
      key: OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      options: {
        requireAuthentication: true,
        authenticationPrompt: adapter.OFFLINE_WORKOUT_AUTH_PROMPT,
      },
    });
    if (!protectedCall) throw new Error("missing protected write");
    const protectedRecord = JSON.parse(protectedCall.value);
    expect(protectedRecord).toMatchObject({
      schemaVersion: 3,
      verificationAttestation: "verified-email-session",
      userId: USER,
      workoutId: WORKOUT_ID,
      issuedAt: NOW,
      expiresAt: NOW + TTL,
      authorizationEpoch: 1,
    });
    expect(typeof protectedRecord.authorizationGeneration).toBe("string");
    const epochRaw = secure.state.values.get(
      offlineWorkoutAuthEpochStorageKey(USER),
    );
    const epoch = parseOfflineWorkoutAuthorizationEpochRecord(epochRaw, USER);
    expect(epoch.ok).toBe(true);
    if (epoch.ok) {
      expect(epoch.record.state).toBe("active");
      expect(epoch.record.epoch).toBe(1);
      expect(epoch.record.authorizationGeneration).toBe(
        protectedRecord.authorizationGeneration,
      );
    }
  });

  it("denies loading, unauthenticated, error and token-only (unverified user) sessions", async () => {
    const cases: Array<{ status: SessionStatus; userId: string | null }> = [
      { status: "loading", userId: null },
      { status: "unauthenticated", userId: null },
      { status: "error", userId: null },
      { status: "authenticated", userId: null },
    ];
    for (const testCase of cases) {
      resetHarness();
      snapshot = {
        status: testCase.status,
        user: testCase.userId ? { id: testCase.userId } : null,
      };
      expect(await enableOfflineWorkoutAuthorization()).toEqual({
        ok: false,
        reason: "not-server-authenticated",
      });
      expect(secure.state.setCalls).toHaveLength(0);
    }
  });

  it("denies sessions without an explicitly verified email", async () => {
    for (const emailVerified of [false, undefined, null, "true"]) {
      resetHarness();
      snapshot = {
        status: "authenticated",
        user: { id: USER, emailVerified: emailVerified as never },
      };
      expect(await enableOfflineWorkoutAuthorization()).toEqual({
        ok: false,
        reason: "email-verification-required",
      });
      expect(secure.state.setCalls).toHaveLength(0);
    }
  });

  it("denies an invalid user identifier even when verification is true", async () => {
    snapshot = { status: "authenticated", user: { id: "  ", emailVerified: true } };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "not-server-authenticated",
    });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("denies when verification becomes unavailable during the owner read", async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    snapshot = { status: "authenticated", user: { id: USER, emailVerified: false } };
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: "superseded" });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("denies when fresh session validation is unavailable", async () => {
    retryImpl = async () => {
      snapshot = { status: "error", user: null };
      return true;
    };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "not-server-authenticated",
    });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("denies when revalidation downgrades verification", async () => {
    retryImpl = async () => {
      snapshot = { status: "authenticated", user: { id: USER, emailVerified: false } };
      return true;
    };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "email-verification-required",
    });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("denies when revalidation switches account", async () => {
    retryImpl = async () => {
      snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
      return true;
    };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "identity-mismatch",
    });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("uses the freshly revalidated verified identity", async () => {
    snapshot = { status: "authenticated", user: { id: USER, emailVerified: false } };
    retryImpl = async () => {
      snapshot = { status: "authenticated", user: { id: USER, emailVerified: true } };
      return true;
    };
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);
  });

  it("denies owner mismatch, missing owner and owner storage failure", async () => {
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "identity-mismatch",
    });
    expect(secure.state.setCalls).toHaveLength(0);

    resetHarness();
    secure.state.values.delete(WORKOUT_DRAFT_OWNER_KEY);
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "owner-missing",
    });

    resetHarness();
    secure.state.failGet = new Error("owner read failed");
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "owner-storage-error",
    });
  });

  it("denies draft identity mismatch, missing, corrupt, storage error and invalid drafts", async () => {
    const cases: Array<{
      draftStorage: ReturnType<typeof makeDraftStorage>;
      reason: OfflineWorkoutProvisioningFailure;
    }> = [
      {
        draftStorage: makeDraftStorage({
          kind: "invalid",
          reason: "user-mismatch",
        }),
        reason: "identity-mismatch",
      },
      {
        draftStorage: makeDraftStorage({ kind: "missing" }),
        reason: "draft-missing",
      },
      {
        draftStorage: makeDraftStorage({
          kind: "invalid",
          reason: "corrupted",
        }),
        reason: "draft-corrupt",
      },
      {
        draftStorage: makeDraftStorage(new Error("draft read failed")),
        reason: "draft-storage-error",
      },
      {
        draftStorage: makeDraftStorage({
          kind: "invalid",
          reason: "invalid-shape",
        }),
        reason: "invalid-draft",
      },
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

  it("denies ambiguous workouts and completed-finalized drafts", async () => {
    const ambiguous = draftDoc();
    ambiguous.pendingOperations = [
      {
        type: "update-set",
        workoutId: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12",
        setId: SET_ID,
        payload: { completed: true },
      },
    ];
    draft = makeDraftStorage({ kind: "ok", document: ambiguous });
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "ambiguous-draft-workout",
    });

    resetHarness();
    draft = makeDraftStorage({
      kind: "ok",
      document: draftDoc({ status: "completed", pendingOps: [] }),
    });
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "completed-finalized",
    });
  });

  it("provisions a read-only record for completed drafts with unresolved operations", async () => {
    draft = makeDraftStorage({
      kind: "ok",
      document: draftDoc({
        status: "completed",
        pendingOps: [
          { type: "complete-workout", workoutId: WORKOUT_ID, state: "pending" },
        ],
      }),
    });
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: true,
    });
    const protectedCalls = secure.state.setCalls.filter(
      (c) => c.key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
    );
    expect(protectedCalls).toHaveLength(1);
  });

  it("denies unavailable biometrics and availability-check failure without writing", async () => {
    biometrics = () => false;
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "biometrics-unavailable",
    });
    expect(secure.state.setCalls).toHaveLength(0);

    resetHarness();
    biometrics = () => {
      throw new Error("availability probe failed");
    };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "biometric-check-failed",
    });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("replaces an existing record deterministically with a new epoch-bound protected write", async () => {
    const previous = record({
      issuedAt: NOW - 10_000,
      expiresAt: NOW - 10_000 + TTL,
    });
    secure.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(previous),
    );
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);
    const protectedCalls = secure.state.setCalls.filter(
      (c) => c.key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
    );
    expect(protectedCalls).toHaveLength(1);
    expect(storedRecord().issuedAt).toBe(NOW);
    expect(storedRecord().expiresAt).toBe(NOW + TTL);
    expect(storedRecord().schemaVersion).toBe(3);
    expect(storedRecord().verificationAttestation).toBe("verified-email-session");
  });

  it("replaces a legacy v2 record through the normal verified provisioning workflow", async () => {
    secure.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        userId: USER,
        workoutId: WORKOUT_ID,
        issuedAt: NOW - 10_000,
        expiresAt: NOW - 10_000 + TTL,
        authorizationEpoch: 1,
        authorizationGeneration: GEN,
      }),
    );
    secure.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      JSON.stringify({
        schemaVersion: 1,
        userId: USER,
        epoch: 1,
        authorizationGeneration: GEN,
        state: "active",
        updatedAt: NOW - 1,
      }),
    );

    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);
    const stored = storedRecord();
    expect(stored).toMatchObject({
      schemaVersion: 3,
      verificationAttestation: "verified-email-session",
      authorizationEpoch: 2,
    });
    expect(stored.authorizationGeneration).not.toBe(GEN);

    const epoch = parseOfflineWorkoutAuthorizationEpochRecord(
      secure.state.values.get(offlineWorkoutAuthEpochStorageKey(USER)),
      USER,
    );
    expect(epoch.ok).toBe(true);
    if (epoch.ok) {
      expect(epoch.record).toMatchObject({
        state: "active",
        epoch: 2,
        authorizationGeneration: stored.authorizationGeneration,
      });
    }

    expect(await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: draft,
      now: () => NOW,
    })).toMatchObject({ ok: true, workoutId: WORKOUT_ID });
  });

  it("reports typed write failures, never success, and does not poison the queue", async () => {
    const cases: Array<{
      error: Error;
      reason: OfflineWorkoutProvisioningFailure;
    }> = [
      { error: new Error("something weird"), reason: "write-failed" },
      {
        error: new Error("User canceled the authentication"),
        reason: "write-auth-cancelled",
      },
      {
        error: new Error("Biometry is not available"),
        reason: "write-biometric-unavailable",
      },
    ];
    for (const testCase of cases) {
      resetHarness();
      // Fail protected record write specifically (epoch marker write is allowed but will be rolled back).
      const originalSet = secure.store.setItemAsync.bind(secure.store);
      secure.store.setItemAsync = async (key, value, options) => {
        if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) throw testCase.error;
        return originalSet(key, value, options);
      };
      expect(await enableOfflineWorkoutAuthorization()).toEqual({
        ok: false,
        reason: testCase.reason,
      });
      expect(storedRecordSafe()).toBeNull();
      // epoch marker should not remain active after failed protected write
      const epochRaw = secure.state.values.get(
        offlineWorkoutAuthEpochStorageKey(USER),
      );
      if (epochRaw) {
        const epoch = parseOfflineWorkoutAuthorizationEpochRecord(
          epochRaw,
          USER,
        );
        expect(epoch.ok).toBe(true);
        if (epoch.ok) expect(epoch.record.state).toBe("revoked");
      }
    }

    resetHarness();
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    let failedOnce = false;
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY && !failedOnce) {
        failedOnce = true;
        throw new Error("first write fails");
      }
      return originalSet(key, value, options);
    };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "write-failed",
    });
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);
    expect(storedRecord()).toBeTruthy();
  });
  it("uses the injected secure random source for the provisioning generation", async () => {
    const known = "33333333-3333-4333-8333-333333333333";
    randomUuid = () => known;
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: false,
    });
    expect(storedRecord().authorizationGeneration).toBe(known);
  });

  it("fails closed without writing when the provisioning random source throws", async () => {
    randomUuid = () => {
      throw new Error("rng unavailable");
    };
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "write-failed",
    });
    expect(storedRecordSafe()).toBeNull();
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("fails closed without writing when the provisioning random source is not a valid UUID", async () => {
    randomUuid = () => "not-a-uuid";
    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "write-failed",
    });
    expect(storedRecordSafe()).toBeNull();
    expect(secure.state.setCalls).toHaveLength(0);
  });
});

function storedRecordSafe(): OfflineWorkoutAuthorizationRecord | null {
  const raw = secure.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as OfflineWorkoutAuthorizationRecord) : null;
}

describe("provisioning identity races", () => {
  it("denies when the session changes during the owner read", async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: "superseded" });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("denies when the session changes during the draft read", async () => {
    const entered = deferred();
    const gate = deferred();
    draft = makeDraftStorage(
      { kind: "ok", document: draftDoc() },
      { entered, gate },
    );

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: "superseded" });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("denies success when the session changes during the protected write", async () => {
    // With durable epoch marker, provisioning now performs marker write then protected write.
    // Gate the protected record write (not marker write) by allowing first protected write through gate.
    const entered = deferred();
    const gate = deferred();
    let protectedWrites = 0;
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) {
        protectedWrites += 1;
        if (protectedWrites === 1) {
          entered.resolve();
          await gate.promise;
        }
      }
      return originalSet(key, value, options);
    };

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: "superseded" });
    expect(protectedWrites).toBe(1);
  });

  it("denies when authorization is invalidated while provisioning is in flight", async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;

    const pending = enableOfflineWorkoutAuthorization();
    await entered.promise;
    adapter.invalidateOfflineWorkoutAuthorization();
    gate.resolve();

    expect(await pending).toEqual({ ok: false, reason: "superseded" });
    expect(secure.state.setCalls).toHaveLength(0);
  });
});

describe("protected mutation serialization", () => {
  it("lets a newer attempt become the final record when the older attempt is already writing", async () => {
    const entered = deferred();
    const gate = deferred();
    let protectedWrites = 0;
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) {
        protectedWrites += 1;
        if (protectedWrites === 1) {
          entered.resolve();
          await gate.promise;
        }
      }
      return originalSet(key, value, options);
    };

    Date.now = () => NOW;
    const older = enableOfflineWorkoutAuthorization();
    await entered.promise;

    Date.now = () => NOW + 1000;
    const newer = enableOfflineWorkoutAuthorization();
    const outcome = await Promise.race([
      newer.then(() => "settled" as const),
      Promise.resolve("pending" as const),
    ]);
    expect(outcome).toBe("pending");
    expect(protectedWrites).toBe(1);

    gate.resolve();
    expect(await older).toEqual({ ok: false, reason: "superseded" });
    expect(await newer).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: false,
    });
    const protectedCalls = secure.state.setCalls.filter(
      (c) => c.key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
    );
    expect(protectedCalls.length).toBeGreaterThanOrEqual(1);
    expect(storedRecord().issuedAt).toBe(NOW + 1000);
  });

  it("skips the older write when a newer attempt supersedes it before it enters the queue", async () => {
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
    expect(await older).toEqual({ ok: false, reason: "superseded" });
    const protectedCalls = secure.state.setCalls.filter(
      (c) => c.key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
    );
    expect(protectedCalls).toHaveLength(1);
    expect(storedRecord().issuedAt).toBe(NOW + 1000);
  });

  it("does not let a failed newer attempt revive an older stale attempt", async () => {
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
      reason: "biometrics-unavailable",
    });

    gate.resolve();
    expect(await older).toEqual({ ok: false, reason: "superseded" });
    expect(secure.state.setCalls).toHaveLength(0);
  });

  it("invalidates immediately and deletes only after an in-flight write settles", async () => {
    const rec = record();
    secure.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(rec),
    );
    secure.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      JSON.stringify({
        schemaVersion: 1,
        userId: USER,
        epoch: rec.authorizationEpoch,
        authorizationGeneration: rec.authorizationGeneration,
        state: "active",
        updatedAt: NOW,
      }),
    );
    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: draft,
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
    if (!unlocked.ok) return;

    // Gate the protected record write (not epoch marker write).
    const setEntered = deferred();
    const setGate = deferred();
    let protectedWrites = 0;
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) {
        protectedWrites += 1;
        if (protectedWrites === 1) {
          setEntered.resolve();
          await setGate.promise;
        }
      }
      return originalSet(key, value, options);
    };
    const older = enableOfflineWorkoutAuthorization();
    await setEntered.promise;

    const deleteEntered = deferred();
    const deleteGate = deferred();
    secure.state.deleteEntered = deleteEntered;
    secure.state.deleteGate = deleteGate;
    const cleared = clearOfflineWorkoutAuthorizationRecord({
      secureStore: secure.store,
      userId: USER,
    });

    expect(
      isValidOfflineWorkoutAuthorizationCapability(unlocked.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
    expect(secure.state.deleteCalls).toHaveLength(0);

    setGate.resolve();
    // New protocol may perform rollback delete inside provisioning mutation before clear's own delete.
    await deleteEntered.promise;
    deleteGate.resolve();
    expect(await older).toEqual({ ok: false, reason: "superseded" });
    const clearedResult = await cleared;
    expect(clearedResult.ok).toBe(true);
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      false,
    );
  });

  it("reports typed clear failure, keeps in-memory invalidation and never claims success", async () => {
    const rec = record();
    secure.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(rec),
    );
    secure.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      JSON.stringify({
        schemaVersion: 1,
        userId: USER,
        epoch: rec.authorizationEpoch,
        authorizationGeneration: rec.authorizationGeneration,
        state: "active",
        updatedAt: NOW,
      }),
    );
    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: draft,
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
    if (!unlocked.ok) return;

    secure.state.failDelete = new Error("delete failed");
    const cleared = await clearOfflineWorkoutAuthorizationRecord({
      secureStore: secure.store,
      userId: USER,
    });

    expect(cleared).toEqual({
      ok: false,
      reason: "secure-store-failure",
      cause: expect.any(Error),
    });
    expect(
      isValidOfflineWorkoutAuthorizationCapability(unlocked.capability, {
        now: NOW,
        userId: USER,
        workoutId: WORKOUT_ID,
      }),
    ).toBe(false);
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      true,
    );
  });

  it("orders a new provision after a clear and after the in-flight write", async () => {
    // Gate only protected-record writes (not epoch marker writes).
    const setEntered = deferred();
    const setGate = deferred();
    let protectedWrites = 0;
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) {
        protectedWrites += 1;
        if (protectedWrites === 1) {
          setEntered.resolve();
          await setGate.promise;
        }
      }
      return originalSet(key, value, options);
    };

    Date.now = () => NOW;
    const older = enableOfflineWorkoutAuthorization();
    await setEntered.promise;

    const deleteEntered = deferred();
    const deleteGate = deferred();
    secure.state.deleteEntered = deleteEntered;
    secure.state.deleteGate = deleteGate;
    const cleared = clearOfflineWorkoutAuthorizationRecord({
      secureStore: secure.store,
      userId: USER,
    });

    Date.now = () => NOW + 2000;
    const newer = enableOfflineWorkoutAuthorization();

    setGate.resolve();
    // Provisioning rollback may delete the protected record before clear runs.
    await deleteEntered.promise;
    deleteGate.resolve();
    expect(await older).toEqual({ ok: false, reason: "superseded" });
    expect((await cleared).ok).toBe(true);
    expect(await newer).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: false,
    });
    const protectedCalls = secure.state.setCalls.filter(
      (c) => c.key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
    );
    expect(protectedCalls.length).toBeGreaterThanOrEqual(1);
    expect(storedRecord().issuedAt).toBe(NOW + 2000);
  });

  it("stale provisioning does not restore access after revocation (revocation wins)", async () => {
    // Start provisioning, pause before protected write by gating epoch marker read.
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;
    secure.state.getGateKey = offlineWorkoutAuthEpochStorageKey(USER);

    const prov = enableOfflineWorkoutAuthorization();
    await entered.promise;

    // Revoke same user while provisioning in-flight.
    const revoke = revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: secure.store,
      ownerStore: secure.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });

    // release gate so provisioning continues; it must observe revocation and fail
    gate.resolve();
    secure.state.getEntered = undefined;
    secure.state.getGate = undefined;
    secure.state.getGateKey = undefined;

    const [provResult, revokeResult] = await Promise.all([prov, revoke]);
    expect(revokeResult).toEqual({ ok: true });
    expect(provResult.ok).toBe(false);

    // marker must be revoked, not active
    const markerRaw = secure.state.values.get(
      offlineWorkoutAuthEpochStorageKey(USER),
    );
    expect(typeof markerRaw).toBe("string");
    const marker = parseOfflineWorkoutAuthorizationEpochRecord(markerRaw, USER);
    expect(marker.ok).toBe(true);
    if (marker.ok) expect(marker.record.state).toBe("revoked");
  });

  it("ambiguous protected write does not report success and leaves fail-closed marker", async () => {
    secure.state.failSet = new Error("unknown write failure");
    const res = await enableOfflineWorkoutAuthorization();
    expect(res).toEqual({ ok: false, reason: "write-failed" });
    // no active marker created (or rolled back)
    const markerRaw = secure.state.values.get(
      offlineWorkoutAuthEpochStorageKey(USER),
    );
    if (typeof markerRaw === "string") {
      const marker = parseOfflineWorkoutAuthorizationEpochRecord(
        markerRaw,
        USER,
      );
      if (marker.ok) expect(marker.record.state).not.toBe("active");
    }
  });

  it("protected write read-back mismatch fails closed (no success)", async () => {
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    secure.store.setItemAsync = async (
      key: string,
      value: string,
      options?: {
        requireAuthentication?: boolean;
        authenticationPrompt?: string;
      },
    ) => {
      await originalSet(key, value, options);
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) {
        // corrupt read-back
        secure.state.values.set(key, '{"schemaVersion":999}');
      }
    };
    const res = await enableOfflineWorkoutAuthorization();
    expect(res.ok).toBe(false);
  });

  it("final activation failure after protected write does not report success", async () => {
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    let markerWrites = 0;
    secure.store.setItemAsync = async (
      key: string,
      value: string,
      options?: {
        requireAuthentication?: boolean;
        authenticationPrompt?: string;
      },
    ) => {
      if (key === offlineWorkoutAuthEpochStorageKey(USER)) {
        markerWrites += 1;
        // 1 = pending write, 2 = active activation write -> fail it
        if (markerWrites === 2) throw new Error("disk full");
      }
      return originalSet(key, value, options);
    };
    const res = await enableOfflineWorkoutAuthorization();
    expect(res.ok).toBe(false);
    const markerRaw = secure.state.values.get(
      offlineWorkoutAuthEpochStorageKey(USER),
    );
    expect(typeof markerRaw).toBe("string");
    const marker = parseOfflineWorkoutAuthorizationEpochRecord(
      markerRaw as string,
      USER,
    );
    expect(marker.ok).toBe(true);
    if (marker.ok) expect(marker.record.state).toBe("revoked");
  });

  it("rollback failure after protected write failure does not report success", async () => {
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    let markerWrites = 0;
    secure.store.setItemAsync = async (
      key: string,
      value: string,
      options?: {
        requireAuthentication?: boolean;
        authenticationPrompt?: string;
      },
    ) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY)
        throw new Error("protected write failed");
      if (key === offlineWorkoutAuthEpochStorageKey(USER)) {
        markerWrites += 1;
        // 1 pending ok, 2 rollback fails
        if (markerWrites === 2) throw new Error("rollback failed");
      }
      return originalSet(key, value, options);
    };
    const res = await enableOfflineWorkoutAuthorization();
    expect(res.ok).toBe(false);
  });

  it("max-safe-integer epoch fails closed (no reuse)", async () => {
    secure.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      JSON.stringify({
        schemaVersion: 1,
        userId: USER,
        epoch: Number.MAX_SAFE_INTEGER,
        authorizationGeneration: "550e8400-e29b-41d4-a716-446655440000",
        state: "revoked",
        updatedAt: NOW,
      }),
    );
    const res = await enableOfflineWorkoutAuthorization();
    expect(res.ok).toBe(false);
  });
  it("keeps a stale attempt from writing after a new attempt succeeds", async () => {
    const entered = deferred();
    const gate = deferred();
    secure.state.getEntered = entered;
    secure.state.getGate = gate;
    secure.state.getGateKey = WORKOUT_DRAFT_OWNER_KEY;

    const stale = enableOfflineWorkoutAuthorization();
    await entered.promise;

    // Clear must be user-scoped and not block on stale in-flight attempt state.
    // Release stale gate first? no: that would let stale continue. Instead clear gate config, run clear/newer, then release stale.
    secure.state.getEntered = undefined;
    secure.state.getGate = undefined;
    secure.state.getGateKey = undefined;

    const cleared = await clearOfflineWorkoutAuthorizationRecord({
      secureStore: secure.store,
      userId: USER,
    });
    expect(cleared.ok).toBe(true);

    Date.now = () => NOW + 3000;
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);

    gate.resolve();
    expect(await stale).toEqual({ ok: false, reason: "superseded" });
    expect(storedRecord().issuedAt).toBe(NOW + 3000);
  });
});

const GEN = "11111111-1111-4111-8111-111111111111";
const GEN2 = "22222222-2222-4222-8222-222222222222";

function activeMarker(
  userId: string,
  authorizationGeneration = GEN,
  epoch = 1,
) {
  return {
    schemaVersion: 1,
    userId,
    epoch,
    authorizationGeneration,
    state: "active" as const,
    updatedAt: NOW,
  };
}

function marker(userId: string) {
  return parseOfflineWorkoutAuthorizationEpochRecord(
    secure.state.values.get(offlineWorkoutAuthEpochStorageKey(userId)),
    userId,
  );
}

describe("ambiguous activation recovery (2B.4.7.4 F1)", () => {
  it("revokes and tombstones the attempt when activation persisted but verification failed", async () => {
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    const originalGet = secure.store.getItemAsync.bind(secure.store);
    let epochWrites = 0;
    let failNextEpochRead = false;
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === offlineWorkoutAuthEpochStorageKey(USER)) {
        epochWrites += 1;
        await originalSet(key, value, options);
        // 1 = pending, 2 = active. Simulate a lost read-back after the active
        // marker was durably persisted.
        if (epochWrites === 2) failNextEpochRead = true;
        return;
      }
      return originalSet(key, value, options);
    };
    secure.store.getItemAsync = async (key, options) => {
      if (
        key === offlineWorkoutAuthEpochStorageKey(USER) &&
        failNextEpochRead
      ) {
        failNextEpochRead = false;
        throw new Error("transient read failure");
      }
      return originalGet(key, options);
    };

    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "write-failed",
    });
    const stored = marker(USER);
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(stored.record.state).toBe("revoked");
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      false,
    );
  });

  it("reports cleanup-failed (not write-failed) when activation may be live and both cleanup boundaries fail", async () => {
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    const originalDelete = secure.store.deleteItemAsync.bind(secure.store);
    let epochWrites = 0;
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === offlineWorkoutAuthEpochStorageKey(USER)) {
        epochWrites += 1;
        if (epochWrites === 2) {
          // Persist active, then fail the write response.
          await originalSet(key, value, options);
          throw new Error("activation response lost");
        }
        if (epochWrites >= 3) throw new Error("rollback write failed");
      }
      return originalSet(key, value, options);
    };
    secure.store.deleteItemAsync = async (key, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY)
        throw new Error("delete failed");
      return originalDelete(key, options);
    };

    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "cleanup-failed",
    });
    const stored = marker(USER);
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(stored.record.state).toBe("active");
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      true,
    );

    // The indeterminate result is truthful: the durable auth really is usable.
    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: draft,
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
  });

  it("never deletes a newer generation's protected record during failed provisioning cleanup", async () => {
    const newer = record({
      authorizationEpoch: 2,
      authorizationGeneration: GEN2,
      issuedAt: NOW + 1,
      expiresAt: NOW + 1 + TTL,
    });
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) {
        // A newer generation wins the fixed slot before read-back.
        secure.state.values.set(key, JSON.stringify(newer));
        return;
      }
      return originalSet(key, value, options);
    };

    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "write-failed",
    });
    const kept = JSON.parse(
      secure.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY) as string,
    ) as OfflineWorkoutAuthorizationRecord;
    expect(kept.authorizationGeneration).toBe(GEN2);
  });
});

describe("per-user provisioning supersession (2B.4.7.4 F2)", () => {
  it("another user's revocation does not supersede B's activated provisioning or B's unlock", async () => {
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    const entered = deferred();
    const gate = deferred();
    draft = makeDraftStorage(
      { kind: "ok", document: draftDoc({ userId: OTHER_USER }) },
      { entered, gate },
    );

    const provisioning = enableOfflineWorkoutAuthorization();
    await entered.promise;

    expect(
      await revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: secure.store,
        ownerStore: secure.store,
        now: () => NOW + 10,
        randomUUID: () => randomUuid(),
      }),
    ).toEqual({ ok: true });

    gate.resolve();
    expect(await provisioning).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: false,
    });

    const bMarker = marker(OTHER_USER);
    expect(bMarker.ok).toBe(true);
    if (bMarker.ok) expect(bMarker.record.state).toBe("active");

    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: makeDraftStorage({
        kind: "ok",
        document: draftDoc({ userId: OTHER_USER }),
      }),
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) {
      expect(
        isValidOfflineWorkoutAuthorizationCapability(unlocked.capability, {
          now: NOW,
          userId: OTHER_USER,
          workoutId: WORKOUT_ID,
        }),
      ).toBe(true);
    }
  });

  it("post-activation supersession revokes and tombstones before reporting superseded", async () => {
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    let epochWrites = 0;
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === offlineWorkoutAuthEpochStorageKey(USER)) {
        epochWrites += 1;
        await originalSet(key, value, options);
        if (epochWrites === 2) {
          // Global invalidation lands after activation persists but before the
          // final consistency check observes it.
          queueMicrotask(() => adapter.invalidateOfflineWorkoutAuthorization());
        }
        return;
      }
      return originalSet(key, value, options);
    };

    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "superseded",
    });
    const stored = marker(USER);
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(stored.record.state).toBe("revoked");
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      false,
    );
  });

  it("reports cleanup-failed when a superseded activation cannot be revoked or tombstoned", async () => {
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    const originalDelete = secure.store.deleteItemAsync.bind(secure.store);
    let epochWrites = 0;
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === offlineWorkoutAuthEpochStorageKey(USER)) {
        epochWrites += 1;
        if (epochWrites >= 3) throw new Error("rollback write failed");
        await originalSet(key, value, options);
        if (epochWrites === 2) {
          queueMicrotask(() => adapter.invalidateOfflineWorkoutAuthorization());
        }
        return;
      }
      return originalSet(key, value, options);
    };
    secure.store.deleteItemAsync = async (key, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY)
        throw new Error("delete failed");
      return originalDelete(key, options);
    };

    expect(await enableOfflineWorkoutAuthorization()).toEqual({
      ok: false,
      reason: "cleanup-failed",
    });
    const stored = marker(USER);
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(stored.record.state).toBe("active");
    expect(secure.state.values.has(OFFLINE_WORKOUT_AUTH_STORAGE_KEY)).toBe(
      true,
    );
  });
});

describe("cross-user adapter-level races (2B.4.7.4 F6)", () => {
  it("A logout paused in the protected section never deletes B's real provisioned record or blocks B unlock", async () => {
    const aRecord = record();
    secure.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(aRecord),
    );
    secure.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      JSON.stringify(activeMarker(USER)),
    );
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(USER));

    const entered = deferred();
    const gate = deferred();
    let paused = false;
    const originalGet = secure.store.getItemAsync.bind(secure.store);
    secure.store.getItemAsync = async (key, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY && !paused) {
        const raw = secure.state.values.get(
          offlineWorkoutAuthEpochStorageKey(USER),
        );
        if (typeof raw === "string" && raw.includes('"state":"revoked"')) {
          paused = true;
          entered.resolve();
          await gate.promise;
        }
      }
      return originalGet(key, options);
    };

    const revokeA = revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: secure.store,
      ownerStore: secure.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    await entered.promise;

    // B signs in and provisions for real while A's protected section is paused.
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    draft = makeDraftStorage({
      kind: "ok",
      document: draftDoc({ userId: OTHER_USER }),
    });
    const provisionB = enableOfflineWorkoutAuthorization();

    gate.resolve();
    expect(await revokeA).toEqual({ ok: true });
    expect(await provisionB).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: false,
    });

    const bMarker = marker(OTHER_USER);
    expect(bMarker.ok).toBe(true);
    if (bMarker.ok) expect(bMarker.record.state).toBe("active");
    expect(storedRecord().userId).toBe(OTHER_USER);

    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: makeDraftStorage({
        kind: "ok",
        document: draftDoc({ userId: OTHER_USER }),
      }),
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
  });

  it("A logout after B is already provisioned leaves B's durable auth and a fresh B unlock intact", async () => {
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    draft = makeDraftStorage({
      kind: "ok",
      document: draftDoc({ userId: OTHER_USER }),
    });
    expect((await enableOfflineWorkoutAuthorization()).ok).toBe(true);

    expect(
      await revokeOfflineWorkoutAuthorizationForUser(USER, {
        secureStore: secure.store,
        ownerStore: secure.store,
        now: () => NOW + 10,
        randomUUID: () => randomUuid(),
      }),
    ).toEqual({ ok: true });

    const bMarker = marker(OTHER_USER);
    expect(bMarker.ok).toBe(true);
    if (bMarker.ok) expect(bMarker.record.state).toBe("active");
    expect(storedRecord().userId).toBe(OTHER_USER);

    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: makeDraftStorage({
        kind: "ok",
        document: draftDoc({ userId: OTHER_USER }),
      }),
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) {
      expect(
        isValidOfflineWorkoutAuthorizationCapability(unlocked.capability, {
          now: NOW,
          userId: OTHER_USER,
          workoutId: WORKOUT_ID,
        }),
      ).toBe(true);
    }
  });

  it("A logout completing while B holds the protected section leaves B's activation intact", async () => {
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    draft = makeDraftStorage({
      kind: "ok",
      document: draftDoc({ userId: OTHER_USER }),
    });

    const originalSet = secure.store.setItemAsync.bind(secure.store);
    const bEntered = deferred();
    const bGate = deferred();
    let paused = false;
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY && !paused) {
        paused = true;
        bEntered.resolve();
        await bGate.promise;
      }
      return originalSet(key, value, options);
    };

    const provisionB = enableOfflineWorkoutAuthorization();
    await bEntered.promise;

    // A logs out (different user) while B is paused inside the protected
    // section. A's owner is B's, but verified revocation makes that non-fatal.
    const revokeA = revokeOfflineWorkoutAuthorizationForUser(USER, {
      secureStore: secure.store,
      ownerStore: secure.store,
      now: () => NOW + 10,
      randomUUID: () => randomUuid(),
    });
    await Promise.resolve();

    bGate.resolve();
    expect(await revokeA).toEqual({ ok: true });
    expect(await provisionB).toEqual({
      ok: true,
      workoutId: WORKOUT_ID,
      readOnly: false,
    });

    const aMarker = marker(USER);
    expect(aMarker.ok).toBe(true);
    if (aMarker.ok) expect(aMarker.record.state).toBe("revoked");
    const bMarker = marker(OTHER_USER);
    expect(bMarker.ok).toBe(true);
    if (bMarker.ok) expect(bMarker.record.state).toBe("active");
    expect(storedRecord().userId).toBe(OTHER_USER);
    expect(secure.state.values.get(WORKOUT_DRAFT_OWNER_KEY)).toBe(
      ownerRaw(OTHER_USER),
    );

    const unlocked = await unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: makeDraftStorage({
        kind: "ok",
        document: draftDoc({ userId: OTHER_USER }),
      }),
      now: () => NOW,
    });
    expect(unlocked.ok).toBe(true);
  });
});

describe("unlock final-gate FIFO observation (2B.4.7.4 F7)", () => {
  it("fails closed when a protected mutation is queued but not executing at unlock's final gate", async () => {
    // Existing USER auth for the unlock attempt.
    secure.state.values.set(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(record()),
    );
    secure.state.values.set(
      offlineWorkoutAuthEpochStorageKey(USER),
      JSON.stringify(activeMarker(USER)),
    );
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(USER));

    const draftEntered = deferred();
    const draftGate = deferred();
    const unlockDraft = makeDraftStorage(
      { kind: "ok", document: draftDoc({ userId: USER }) },
      { entered: draftEntered, gate: draftGate },
    );
    const unlockPromise = unlockOfflineWorkoutAuthorization({
      secureStore: secure.store,
      ownerStore: secure.store,
      draftStorage: unlockDraft,
      now: () => NOW,
    });
    await draftEntered.promise;

    // B holds the protected section while writing its record.
    snapshot = { status: "authenticated", user: { id: OTHER_USER, emailVerified: true } };
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(OTHER_USER));
    draft = makeDraftStorage({
      kind: "ok",
      document: draftDoc({ userId: OTHER_USER }),
    });
    const bSetEntered = deferred();
    const bSetGate = deferred();
    const originalSet = secure.store.setItemAsync.bind(secure.store);
    let protectedSets = 0;
    secure.store.setItemAsync = async (key, value, options) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) {
        protectedSets += 1;
        if (protectedSets === 1) {
          bSetEntered.resolve();
          await bSetGate.promise;
        }
      }
      return originalSet(key, value, options);
    };
    const provisionB = enableOfflineWorkoutAuthorization();
    await bSetEntered.promise;

    // C queues behind B's in-flight protected mutation (not yet executing).
    const thirdUser = "user-3";
    snapshot = { status: "authenticated", user: { id: thirdUser, emailVerified: true } };
    secure.state.values.set(WORKOUT_DRAFT_OWNER_KEY, ownerRaw(thirdUser));
    draft = makeDraftStorage({
      kind: "ok",
      document: draftDoc({ userId: thirdUser }),
    });
    const cEpochRead = deferred();
    const originalGet = secure.store.getItemAsync.bind(secure.store);
    secure.store.getItemAsync = async (key, options) => {
      if (key === offlineWorkoutAuthEpochStorageKey(thirdUser))
        cEpochRead.resolve();
      return originalGet(key, options);
    };
    const provisionC = enableOfflineWorkoutAuthorization();
    await cEpochRead.promise;
    await Promise.resolve();
    await Promise.resolve();

    // Unlock reaches its final gate while B holds the queue and C is queued.
    draftGate.resolve();
    await Promise.resolve();
    await Promise.resolve();

    bSetGate.resolve();
    const [unlocked, bResult] = await Promise.all([unlockPromise, provisionB]);
    const cResult = await provisionC;

    expect(unlocked.ok).toBe(false);
    if (!unlocked.ok) expect(unlocked.reason).toBe("superseded");
    expect("capability" in unlocked).toBe(false);
    // B is stale because the session switched to C; C's queued mutation runs
    // before unlock's final serialized read and wins.
    expect(bResult.ok).toBe(false);
    expect(cResult.ok).toBe(true);
    const finalRecord = JSON.parse(
      secure.state.values.get(OFFLINE_WORKOUT_AUTH_STORAGE_KEY) as string,
    ) as OfflineWorkoutAuthorizationRecord;
    expect(finalRecord.userId).toBe(thirdUser);
  });
});
