import { isWorkoutDraftOperationState } from "./workout-draft-storage";

export const OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION = 3;
export const OFFLINE_WORKOUT_AUTH_LEGACY_SCHEMA_VERSION = 1;
export const OFFLINE_WORKOUT_VERIFICATION_ATTESTATION =
  "verified-email-session" as const;
export const OFFLINE_WORKOUT_AUTH_STORAGE_KEY =
  "fitpal.offline-workout-auth.v1";
export const OFFLINE_WORKOUT_AUTH_EPOCH_STORAGE_KEY_PREFIX =
  "fitpal.offline-workout-auth-epoch.v1";
export const OFFLINE_WORKOUT_AUTH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function offlineWorkoutAuthEpochStorageKey(userId: string): string {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new Error(
      "Offline workout auth epoch userId must be a non-empty string",
    );
  }
  return `${OFFLINE_WORKOUT_AUTH_EPOCH_STORAGE_KEY_PREFIX}.${encodeURIComponent(userId)}`;
}

/**
 * Stored protected record. It is only usable when it matches the durable per-user
 * revocation marker (same user, epoch and generation). The record contains no
 * token, session credential or draft payload.
 */
export type OfflineWorkoutAuthorizationRecord = Readonly<{
  schemaVersion: typeof OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION;
  userId: string;
  workoutId: string;
  issuedAt: number;
  expiresAt: number;
  authorizationEpoch: number;
  authorizationGeneration: string;
  verificationAttestation: typeof OFFLINE_WORKOUT_VERIFICATION_ATTESTATION;
}>;

export type OfflineWorkoutAuthorizationEpochState =
  | "active"
  | "revoked"
  | "pending";

export type OfflineWorkoutAuthorizationEpochRecord = Readonly<{
  schemaVersion: 1;
  userId: string;
  epoch: number;
  authorizationGeneration: string;
  state: OfflineWorkoutAuthorizationEpochState;
  updatedAt: number;
}>;

/**
 * Shape of a future capability. Intentionally NOT constructible/issuable by this
 * pure-model module. Issuance is deferred to the protected storage adapter.
 */
export type OfflineWorkoutAuthorizationCapability = Readonly<{
  userId: string;
  workoutId: string;
  issuedAt: number;
  expiresAt: number;
  generation: number;
  readOnly: boolean;
}>;

export type OfflineWorkoutAuthorizationDenialReason =
  | "missing-record"
  | "corrupted-record"
  | "unsupported-schema"
  | "legacy-authorization-record"
  | "verification-attestation-required"
  | "invalid-record-shape"
  | "invalid-timestamp"
  | "expired"
  | "clock-rollback"
  | "invalid-clock"
  | "invalid-identifier"
  | "missing-owner"
  | "owner-mismatch"
  | "missing-draft"
  | "draft-owner-mismatch"
  | "missing-snapshot"
  | "ambiguous-draft-workout"
  | "invalid-draft"
  | "completed-finalized"
  | "workout-mismatch"
  | "opt-in-required"
  | "not-server-authenticated"
  | "email-verification-required"
  | "biometrics-unavailable"
  | "revocation-state-missing"
  | "revocation-state-invalid"
  | "revocation-state-unreadable"
  | "revocation-state-revoked"
  | "authorization-epoch-mismatch"
  | "authorization-generation-mismatch"
  | "revocation-in-progress";

export type OfflineWorkoutRecovery =
  | { recoverable: true; readOnly: boolean; workoutId: string }
  | {
      recoverable: false;
      reason: Extract<
        OfflineWorkoutAuthorizationDenialReason,
        | "missing-draft"
        | "missing-snapshot"
        | "invalid-draft"
        | "completed-finalized"
        | "ambiguous-draft-workout"
      >;
    };

/** Explicit lifecycle. Deliberately has no `authenticated` state. */
export type OfflineWorkoutAuthorizationLifecycle =
  | { status: "none" }
  | { status: "eligible" }
  | { status: "issued"; record: OfflineWorkoutAuthorizationRecord }
  | {
      status: "validated";
      record: OfflineWorkoutAuthorizationRecord;
      workoutId: string;
      readOnly: boolean;
    }
  | { status: "expired"; record: OfflineWorkoutAuthorizationRecord }
  | { status: "invalidated" }
  | { status: "denied"; reason: OfflineWorkoutAuthorizationDenialReason };

export type OfflineWorkoutProvisioningInput = Readonly<{
  optedIn: boolean;
  serverUserId: string | null | undefined;
  ownerUserId: string | null | undefined;
  draft: unknown;
  biometricsAvailable: boolean;
  /** Must come from the authoritative validated session, never a caller UI flag. */
  emailVerified: boolean | null | undefined;
}>;

export type OfflineWorkoutAuthorizationDecision =
  | { ok: true; record: OfflineWorkoutAuthorizationRecord }
  | { ok: false; reason: OfflineWorkoutAuthorizationDenialReason };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSafeTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isSafeEpoch(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

const RECORD_KEYS = new Set([
  "schemaVersion",
  "userId",
  "workoutId",
  "issuedAt",
  "expiresAt",
  "authorizationEpoch",
  "authorizationGeneration",
  "verificationAttestation",
]);

const EPOCH_RECORD_KEYS = new Set([
  "schemaVersion",
  "userId",
  "epoch",
  "authorizationGeneration",
  "state",
  "updatedAt",
]);

function invalid(reason: OfflineWorkoutAuthorizationDenialReason): {
  ok: false;
  reason: OfflineWorkoutAuthorizationDenialReason;
} {
  return { ok: false, reason };
}

/**
 * Strict parse. Unknown keys, wrong types, unsupported schema, invalid ids and
 * impossible timestamps are rejected. Never repairs, rewrites or deletes.
 * Legacy v1 records (no durable epoch/generation binding) fail closed.
 */
export function parseOfflineWorkoutAuthorizationRecord(
  raw: unknown,
):
  | { ok: true; record: OfflineWorkoutAuthorizationRecord }
  | { ok: false; reason: OfflineWorkoutAuthorizationDenialReason } {
  if (raw === null || raw === undefined) return invalid("missing-record");
  if (typeof raw !== "string" || raw.length === 0)
    return invalid("corrupted-record");

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return invalid("corrupted-record");
  }
  if (!isRecord(value)) return invalid("invalid-record-shape");
  if (Object.keys(value).some((key) => !RECORD_KEYS.has(key)))
    return invalid("invalid-record-shape");

  const version = value.schemaVersion;
  if (version === OFFLINE_WORKOUT_AUTH_LEGACY_SCHEMA_VERSION) {
    return invalid("legacy-authorization-record");
  }
  if (version !== OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION) {
    if (
      typeof version === "number" &&
      Number.isInteger(version) &&
      version > 0
    ) {
      return invalid("unsupported-schema");
    }
    return invalid("invalid-record-shape");
  }

  if (!isNonEmptyString(value.userId) || !isNonEmptyString(value.workoutId)) {
    return invalid("invalid-record-shape");
  }
  if (!isSafeTimestamp(value.issuedAt) || !isSafeTimestamp(value.expiresAt)) {
    return invalid("invalid-timestamp");
  }
  if (value.expiresAt <= value.issuedAt) return invalid("invalid-timestamp");
  if (value.expiresAt - value.issuedAt > OFFLINE_WORKOUT_AUTH_TTL_MS) {
    return invalid("invalid-timestamp");
  }
  if (!isSafeEpoch(value.authorizationEpoch))
    return invalid("invalid-record-shape");
  if (!isUuid(value.authorizationGeneration))
    return invalid("invalid-record-shape");
  if (value.verificationAttestation !== OFFLINE_WORKOUT_VERIFICATION_ATTESTATION)
    return invalid("verification-attestation-required");

  return {
    ok: true,
    record: Object.freeze({
      schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
      userId: value.userId,
      workoutId: value.workoutId,
      issuedAt: value.issuedAt,
      expiresAt: value.expiresAt,
      authorizationEpoch: value.authorizationEpoch,
      authorizationGeneration: value.authorizationGeneration,
      verificationAttestation: OFFLINE_WORKOUT_VERIFICATION_ATTESTATION,
    }),
  };
}

export function parseOfflineWorkoutAuthorizationEpochRecord(
  raw: unknown,
  expectedUserId: string,
):
  | { ok: true; record: OfflineWorkoutAuthorizationEpochRecord }
  | { ok: false; reason: OfflineWorkoutAuthorizationDenialReason } {
  if (
    typeof expectedUserId !== "string" ||
    expectedUserId.trim().length === 0
  ) {
    return invalid("invalid-identifier");
  }
  if (raw === null || raw === undefined)
    return invalid("revocation-state-missing");
  if (typeof raw !== "string" || raw.length === 0)
    return invalid("revocation-state-invalid");

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return invalid("revocation-state-invalid");
  }
  if (!isRecord(value)) return invalid("revocation-state-invalid");
  if (Object.keys(value).some((key) => !EPOCH_RECORD_KEYS.has(key))) {
    return invalid("revocation-state-invalid");
  }
  if (value.schemaVersion !== 1) return invalid("revocation-state-invalid");
  if (!isNonEmptyString(value.userId) || value.userId !== expectedUserId) {
    return invalid("revocation-state-invalid");
  }
  if (!isSafeEpoch(value.epoch)) return invalid("revocation-state-invalid");
  if (!isUuid(value.authorizationGeneration))
    return invalid("revocation-state-invalid");
  if (
    value.state !== "active" &&
    value.state !== "revoked" &&
    value.state !== "pending"
  )
    return invalid("revocation-state-invalid");
  if (!isSafeTimestamp(value.updatedAt))
    return invalid("revocation-state-invalid");

  return {
    ok: true,
    record: Object.freeze({
      schemaVersion: 1,
      userId: value.userId,
      epoch: value.epoch,
      authorizationGeneration: value.authorizationGeneration,
      state: value.state,
      updatedAt: value.updatedAt,
    }),
  };
}

export function serializeOfflineWorkoutAuthorizationEpochRecord(
  record: OfflineWorkoutAuthorizationEpochRecord,
): string {
  const parsed = parseOfflineWorkoutAuthorizationEpochRecord(
    JSON.stringify(record),
    record.userId,
  );
  if (!parsed.ok)
    throw new Error("Invalid offline workout authorization epoch record");
  return JSON.stringify(parsed.record);
}

/**
 * `now` must be injected; this model never reads the device clock.
 * Expiry is exclusive at the boundary: `now >= expiresAt` is expired.
 */
export function validateOfflineWorkoutAuthorizationTime(
  record: OfflineWorkoutAuthorizationRecord,
  now: number,
):
  | { ok: true }
  | {
      ok: false;
      reason: Extract<
        OfflineWorkoutAuthorizationDenialReason,
        "expired" | "clock-rollback" | "invalid-clock"
      >;
    } {
  if (!isSafeTimestamp(now)) return { ok: false, reason: "invalid-clock" };
  if (now < record.issuedAt) return { ok: false, reason: "clock-rollback" };
  if (now >= record.expiresAt) return { ok: false, reason: "expired" };
  return { ok: true };
}

/**
 * Approved recovery policy. Every entry in `pendingOperations` is unresolved,
 * regardless of state. Order is not touched.
 */
export function resolveOfflineWorkoutRecovery(
  draft: unknown,
): OfflineWorkoutRecovery {
  if (draft === null || draft === undefined)
    return { recoverable: false, reason: "missing-draft" };
  if (!isRecord(draft)) return { recoverable: false, reason: "invalid-draft" };

  const snapshot = draft.workoutSnapshot;
  if (snapshot === null || snapshot === undefined) {
    return { recoverable: false, reason: "missing-snapshot" };
  }
  if (!isRecord(snapshot) || !isRecord(snapshot.workout)) {
    return { recoverable: false, reason: "invalid-draft" };
  }
  const workout = snapshot.workout;
  const workoutId = workout.id;
  const status = workout.status;
  if (!isNonEmptyString(workoutId))
    return { recoverable: false, reason: "invalid-draft" };
  if (status !== "in_progress" && status !== "completed") {
    return { recoverable: false, reason: "invalid-draft" };
  }

  const operations = draft.pendingOperations;
  if (!Array.isArray(operations))
    return { recoverable: false, reason: "invalid-draft" };
  for (const operation of operations) {
    if (!isRecord(operation) || !isNonEmptyString(operation.workoutId)) {
      return { recoverable: false, reason: "invalid-draft" };
    }
    if (
      operation.state !== undefined &&
      !isWorkoutDraftOperationState(operation.state)
    ) {
      return { recoverable: false, reason: "invalid-draft" };
    }
  }

  if (status === "in_progress") {
    return { recoverable: true, readOnly: false, workoutId };
  }
  if (operations.length > 0) {
    return { recoverable: true, readOnly: true, workoutId };
  }
  return { recoverable: false, reason: "completed-finalized" };
}

function resolveDraftWorkoutId(draft: unknown):
  | { ok: true; workoutId: string }
  | {
      ok: false;
      reason: Extract<
        OfflineWorkoutAuthorizationDenialReason,
        "invalid-draft" | "missing-snapshot" | "ambiguous-draft-workout"
      >;
    } {
  if (!isRecord(draft)) return { ok: false, reason: "invalid-draft" };

  const ids = new Set<string>();
  const snapshot = draft.workoutSnapshot;
  if (snapshot !== null && snapshot !== undefined) {
    if (
      !isRecord(snapshot) ||
      !isRecord(snapshot.workout) ||
      !isNonEmptyString(snapshot.workout.id)
    ) {
      return { ok: false, reason: "invalid-draft" };
    }
    ids.add(snapshot.workout.id);
  }

  const operations = draft.pendingOperations;
  if (!Array.isArray(operations)) return { ok: false, reason: "invalid-draft" };
  for (const operation of operations) {
    if (!isRecord(operation) || !isNonEmptyString(operation.workoutId)) {
      return { ok: false, reason: "invalid-draft" };
    }
    ids.add(operation.workoutId);
  }

  if (ids.size === 0) return { ok: false, reason: "missing-snapshot" };
  if (ids.size > 1) return { ok: false, reason: "ambiguous-draft-workout" };
  return { ok: true, workoutId: [...ids][0] as string };
}

function extractDraftUserId(draft: unknown): string | null {
  if (!isRecord(draft) || !isNonEmptyString(draft.userId)) return null;
  return draft.userId;
}

/**
 * Enforces `record.userId === owner.userId === draft.userId` and a single
 * matching workout id. A record identity is never trusted by itself.
 */
export function validateOfflineWorkoutAuthorizationBinding(input: {
  record: OfflineWorkoutAuthorizationRecord;
  ownerUserId: string | null | undefined;
  draft: unknown;
}):
  | { ok: true; workoutId: string; readOnly: boolean }
  | { ok: false; reason: OfflineWorkoutAuthorizationDenialReason } {
  const { record, ownerUserId, draft } = input;
  if (!isNonEmptyString(ownerUserId))
    return { ok: false, reason: "missing-owner" };
  if (draft === null || draft === undefined)
    return { ok: false, reason: "missing-draft" };

  const draftUserId = extractDraftUserId(draft);
  if (!draftUserId) return { ok: false, reason: "invalid-draft" };

  if (record.userId !== ownerUserId)
    return { ok: false, reason: "owner-mismatch" };
  if (record.userId !== draftUserId)
    return { ok: false, reason: "draft-owner-mismatch" };

  const workout = resolveDraftWorkoutId(draft);
  if (!workout.ok) return { ok: false, reason: workout.reason };
  if (record.workoutId !== workout.workoutId)
    return { ok: false, reason: "workout-mismatch" };

  const recovery = resolveOfflineWorkoutRecovery(draft);
  if (!recovery.recoverable) return { ok: false, reason: recovery.reason };

  return {
    ok: true,
    workoutId: workout.workoutId,
    readOnly: recovery.readOnly,
  };
}

/**
 * Opt-in + server identity + biometrics + recoverable draft are all required
 * before a record may be provisioned. UI and the platform adapter call this.
 */
export function checkOfflineWorkoutProvisioningEligibility(
  input: OfflineWorkoutProvisioningInput,
):
  | { status: "eligible"; workoutId: string; readOnly: boolean }
  | { status: "denied"; reason: OfflineWorkoutAuthorizationDenialReason } {
  if (!input.optedIn) return { status: "denied", reason: "opt-in-required" };
  if (!isNonEmptyString(input.serverUserId))
    return { status: "denied", reason: "not-server-authenticated" };
  if (input.emailVerified !== true)
    return { status: "denied", reason: "email-verification-required" };
  if (!input.biometricsAvailable)
    return { status: "denied", reason: "biometrics-unavailable" };
  if (!isNonEmptyString(input.ownerUserId))
    return { status: "denied", reason: "missing-owner" };
  if (input.serverUserId !== input.ownerUserId)
    return { status: "denied", reason: "owner-mismatch" };

  const draftUserId = extractDraftUserId(input.draft);
  if (!draftUserId) {
    return {
      status: "denied",
      reason: isRecord(input.draft) ? "invalid-draft" : "missing-draft",
    };
  }
  if (draftUserId !== input.serverUserId)
    return { status: "denied", reason: "draft-owner-mismatch" };

  const recovery = resolveOfflineWorkoutRecovery(input.draft);
  if (!recovery.recoverable)
    return { status: "denied", reason: recovery.reason };

  const workout = resolveDraftWorkoutId(input.draft);
  if (!workout.ok) return { status: "denied", reason: workout.reason };
  if (workout.workoutId !== recovery.workoutId)
    return { status: "denied", reason: "ambiguous-draft-workout" };

  return {
    status: "eligible",
    workoutId: workout.workoutId,
    readOnly: recovery.readOnly,
  };
}

export function createOfflineWorkoutAuthorizationRecord(input: {
  userId: string;
  workoutId: string;
  now: number;
  ttlMs?: number;
  authorizationEpoch: number;
  authorizationGeneration: string;
}): OfflineWorkoutAuthorizationDecision {
  if (!isNonEmptyString(input.userId) || !isNonEmptyString(input.workoutId)) {
    return invalid("invalid-identifier");
  }
  if (!isSafeTimestamp(input.now)) return invalid("invalid-clock");
  if (!isSafeEpoch(input.authorizationEpoch))
    return invalid("invalid-record-shape");
  if (!isUuid(input.authorizationGeneration))
    return invalid("invalid-record-shape");

  const ttl = input.ttlMs ?? OFFLINE_WORKOUT_AUTH_TTL_MS;
  if (
    !Number.isSafeInteger(ttl) ||
    ttl <= 0 ||
    ttl > OFFLINE_WORKOUT_AUTH_TTL_MS
  ) {
    return invalid("invalid-timestamp");
  }
  const expiresAt = input.now + ttl;
  if (!Number.isSafeInteger(expiresAt)) return invalid("invalid-timestamp");

  return {
    ok: true,
    record: Object.freeze({
      schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
      userId: input.userId,
      workoutId: input.workoutId,
      issuedAt: input.now,
      expiresAt,
      authorizationEpoch: input.authorizationEpoch,
      authorizationGeneration: input.authorizationGeneration,
      verificationAttestation: OFFLINE_WORKOUT_VERIFICATION_ATTESTATION,
    }),
  };
}

export function provisionOfflineWorkoutAuthorization(
  input: OfflineWorkoutProvisioningInput & {
    now: number;
    ttlMs?: number;
    authorizationEpoch: number;
    authorizationGeneration: string;
  },
): OfflineWorkoutAuthorizationLifecycle {
  const eligibility = checkOfflineWorkoutProvisioningEligibility(input);
  if (eligibility.status === "denied")
    return { status: "denied", reason: eligibility.reason };

  const created = createOfflineWorkoutAuthorizationRecord({
    userId: input.serverUserId as string,
    workoutId: eligibility.workoutId,
    now: input.now,
    ttlMs: input.ttlMs,
    authorizationEpoch: input.authorizationEpoch,
    authorizationGeneration: input.authorizationGeneration,
  });
  if (!created.ok) return { status: "denied", reason: created.reason };
  return { status: "issued", record: created.record };
}

/**
 * Pure evaluation. This validates record integrity, time, owner/draft/workout
 * binding, durable revocation marker and recovery policy. It NEVER mints a
 * capability and NEVER proves protected-read provenance.
 */
export function evaluateOfflineWorkoutAuthorization(input: {
  rawRecord: unknown;
  ownerUserId: string | null | undefined;
  draft: unknown;
  now: number;
  epochMarker: OfflineWorkoutAuthorizationEpochRecord | null;
}): OfflineWorkoutAuthorizationLifecycle {
  const parsed = parseOfflineWorkoutAuthorizationRecord(input.rawRecord);
  if (!parsed.ok) return { status: "denied", reason: parsed.reason };

  const time = validateOfflineWorkoutAuthorizationTime(
    parsed.record,
    input.now,
  );
  if (!time.ok) {
    if (time.reason === "expired")
      return { status: "expired", record: parsed.record };
    return { status: "denied", reason: time.reason };
  }

  const binding = validateOfflineWorkoutAuthorizationBinding({
    record: parsed.record,
    ownerUserId: input.ownerUserId,
    draft: input.draft,
  });
  if (!binding.ok) return { status: "denied", reason: binding.reason };

  const marker = input.epochMarker;
  if (!marker) return { status: "denied", reason: "revocation-state-missing" };
  if (marker.userId !== parsed.record.userId)
    return { status: "denied", reason: "revocation-state-invalid" };
  if (marker.state === "revoked")
    return { status: "denied", reason: "revocation-state-revoked" };
  if (marker.state === "pending")
    return { status: "denied", reason: "revocation-state-invalid" };
  if (marker.epoch !== parsed.record.authorizationEpoch) {
    return { status: "denied", reason: "authorization-epoch-mismatch" };
  }
  if (
    marker.authorizationGeneration !== parsed.record.authorizationGeneration
  ) {
    return { status: "denied", reason: "authorization-generation-mismatch" };
  }

  return {
    status: "validated",
    record: parsed.record,
    workoutId: binding.workoutId,
    readOnly: binding.readOnly,
  };
}
