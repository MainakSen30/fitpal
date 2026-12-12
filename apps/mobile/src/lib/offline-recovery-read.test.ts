/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import { createOfflineRecoverySession } from "./offline-recovery-session";
import { createOfflineDraftReadController } from "./offline-recovery-read";
import type { OfflineWorkoutAuthResult } from "./offline-workout-authorization-storage";
import type { OfflineWorkoutAuthorizationCapability } from "./offline-workout-authorization";
import { WORKOUT_DRAFT_SCHEMA_VERSION, type WorkoutDraftDocument } from "./workout-draft-storage";

const NOW = 1_700_000_000_000;
const USER = "user-1";
const WORKOUT_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>((res) => { resolve = res; }), resolve };
}

const capability: OfflineWorkoutAuthorizationCapability = {
  userId: USER, workoutId: WORKOUT_ID, issuedAt: NOW, expiresAt: NOW + 1000, generation: 1, readOnly: false,
};
const record = { schemaVersion: 3, userId: USER, workoutId: WORKOUT_ID, issuedAt: NOW, expiresAt: NOW + 1000, authorizationEpoch: 1, authorizationGeneration: '11111111-1111-4111-8111-111111111111', verificationAttestation: 'verified-email-session' } as const;

function authSuccess(readOnly = false): OfflineWorkoutAuthResult {
  return { ok: true, capability: { ...capability, readOnly }, record, workoutId: WORKOUT_ID, readOnly };
}

function draftDoc(name = "Leg Day"): WorkoutDraftDocument {
  return {
    schemaVersion: WORKOUT_DRAFT_SCHEMA_VERSION,
    userId: USER,
    revision: 1,
    savedAt: NOW,
    workoutSnapshot: {
      workout: { id: WORKOUT_ID, routineId: null, name, status: "in_progress", startedAt: "2024-12-06T10:00:00Z", completedAt: null },
      exercises: [{
        id: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21",
        workoutId: WORKOUT_ID, exerciseId: null, exerciseNameSnapshot: "Squat", position: 0,
        sets: [{ id: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31", workoutExerciseId: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21", setNumber: 1, reps: 5, weightKg: "100", completed: false }],
      }],
    },
    pendingOperations: [],
  };
}

function makeSession(unlockResult: OfflineWorkoutAuthResult | Promise<OfflineWorkoutAuthResult> = authSuccess()) {
  return createOfflineRecoverySession({
    unlock: () => Promise.resolve(unlockResult),
    now: () => NOW,
    validate: () => true,
    invalidate: () => ({ status: "invalidated", generation: 1 }),
  });
}

const flush = () => new Promise((r) => setTimeout(r, 5));

describe("offline restricted container wiring", () => {
  it("reads the authorized draft through the live capability only when unlocked", async () => {
    const session = makeSession();
    let seenCap: unknown = "unset";
    const reader = createOfflineDraftReadController({
      session,
      coordinator: {
        readRestrictedDraft: async () => {
          const s = session.getState();
          seenCap = s.status === "unlocked" ? s.capability : null;
          return { kind: "ok", document: draftDoc() };
        },
      },
    });

    reader.start();
    expect(reader.getState()).toEqual({ status: "idle" }); // locked

    await session.unlock();
    reader.start();
    await flush();

    const state = reader.getState();
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.document.userId).toBe(USER);
    expect(state.document.workoutSnapshot?.workout.name).toBe("Leg Day");
    expect(state.document.workoutSnapshot?.exercises[0].sets[0].reps).toBe(5);
    expect(seenCap).toEqual({ ...capability, readOnly: false });
  });

  it("does not read when locked or denied", async () => {
    const session = makeSession({ ok: false, reason: "auth-cancelled-or-rejected" });
    let reads = 0;
    const reader = createOfflineDraftReadController({
      session,
      coordinator: { readRestrictedDraft: async () => { reads += 1; return { kind: "ok", document: draftDoc() }; } },
    });
    reader.start();
    await flush();
    expect(reader.getState()).toEqual({ status: "idle" });

    await session.unlock();
    reader.start();
    await flush();
    expect(session.getState().status).toBe("denied");
    expect(reads).toBe(0);
  });

  it("clears content and drops a pending read when the session locks", async () => {
    const session = makeSession();
    const gate = deferred<{ kind: "ok"; document: WorkoutDraftDocument }>();
    let reads = 0;
    const reader = createOfflineDraftReadController({
      session,
      coordinator: { readRestrictedDraft: async () => { reads += 1; return gate.promise; } },
    });
    await session.unlock();
    reader.start();
    await flush();
    expect(reader.getState().status).toBe("loading");

    session.lock();
    reader.cancel();
    expect(reader.getState()).toEqual({ status: "idle" });

    gate.resolve({ kind: "ok", document: draftDoc() });
    await flush();
    expect(reader.getState()).toEqual({ status: "idle" });
    expect(reads).toBe(1);
  });

  it("drops a stale read when a newer unlock/read replaces it", async () => {
    const unlocks = [deferred<OfflineWorkoutAuthResult>(), deferred<OfflineWorkoutAuthResult>()];
    let n = 0;
    const session = createOfflineRecoverySession({
      unlock: () => unlocks[n++].promise,
      now: () => NOW,
      validate: () => true,
      invalidate: () => ({ status: "invalidated", generation: 1 }),
    });
    const reads = [deferred<{ kind: "ok"; document: WorkoutDraftDocument }>(), deferred<{ kind: "ok"; document: WorkoutDraftDocument }>()];
    let readN = 0;
    const reader = createOfflineDraftReadController({
      session,
      coordinator: { readRestrictedDraft: async () => reads[Math.min(readN++, reads.length - 1)].promise },
    });

    const u1 = session.unlock(); unlocks[0].resolve(authSuccess()); await u1;
    reader.start(); await flush();

    session.lock(); reader.cancel();
    const u2 = session.unlock(); unlocks[1].resolve(authSuccess()); await u2;
    reader.start(); await flush();

    reads[1].resolve({ kind: "ok", document: draftDoc("New") });
    await flush();
    expect(reader.getState().status).toBe("ready");

    reads[0].resolve({ kind: "ok", document: draftDoc("Old") });
    await flush();
    const state = reader.getState();
    expect(state.status).toBe("ready");
    if (state.status === "ready") expect(state.document.workoutSnapshot?.workout.name).toBe("New");
  });

  it("surfaces safe read errors without publishing draft content", async () => {
    const session = makeSession();
    const reader = createOfflineDraftReadController({
      session,
      coordinator: { readRestrictedDraft: async () => ({ kind: "rejected", reason: "draft-missing" }) },
    });
    await session.unlock();
    reader.start();
    await flush();
    expect(reader.getState()).toEqual({ status: "error", reason: "draft-missing" });
  });

  it("locks and clears when capability becomes invalid during read", async () => {
    const session = makeSession();
    const reader = createOfflineDraftReadController({
      session,
      coordinator: {
        readRestrictedDraft: async () => {
          session.lock(); // invalidated while read is in flight
          return { kind: "rejected", reason: "offline-authorization-invalid" };
        },
      },
    });
    await session.unlock();
    reader.start();
    await flush();
    expect(reader.getState()).toEqual({ status: "idle" });
    expect(session.getState().status).toBe("locked");
  });
});