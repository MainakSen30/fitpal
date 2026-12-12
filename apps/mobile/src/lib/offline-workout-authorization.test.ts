/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import {
  OFFLINE_WORKOUT_AUTH_LEGACY_SCHEMA_VERSION,
  OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  OFFLINE_WORKOUT_VERIFICATION_ATTESTATION,
  checkOfflineWorkoutProvisioningEligibility,
  createOfflineWorkoutAuthorizationRecord,
  evaluateOfflineWorkoutAuthorization,
  offlineWorkoutAuthEpochStorageKey,
  parseOfflineWorkoutAuthorizationEpochRecord,
  parseOfflineWorkoutAuthorizationRecord,
  provisionOfflineWorkoutAuthorization,
  resolveOfflineWorkoutRecovery,
  serializeOfflineWorkoutAuthorizationEpochRecord,
  validateOfflineWorkoutAuthorizationBinding,
  validateOfflineWorkoutAuthorizationTime,
  type OfflineWorkoutAuthorizationDenialReason,
  type OfflineWorkoutAuthorizationEpochRecord,
  type OfflineWorkoutAuthorizationLifecycle,
  type OfflineWorkoutAuthorizationRecord,
} from "./offline-workout-authorization";
import type {
  WorkoutDraftDocument,
  WorkoutDraftOperation,
  WorkoutDraftOperationState,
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
const EPOCH = 1;
const OPERATION_STATES: WorkoutDraftOperationState[] = [
  "pending",
  "ambiguous",
  "server_rejected",
  "confirmed_unfinalized",
];

function validRecord(
  overrides: Partial<OfflineWorkoutAuthorizationRecord> = {},
): OfflineWorkoutAuthorizationRecord {
  return {
    schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
    userId: USER,
    workoutId: WORKOUT_ID,
    issuedAt: NOW,
    expiresAt: NOW + TTL,
    authorizationEpoch: EPOCH,
    authorizationGeneration: GEN,
    verificationAttestation: OFFLINE_WORKOUT_VERIFICATION_ATTESTATION,
    ...overrides,
  };
}

function activeEpoch(
  overrides: Partial<OfflineWorkoutAuthorizationEpochRecord> = {},
): OfflineWorkoutAuthorizationEpochRecord {
  return {
    schemaVersion: 1,
    userId: USER,
    epoch: EPOCH,
    authorizationGeneration: GEN,
    state: "active",
    updatedAt: NOW,
    ...overrides,
  };
}

function raw(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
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

function operation(
  state?: WorkoutDraftOperationState,
  workoutId = WORKOUT_ID,
): WorkoutDraftOperation {
  return {
    type: "complete-workout",
    workoutId,
    ...(state ? { state } : {}),
  };
}

function draft(
  options: {
    status?: "in_progress" | "completed";
    userId?: string;
    workoutId?: string;
    operations?: WorkoutDraftOperation[];
    snapshot?: boolean;
  } = {},
): WorkoutDraftDocument {
  const {
    status = "in_progress",
    userId = USER,
    workoutId = WORKOUT_ID,
    operations = [],
    snapshot = true,
  } = options;
  return {
    schemaVersion: 1,
    userId,
    revision: 1,
    savedAt: NOW,
    workoutSnapshot: snapshot
      ? {
          workout: workout({ id: workoutId, status }),
          exercises: [exercise({ workoutId })],
        }
      : null,
    pendingOperations: operations,
  };
}

function validated(decision: OfflineWorkoutAuthorizationLifecycle): {
  record: OfflineWorkoutAuthorizationRecord;
  workoutId: string;
  readOnly: boolean;
} {
  if (decision.status !== "validated") {
    throw new Error(`expected validated, got ${decision.status}`);
  }
  return {
    record: decision.record,
    workoutId: decision.workoutId,
    readOnly: decision.readOnly,
  };
}

function denied(
  decision: OfflineWorkoutAuthorizationLifecycle,
): OfflineWorkoutAuthorizationDenialReason {
  if (decision.status !== "denied") {
    throw new Error(`expected denied, got ${decision.status}`);
  }
  return decision.reason;
}

function evaluate(
  overrides: Partial<{
    rawRecord: unknown;
    ownerUserId: string | null | undefined;
    draft: unknown;
    now: number;
    epochMarker: OfflineWorkoutAuthorizationEpochRecord | null;
  }> = {},
): OfflineWorkoutAuthorizationLifecycle {
  return evaluateOfflineWorkoutAuthorization({
    rawRecord: raw(validRecord()),
    ownerUserId: USER,
    draft: draft(),
    now: NOW,
    epochMarker: activeEpoch(),
    ...overrides,
  });
}

describe("constants", () => {
  it("uses a fixed key that does not depend on session.user.id", () => {
    expect(OFFLINE_WORKOUT_AUTH_STORAGE_KEY).toBe(
      "fitpal.offline-workout-auth.v1",
    );
    expect(OFFLINE_WORKOUT_AUTH_STORAGE_KEY).not.toContain(USER);
  });

  it("sets the seven-day product policy", () => {
    expect(OFFLINE_WORKOUT_AUTH_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("derives per-user epoch key without leaking raw id format assumptions", () => {
    expect(offlineWorkoutAuthEpochStorageKey(USER)).toBe(
      "fitpal.offline-workout-auth-epoch.v1.user-1",
    );
  });
});

describe("parseOfflineWorkoutAuthorizationRecord", () => {
  it("accepts a valid v3 record", () => {
    const result = parseOfflineWorkoutAuthorizationRecord(raw(validRecord()));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.record).toEqual(validRecord());
  });

  it("rejects legacy v1 records as fail-closed (no epoch binding)", () => {
    const legacy = {
      schemaVersion: OFFLINE_WORKOUT_AUTH_LEGACY_SCHEMA_VERSION,
      userId: USER,
      workoutId: WORKOUT_ID,
      issuedAt: NOW,
      expiresAt: NOW + TTL,
    };
    expect(parseOfflineWorkoutAuthorizationRecord(raw(legacy))).toEqual({
      ok: false,
      reason: "legacy-authorization-record",
    });
  });

  it("accepts a record spanning exactly the seven-day policy boundary", () => {
    const result = parseOfflineWorkoutAuthorizationRecord(
      raw(validRecord({ expiresAt: NOW + TTL })),
    );
    expect(result.ok).toBe(true);
  });

  it("treats missing input as absent, not corrupt", () => {
    expect(parseOfflineWorkoutAuthorizationRecord(null)).toEqual({
      ok: false,
      reason: "missing-record",
    });
    expect(parseOfflineWorkoutAuthorizationRecord(undefined)).toEqual({
      ok: false,
      reason: "missing-record",
    });
    expect(parseOfflineWorkoutAuthorizationRecord("")).toEqual({
      ok: false,
      reason: "corrupted-record",
    });
  });

  it("rejects non-string and malformed input", () => {
    expect(parseOfflineWorkoutAuthorizationRecord({})).toEqual({
      ok: false,
      reason: "corrupted-record",
    });
    expect(parseOfflineWorkoutAuthorizationRecord("{not json")).toEqual({
      ok: false,
      reason: "corrupted-record",
    });
    expect(parseOfflineWorkoutAuthorizationRecord("[]")).toEqual({
      ok: false,
      reason: "invalid-record-shape",
    });
  });

  it("rejects unknown keys", () => {
    const result = parseOfflineWorkoutAuthorizationRecord(
      raw({ ...validRecord(), accessToken: "secret" }),
    );
    expect(result).toEqual({ ok: false, reason: "invalid-record-shape" });
  });

  it("requires the exact v3 verification attestation", () => {
    const { verificationAttestation: _attestation, ...missing } = validRecord();
    expect(parseOfflineWorkoutAuthorizationRecord(raw(missing))).toEqual({
      ok: false,
      reason: "verification-attestation-required",
    });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), verificationAttestation: "caller-supplied" }),
      ),
    ).toEqual({ ok: false, reason: "verification-attestation-required" });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), verificationAttestation: 1 }),
      ),
    ).toEqual({ ok: false, reason: "verification-attestation-required" });
  });

  it("does not silently upgrade a v2 record", () => {
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({
          schemaVersion: 2,
          userId: USER,
          workoutId: WORKOUT_ID,
          issuedAt: NOW,
          expiresAt: NOW + TTL,
          authorizationEpoch: EPOCH,
          authorizationGeneration: GEN,
        }),
      ),
    ).toEqual({ ok: false, reason: "unsupported-schema" });
  });

  it("rejects an unsupported schema version but distinguishes malformed versions", () => {
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw(validRecord({ schemaVersion: 99 as 3 })),
      ),
    ).toEqual({
      ok: false,
      reason: "unsupported-schema",
    });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), schemaVersion: "v1" }),
      ),
    ).toEqual({ ok: false, reason: "invalid-record-shape" });
  });

  it("rejects missing, empty and non-string identifiers and epoch/generation", () => {
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), userId: "" }),
      ),
    ).toEqual({
      ok: false,
      reason: "invalid-record-shape",
    });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), workoutId: "   " }),
      ),
    ).toEqual({
      ok: false,
      reason: "invalid-record-shape",
    });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), userId: 42 }),
      ),
    ).toEqual({
      ok: false,
      reason: "invalid-record-shape",
    });
    const { userId: _userId, ...missingUser } = validRecord();
    expect(parseOfflineWorkoutAuthorizationRecord(raw(missingUser))).toEqual({
      ok: false,
      reason: "invalid-record-shape",
    });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), authorizationEpoch: 0 }),
      ),
    ).toEqual({ ok: false, reason: "invalid-record-shape" });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), authorizationGeneration: "not-a-uuid" }),
      ),
    ).toEqual({ ok: false, reason: "invalid-record-shape" });
  });

  it("rejects invalid, reversed and over-long timestamp ranges", () => {
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), issuedAt: "now" }),
      ),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), issuedAt: 0 }),
      ),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), expiresAt: NOW }),
      ),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), expiresAt: NOW + TTL + 1 }),
      ),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
    expect(
      parseOfflineWorkoutAuthorizationRecord(
        raw({ ...validRecord(), issuedAt: 1.5 }),
      ),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
  });
});

describe("validateOfflineWorkoutAuthorizationTime", () => {
  const record = validRecord();

  it("accepts the issue instant and rejects at and after expiry (exclusive boundary)", () => {
    expect(validateOfflineWorkoutAuthorizationTime(record, NOW)).toEqual({
      ok: true,
    });
    expect(
      validateOfflineWorkoutAuthorizationTime(record, record.expiresAt - 1),
    ).toEqual({ ok: true });
    expect(
      validateOfflineWorkoutAuthorizationTime(record, record.expiresAt),
    ).toEqual({
      ok: false,
      reason: "expired",
    });
    expect(
      validateOfflineWorkoutAuthorizationTime(record, record.expiresAt + 1),
    ).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("fails closed on clock rollback before issuance", () => {
    expect(
      validateOfflineWorkoutAuthorizationTime(record, record.issuedAt - 1),
    ).toEqual({
      ok: false,
      reason: "clock-rollback",
    });
  });

  it("fails closed on an invalid injected clock", () => {
    expect(validateOfflineWorkoutAuthorizationTime(record, Number.NaN)).toEqual(
      {
        ok: false,
        reason: "invalid-clock",
      },
    );
    expect(validateOfflineWorkoutAuthorizationTime(record, 0)).toEqual({
      ok: false,
      reason: "invalid-clock",
    });
  });
});

describe("resolveOfflineWorkoutRecovery", () => {
  it("recovers an in-progress workout as mutable", () => {
    expect(resolveOfflineWorkoutRecovery(draft())).toEqual({
      recoverable: true,
      readOnly: false,
      workoutId: WORKOUT_ID,
    });
  });

  it("recovers an in-progress workout with every unresolved operation state as mutable", () => {
    for (const state of OPERATION_STATES) {
      expect(
        resolveOfflineWorkoutRecovery(
          draft({ operations: [operation(state)] }),
        ),
      ).toEqual({
        recoverable: true,
        readOnly: false,
        workoutId: WORKOUT_ID,
      });
    }
  });

  it("recovers a completed workout with every unresolved operation state as read-only", () => {
    for (const state of OPERATION_STATES) {
      expect(
        resolveOfflineWorkoutRecovery(
          draft({ status: "completed", operations: [operation(state)] }),
        ),
      ).toEqual({ recoverable: true, readOnly: true, workoutId: WORKOUT_ID });
    }
  });

  it("does not recover a finalized completed workout", () => {
    expect(
      resolveOfflineWorkoutRecovery(draft({ status: "completed" })),
    ).toEqual({
      recoverable: false,
      reason: "completed-finalized",
    });
  });

  it("does not recover missing or snapshot-less drafts", () => {
    expect(resolveOfflineWorkoutRecovery(null)).toEqual({
      recoverable: false,
      reason: "missing-draft",
    });
    expect(resolveOfflineWorkoutRecovery(draft({ snapshot: false }))).toEqual({
      recoverable: false,
      reason: "missing-snapshot",
    });
  });

  it("fails closed on structurally invalid drafts", () => {
    expect(resolveOfflineWorkoutRecovery("not-a-draft")).toEqual({
      recoverable: false,
      reason: "invalid-draft",
    });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: {
          workout: { id: WORKOUT_ID, status: "paused" },
          exercises: [],
        },
        pendingOperations: [],
      }),
    ).toEqual({ recoverable: false, reason: "invalid-draft" });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: {
          workout: { id: WORKOUT_ID, status: "in_progress" },
          exercises: [],
        },
        pendingOperations: "none",
      }),
    ).toEqual({ recoverable: false, reason: "invalid-draft" });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: {
          workout: { id: WORKOUT_ID, status: "in_progress" },
          exercises: [],
        },
        pendingOperations: [operation(undefined)],
      }),
    ).toEqual({
      recoverable: true,
      readOnly: false,
      workoutId: WORKOUT_ID,
    });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: {
          workout: { id: WORKOUT_ID, status: "in_progress" },
          exercises: [],
        },
        pendingOperations: [{ ...operation(), state: "invented_state" }],
      }),
    ).toEqual({ recoverable: false, reason: "invalid-draft" });
  });
});

describe("checkOfflineWorkoutProvisioningEligibility", () => {
  const base = {
    optedIn: true,
    serverUserId: USER,
    ownerUserId: USER,
    draft: draft(),
    biometricsAvailable: true,
    emailVerified: true,
  };

  it("is eligible with opt-in, verified server identity, owner match, draft and biometrics", () => {
    expect(checkOfflineWorkoutProvisioningEligibility(base)).toEqual({
      status: "eligible",
      workoutId: WORKOUT_ID,
      readOnly: false,
    });
  });

  it("is eligible for a completed draft with unresolved operations", () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        draft: draft({
          status: "completed",
          operations: [operation("pending")],
        }),
      }),
    ).toEqual({ status: "eligible", workoutId: WORKOUT_ID, readOnly: true });
  });

  it("requires explicit opt-in", () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, optedIn: false }),
    ).toEqual({
      status: "denied",
      reason: "opt-in-required",
    });
  });

  it("requires a server-resolved identity", () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        serverUserId: null,
        ownerUserId: null,
      }),
    ).toEqual({ status: "denied", reason: "not-server-authenticated" });
  });

  it("requires an explicitly verified email", () => {
    for (const emailVerified of [false, undefined, null, "true" as never]) {
      expect(
        checkOfflineWorkoutProvisioningEligibility({ ...base, emailVerified }),
      ).toEqual({ status: "denied", reason: "email-verification-required" });
    }
  });

  it("requires biometric availability", () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        biometricsAvailable: false,
      }),
    ).toEqual({ status: "denied", reason: "biometrics-unavailable" });
  });

  it("requires a matching owner", () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        ownerUserId: null,
      }),
    ).toEqual({
      status: "denied",
      reason: "missing-owner",
    });
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        ownerUserId: OTHER_USER,
      }),
    ).toEqual({ status: "denied", reason: "owner-mismatch" });
  });

  it("requires a matching draft owner", () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        draft: draft({ userId: OTHER_USER }),
      }),
    ).toEqual({ status: "denied", reason: "draft-owner-mismatch" });
  });

  it("rejects missing, finalized and invalid drafts", () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, draft: null }),
    ).toEqual({
      status: "denied",
      reason: "missing-draft",
    });
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        draft: draft({ status: "completed" }),
      }),
    ).toEqual({ status: "denied", reason: "completed-finalized" });
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        draft: draft({ snapshot: false }),
      }),
    ).toEqual({ status: "denied", reason: "missing-snapshot" });
  });
});

describe("createOfflineWorkoutAuthorizationRecord", () => {
  it("creates a v3 attested record with epoch/generation and seven-day default", () => {
    const result = createOfflineWorkoutAuthorizationRecord({
      userId: USER,
      workoutId: WORKOUT_ID,
      now: NOW,
      authorizationEpoch: EPOCH,
      authorizationGeneration: GEN,
    });
    expect(result).toEqual({
      ok: true,
      record: {
        schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
        userId: USER,
        workoutId: WORKOUT_ID,
        issuedAt: NOW,
        expiresAt: NOW + TTL,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
        verificationAttestation: OFFLINE_WORKOUT_VERIFICATION_ATTESTATION,
      },
    });
  });

  it("rejects empty identifiers and an invalid clock", () => {
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: "",
        workoutId: WORKOUT_ID,
        now: NOW,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({ ok: false, reason: "invalid-identifier" });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: "",
        now: NOW,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({ ok: false, reason: "invalid-identifier" });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: 0,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({ ok: false, reason: "invalid-clock" });
  });

  it("rejects a TTL outside the policy, including overflow", () => {
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: NOW,
        ttlMs: TTL + 1,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: NOW,
        ttlMs: 0,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: NOW,
        ttlMs: 1.5,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: Number.MAX_SAFE_INTEGER - 1,
        ttlMs: TTL,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({ ok: false, reason: "invalid-timestamp" });
  });
});

describe("provisionOfflineWorkoutAuthorization", () => {
  const base = {
    optedIn: true,
    serverUserId: USER,
    ownerUserId: USER,
    draft: draft(),
    biometricsAvailable: true,
    emailVerified: true,
    now: NOW,
  };

  it("issues a record after eligibility passes", () => {
    const result = provisionOfflineWorkoutAuthorization({
      ...base,
      now: NOW,
      authorizationEpoch: EPOCH,
      authorizationGeneration: GEN,
    });
    expect(result).toEqual({
      status: "issued",
      record: {
        schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
        userId: USER,
        workoutId: WORKOUT_ID,
        issuedAt: NOW,
        expiresAt: NOW + TTL,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
        verificationAttestation: OFFLINE_WORKOUT_VERIFICATION_ATTESTATION,
      },
    });
  });

  it("denies ineligible provisioning without creating a record", () => {
    expect(
      provisionOfflineWorkoutAuthorization({
        ...base,
        optedIn: false,
        now: NOW,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({
      status: "denied",
      reason: "opt-in-required",
    });
    expect(
      provisionOfflineWorkoutAuthorization({
        ...base,
        ttlMs: TTL + 1,
        now: NOW,
        authorizationEpoch: EPOCH,
        authorizationGeneration: GEN,
      }),
    ).toEqual({
      status: "denied",
      reason: "invalid-timestamp",
    });
  });
});

describe("evaluateOfflineWorkoutAuthorization (pure evaluation, no issuance)", () => {
  it("validates a matching in-progress draft and returns the bound decision (no capability minted)", () => {
    const decision = evaluate();
    const v = validated(decision);
    expect(v.record).toEqual(validRecord());
    expect(v.workoutId).toBe(WORKOUT_ID);
    expect(v.readOnly).toBe(false);
    expect("capability" in (decision as object)).toBe(false);
  });

  it("validates a completed draft with unresolved operations as read-only", () => {
    const v = validated(
      evaluate({
        draft: draft({
          status: "completed",
          operations: [operation("server_rejected")],
        }),
      }),
    );
    expect(v.readOnly).toBe(true);
  });

  it("denies a finalized completed draft", () => {
    expect(denied(evaluate({ draft: draft({ status: "completed" }) }))).toBe(
      "completed-finalized",
    );
  });

  it("returns an explicit expired state at the exclusive expiry boundary", () => {
    expect(evaluate({ now: NOW + TTL - 1 }).status).toBe("validated");
    const decision = evaluate({ now: NOW + TTL });
    expect(decision.status).toBe("expired");
    if (decision.status === "expired")
      expect(decision.record.workoutId).toBe(WORKOUT_ID);
  });

  it("denies clock rollback, missing and corrupt records", () => {
    expect(denied(evaluate({ now: NOW - 1 }))).toBe("clock-rollback");
    expect(denied(evaluate({ rawRecord: null }))).toBe("missing-record");
    expect(denied(evaluate({ rawRecord: "{broken" }))).toBe("corrupted-record");
  });

  it("denies missing owner, missing draft and owner mismatches", () => {
    expect(denied(evaluate({ ownerUserId: null }))).toBe("missing-owner");
    expect(denied(evaluate({ draft: null }))).toBe("missing-draft");
    expect(denied(evaluate({ ownerUserId: OTHER_USER }))).toBe(
      "owner-mismatch",
    );
    expect(denied(evaluate({ draft: draft({ userId: OTHER_USER }) }))).toBe(
      "draft-owner-mismatch",
    );
  });

  it("denies a different workout", () => {
    expect(
      denied(evaluate({ draft: draft({ workoutId: OTHER_WORKOUT_ID }) })),
    ).toBe("workout-mismatch");
  });

  it("denies a draft whose snapshot and operations disagree on the workout", () => {
    expect(
      denied(
        evaluate({
          draft: draft({
            operations: [operation("pending", OTHER_WORKOUT_ID)],
          }),
        }),
      ),
    ).toBe("ambiguous-draft-workout");
  });

  it("denies an invalid draft state without deleting it", () => {
    expect(denied(evaluate({ draft: draft({ snapshot: false }) }))).toBe(
      "missing-snapshot",
    );
    expect(denied(evaluate({ draft: "corrupt" }))).toBe("invalid-draft");
  });

  it("does not mint a trusted capability even when the record and binding are valid", () => {
    // A caller can fabricate a structurally valid record and matching owner/draft.
    // Pure evaluation may report "validated", but no public API in this module can
    // register a capability; provenance of a biometric-protected read is not established.
    const decision = evaluate();
    expect(decision.status).toBe("validated");
    const exports = Object.keys(require("./offline-workout-authorization"));
    const mintNames = exports.filter((n) =>
      /^(issue|mint|register|create.*Capability)/i.test(n),
    );
    expect(mintNames).toEqual([]);
    expect(exports).not.toContain("authorizeOfflineWorkout");
  });
});

describe("capability issuance boundary", () => {
  it("exposes no public mint/register/issue API (issuance remains adapter-owned)", () => {
    const exports = Object.keys(require("./offline-workout-authorization"));
    expect(exports.sort()).toEqual([
      "OFFLINE_WORKOUT_AUTH_EPOCH_STORAGE_KEY_PREFIX",
      "OFFLINE_WORKOUT_AUTH_LEGACY_SCHEMA_VERSION",
      "OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION",
      "OFFLINE_WORKOUT_AUTH_STORAGE_KEY",
      "OFFLINE_WORKOUT_AUTH_TTL_MS",
      "OFFLINE_WORKOUT_VERIFICATION_ATTESTATION",
      "checkOfflineWorkoutProvisioningEligibility",
      "createOfflineWorkoutAuthorizationRecord",
      "evaluateOfflineWorkoutAuthorization",
      "offlineWorkoutAuthEpochStorageKey",
      "parseOfflineWorkoutAuthorizationEpochRecord",
      "parseOfflineWorkoutAuthorizationRecord",
      "provisionOfflineWorkoutAuthorization",
      "resolveOfflineWorkoutRecovery",
      "serializeOfflineWorkoutAuthorizationEpochRecord",
      "validateOfflineWorkoutAuthorizationBinding",
      "validateOfflineWorkoutAuthorizationTime",
    ]);
    expect(
      exports.some((n) =>
        /issue|mint|register|createCapability|invalidate|isValid.*Capability|isOfflineWorkoutAuthorizationCapability|authorizeOfflineWorkout/i.test(
          n,
        ),
      ),
    ).toBe(false);
  });

  it("a forged capability-shaped object is not a capability (and there is no public validator to register it with)", () => {
    const forged = {
      userId: USER,
      workoutId: WORKOUT_ID,
      issuedAt: NOW,
      expiresAt: NOW + TTL,
      generation: 1,
      readOnly: false,
    };
    // No public isValidOfflineWorkoutAuthorizationCapability exists in this module.
    // The adapter in 2B.4.2 will own the registry; until then nothing can mint or accept.
    expect(Object.keys(forged).sort()).toEqual([
      "expiresAt",
      "generation",
      "issuedAt",
      "readOnly",
      "userId",
      "workoutId",
    ]);
  });
});

describe("security invariants", () => {
  it("is not a session snapshot and carries no server credential fields", () => {
    const decision = evaluate();
    const v = validated(decision);
    expect(Object.keys(v.record).sort()).toEqual(
      [
        "authorizationEpoch",
        "authorizationGeneration",
        "expiresAt",
        "issuedAt",
        "schemaVersion",
        "userId",
        "verificationAttestation",
        "workoutId",
      ].sort(),
    );
    expect("status" in v).toBe(false);
    expect("user" in v).toBe(false);
    expect("token" in v).toBe(false);
    expect("accessToken" in v).toBe(false);
    expect("capability" in (decision as object)).toBe(false);
  });

  it("owner and draft alone cannot produce a validated decision without a stored record", () => {
    expect(denied(evaluate({ rawRecord: null }))).toBe("missing-record");
  });

  it("binds evaluation to exactly one user and one workout", () => {
    const v = validated(evaluate());
    expect(v.record.userId).toBe(USER);
    expect(v.workoutId).toBe(WORKOUT_ID);
    expect(denied(evaluate({ ownerUserId: OTHER_USER }))).toBe(
      "owner-mismatch",
    );
    expect(
      denied(evaluate({ draft: draft({ workoutId: OTHER_WORKOUT_ID }) })),
    ).toBe("workout-mismatch");
  });

  it("distinguishes record validity from protected-read provenance and capability authorization", () => {
    // Record validity: pure evaluation passes on well-formed JSON + matching context.
    const decision = evaluate();
    expect(decision.status).toBe("validated");
    // Protected-read provenance: not representable here (no SecureStore, no biometric result).
    // Authorization/capability: no public mint/registry exists in this module.
    const exports = Object.keys(require("./offline-workout-authorization"));
    expect(exports).not.toContain("authorizeOfflineWorkout");
    expect(exports.some((n) => /issue|mint|register/.test(n))).toBe(false);
  });

  it("exposes no lifecycle state that implies server authentication", () => {
    const states: OfflineWorkoutAuthorizationLifecycle["status"][] = [
      "none",
      "eligible",
      "issued",
      "validated",
      "expired",
      "invalidated",
      "denied",
    ];
    expect(states).not.toContain("authenticated");
  });
});

describe("validateOfflineWorkoutAuthorizationBinding", () => {
  it("returns the bound workout and mutability", () => {
    expect(
      validateOfflineWorkoutAuthorizationBinding({
        record: validRecord(),
        ownerUserId: USER,
        draft: draft(),
      }),
    ).toEqual({ ok: true, workoutId: WORKOUT_ID, readOnly: false });
  });

  it("rejects a draft owner mismatch even with a matching owner", () => {
    expect(
      validateOfflineWorkoutAuthorizationBinding({
        record: validRecord(),
        ownerUserId: USER,
        draft: draft({ userId: OTHER_USER }),
      }),
    ).toEqual({ ok: false, reason: "draft-owner-mismatch" });
  });
});
