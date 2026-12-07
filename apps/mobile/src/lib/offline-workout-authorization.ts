import { isWorkoutDraftOperationState } from './workout-draft-storage';

export const OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION = 1;
export const OFFLINE_WORKOUT_AUTH_STORAGE_KEY = 'fitpal.offline-workout-auth.v1';
export const OFFLINE_WORKOUT_AUTH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Stored record. `userId` is untrusted until owner and draft validation pass.
 * Contains no token, session credential or draft payload.
 */
export type OfflineWorkoutAuthorizationRecord = Readonly<{
  schemaVersion: typeof OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION;
  userId: string;
  workoutId: string;
  issuedAt: number;
  expiresAt: number;
}>;

export type OfflineWorkoutAuthorizationCapability = Readonly<{
  userId: string;
  workoutId: string;
  issuedAt: number;
  expiresAt: number;
  generation: number;
  readOnly: boolean;
}>;

export type OfflineWorkoutAuthorizationDenialReason =
  | 'missing-record'
  | 'corrupted-record'
  | 'unsupported-schema'
  | 'invalid-record-shape'
  | 'invalid-timestamp'
  | 'expired'
  | 'clock-rollback'
  | 'invalid-clock'
  | 'invalid-identifier'
  | 'missing-owner'
  | 'owner-mismatch'
  | 'missing-draft'
  | 'draft-owner-mismatch'
  | 'missing-snapshot'
  | 'ambiguous-draft-workout'
  | 'invalid-draft'
  | 'completed-finalized'
  | 'workout-mismatch'
  | 'opt-in-required'
  | 'not-server-authenticated'
  | 'biometrics-unavailable';

export type OfflineWorkoutRecovery =
  | { recoverable: true; readOnly: boolean; workoutId: string }
  | { recoverable: false; reason: Extract<
      OfflineWorkoutAuthorizationDenialReason,
      'missing-draft' | 'missing-snapshot' | 'invalid-draft' | 'completed-finalized' | 'ambiguous-draft-workout'
    > };

/** Explicit lifecycle. Deliberately has no `authenticated` state. */
export type OfflineWorkoutAuthorizationLifecycle =
  | { status: 'none' }
  | { status: 'eligible' }
  | { status: 'issued'; record: OfflineWorkoutAuthorizationRecord }
  | { status: 'validated'; capability: OfflineWorkoutAuthorizationCapability }
  | { status: 'expired'; record: OfflineWorkoutAuthorizationRecord }
  | { status: 'invalidated' }
  | { status: 'denied'; reason: OfflineWorkoutAuthorizationDenialReason };

export type OfflineWorkoutProvisioningInput = Readonly<{
  optedIn: boolean;
  serverUserId: string | null | undefined;
  ownerUserId: string | null | undefined;
  draft: unknown;
  biometricsAvailable: boolean;
}>;

export type OfflineWorkoutAuthorizationDecision =
  | { ok: true; record: OfflineWorkoutAuthorizationRecord }
  | { ok: false; reason: OfflineWorkoutAuthorizationDenialReason };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSafeTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

const RECORD_KEYS = new Set(['schemaVersion', 'userId', 'workoutId', 'issuedAt', 'expiresAt']);

function invalid(reason: OfflineWorkoutAuthorizationDenialReason): { ok: false; reason: OfflineWorkoutAuthorizationDenialReason } {
  return { ok: false, reason };
}

/**
 * Strict parse. Unknown keys, wrong types, unsupported schema, invalid ids and
 * impossible timestamps are rejected. Never repairs, rewrites or deletes.
 */
export function parseOfflineWorkoutAuthorizationRecord(
  raw: unknown,
): { ok: true; record: OfflineWorkoutAuthorizationRecord } | { ok: false; reason: OfflineWorkoutAuthorizationDenialReason } {
  if (raw === null || raw === undefined) return invalid('missing-record');
  if (typeof raw !== 'string' || raw.length === 0) return invalid('corrupted-record');

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return invalid('corrupted-record');
  }
  if (!isRecord(value)) return invalid('invalid-record-shape');
  if (Object.keys(value).some((key) => !RECORD_KEYS.has(key))) return invalid('invalid-record-shape');

  const version = value.schemaVersion;
  if (version !== OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION) {
    if (typeof version === 'number' && Number.isInteger(version) && version > 0) {
      return invalid('unsupported-schema');
    }
    return invalid('invalid-record-shape');
  }

  if (!isNonEmptyString(value.userId) || !isNonEmptyString(value.workoutId)) {
    return invalid('invalid-record-shape');
  }
  if (!isSafeTimestamp(value.issuedAt) || !isSafeTimestamp(value.expiresAt)) {
    return invalid('invalid-timestamp');
  }
  if (value.expiresAt <= value.issuedAt) return invalid('invalid-timestamp');
  if (value.expiresAt - value.issuedAt > OFFLINE_WORKOUT_AUTH_TTL_MS) {
    return invalid('invalid-timestamp');
  }

  return {
    ok: true,
    record: Object.freeze({
      schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
      userId: value.userId,
      workoutId: value.workoutId,
      issuedAt: value.issuedAt,
      expiresAt: value.expiresAt,
    }),
  };
}

/** `now` must be injected; this model never reads the device clock. */
export function validateOfflineWorkoutAuthorizationTime(
  record: OfflineWorkoutAuthorizationRecord,
  now: number,
): { ok: true } | { ok: false; reason: Extract<OfflineWorkoutAuthorizationDenialReason, 'expired' | 'clock-rollback' | 'invalid-clock'> } {
  if (!isSafeTimestamp(now)) return { ok: false, reason: 'invalid-clock' };
  if (now < record.issuedAt) return { ok: false, reason: 'clock-rollback' };
  if (now > record.expiresAt) return { ok: false, reason: 'expired' };
  return { ok: true };
}

/**
 * Approved recovery policy. Every entry in `pendingOperations` is unresolved,
 * regardless of state. Order is not touched.
 */
export function resolveOfflineWorkoutRecovery(draft: unknown): OfflineWorkoutRecovery {
  if (draft === null || draft === undefined) return { recoverable: false, reason: 'missing-draft' };
  if (!isRecord(draft)) return { recoverable: false, reason: 'invalid-draft' };

  const snapshot = draft.workoutSnapshot;
  if (snapshot === null || snapshot === undefined) {
    return { recoverable: false, reason: 'missing-snapshot' };
  }
  if (!isRecord(snapshot) || !isRecord(snapshot.workout)) {
    return { recoverable: false, reason: 'invalid-draft' };
  }
  const workout = snapshot.workout;
  const workoutId = workout.id;
  const status = workout.status;
  if (!isNonEmptyString(workoutId)) return { recoverable: false, reason: 'invalid-draft' };
  if (status !== 'in_progress' && status !== 'completed') {
    return { recoverable: false, reason: 'invalid-draft' };
  }

  const operations = draft.pendingOperations;
  if (!Array.isArray(operations)) return { recoverable: false, reason: 'invalid-draft' };
  for (const operation of operations) {
    if (!isRecord(operation) || !isNonEmptyString(operation.workoutId)) {
      return { recoverable: false, reason: 'invalid-draft' };
    }
    if (operation.state !== undefined && !isWorkoutDraftOperationState(operation.state)) {
      return { recoverable: false, reason: 'invalid-draft' };
    }
  }

  if (status === 'in_progress') {
    return { recoverable: true, readOnly: false, workoutId };
  }
  if (operations.length > 0) {
    return { recoverable: true, readOnly: true, workoutId };
  }
  return { recoverable: false, reason: 'completed-finalized' };
}

function resolveDraftWorkoutId(
  draft: unknown,
): { ok: true; workoutId: string } | { ok: false; reason: Extract<OfflineWorkoutAuthorizationDenialReason, 'invalid-draft' | 'missing-snapshot' | 'ambiguous-draft-workout'> } {
  if (!isRecord(draft)) return { ok: false, reason: 'invalid-draft' };

  const ids = new Set<string>();
  const snapshot = draft.workoutSnapshot;
  if (snapshot !== null && snapshot !== undefined) {
    if (!isRecord(snapshot) || !isRecord(snapshot.workout) || !isNonEmptyString(snapshot.workout.id)) {
      return { ok: false, reason: 'invalid-draft' };
    }
    ids.add(snapshot.workout.id);
  }

  const operations = draft.pendingOperations;
  if (!Array.isArray(operations)) return { ok: false, reason: 'invalid-draft' };
  for (const operation of operations) {
    if (!isRecord(operation) || !isNonEmptyString(operation.workoutId)) {
      return { ok: false, reason: 'invalid-draft' };
    }
    ids.add(operation.workoutId);
  }

  if (ids.size === 0) return { ok: false, reason: 'missing-snapshot' };
  if (ids.size > 1) return { ok: false, reason: 'ambiguous-draft-workout' };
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
}): { ok: true; workoutId: string; readOnly: boolean } | { ok: false; reason: OfflineWorkoutAuthorizationDenialReason } {
  const { record, ownerUserId, draft } = input;
  if (!isNonEmptyString(ownerUserId)) return { ok: false, reason: 'missing-owner' };
  if (draft === null || draft === undefined) return { ok: false, reason: 'missing-draft' };

  const draftUserId = extractDraftUserId(draft);
  if (!draftUserId) return { ok: false, reason: 'invalid-draft' };

  if (record.userId !== ownerUserId) return { ok: false, reason: 'owner-mismatch' };
  if (record.userId !== draftUserId) return { ok: false, reason: 'draft-owner-mismatch' };

  const workout = resolveDraftWorkoutId(draft);
  if (!workout.ok) return { ok: false, reason: workout.reason };
  if (record.workoutId !== workout.workoutId) return { ok: false, reason: 'workout-mismatch' };

  const recovery = resolveOfflineWorkoutRecovery(draft);
  if (!recovery.recoverable) return { ok: false, reason: recovery.reason };

  return { ok: true, workoutId: workout.workoutId, readOnly: recovery.readOnly };
}

/**
 * Opt-in + server identity + biometrics + recoverable draft are all required
 * before a record may be provisioned. UI and the platform adapter call this.
 */
export function checkOfflineWorkoutProvisioningEligibility(
  input: OfflineWorkoutProvisioningInput,
): { status: 'eligible'; workoutId: string; readOnly: boolean } | { status: 'denied'; reason: OfflineWorkoutAuthorizationDenialReason } {
  if (!input.optedIn) return { status: 'denied', reason: 'opt-in-required' };
  if (!isNonEmptyString(input.serverUserId)) return { status: 'denied', reason: 'not-server-authenticated' };
  if (!input.biometricsAvailable) return { status: 'denied', reason: 'biometrics-unavailable' };
  if (!isNonEmptyString(input.ownerUserId)) return { status: 'denied', reason: 'missing-owner' };
  if (input.serverUserId !== input.ownerUserId) return { status: 'denied', reason: 'owner-mismatch' };

  const draftUserId = extractDraftUserId(input.draft);
  if (!draftUserId) {
    return { status: 'denied', reason: isRecord(input.draft) ? 'invalid-draft' : 'missing-draft' };
  }
  if (draftUserId !== input.serverUserId) return { status: 'denied', reason: 'draft-owner-mismatch' };

  const recovery = resolveOfflineWorkoutRecovery(input.draft);
  if (!recovery.recoverable) return { status: 'denied', reason: recovery.reason };

  const workout = resolveDraftWorkoutId(input.draft);
  if (!workout.ok) return { status: 'denied', reason: workout.reason };
  if (workout.workoutId !== recovery.workoutId) return { status: 'denied', reason: 'ambiguous-draft-workout' };

  return { status: 'eligible', workoutId: workout.workoutId, readOnly: recovery.readOnly };
}

export function createOfflineWorkoutAuthorizationRecord(input: {
  userId: string;
  workoutId: string;
  now: number;
  ttlMs?: number;
}): OfflineWorkoutAuthorizationDecision {
  if (!isNonEmptyString(input.userId) || !isNonEmptyString(input.workoutId)) {
    return invalid('invalid-identifier');
  }
  if (!isSafeTimestamp(input.now)) return invalid('invalid-clock');

  const ttl = input.ttlMs ?? OFFLINE_WORKOUT_AUTH_TTL_MS;
  if (!Number.isSafeInteger(ttl) || ttl <= 0 || ttl > OFFLINE_WORKOUT_AUTH_TTL_MS) {
    return invalid('invalid-timestamp');
  }
  const expiresAt = input.now + ttl;
  if (!Number.isSafeInteger(expiresAt)) return invalid('invalid-timestamp');

  return {
    ok: true,
    record: Object.freeze({
      schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
      userId: input.userId,
      workoutId: input.workoutId,
      issuedAt: input.now,
      expiresAt,
    }),
  };
}

export function provisionOfflineWorkoutAuthorization(
  input: OfflineWorkoutProvisioningInput & { now: number; ttlMs?: number },
): OfflineWorkoutAuthorizationLifecycle {
  const eligibility = checkOfflineWorkoutProvisioningEligibility(input);
  if (eligibility.status === 'denied') return { status: 'denied', reason: eligibility.reason };

  const created = createOfflineWorkoutAuthorizationRecord({
    userId: input.serverUserId as string,
    workoutId: eligibility.workoutId,
    now: input.now,
    ttlMs: input.ttlMs,
  });
  if (!created.ok) return { status: 'denied', reason: created.reason };
  return { status: 'issued', record: created.record };
}

// Module-private runtime registry. A structurally identical object is not a capability.
// Limitation: this is an in-process identity check, not a cryptographic boundary. Code in
// the same JS runtime can still call authorizeOfflineWorkout(); the WeakSet only stops a
// caller from fabricating a trusted capability from a copied shape. Generation is
// process-global because the product allows exactly one active offline authorization.
const issuedCapabilities = new WeakSet<object>();
let authorizationGeneration = 0;

function issueCapability(
  record: OfflineWorkoutAuthorizationRecord,
  readOnly: boolean,
): OfflineWorkoutAuthorizationCapability {
  // Issuing supersedes any older capability.
  authorizationGeneration += 1;
  const capability = Object.freeze({
    userId: record.userId,
    workoutId: record.workoutId,
    issuedAt: record.issuedAt,
    expiresAt: record.expiresAt,
    generation: authorizationGeneration,
    readOnly,
  });
  issuedCapabilities.add(capability);
  return capability;
}

/** Runtime trust check only; does NOT imply the capability is still valid. */
export function isOfflineWorkoutAuthorizationCapability(
  value: unknown,
): value is OfflineWorkoutAuthorizationCapability {
  return typeof value === 'object' && value !== null && issuedCapabilities.has(value);
}

/** Trust + current generation + injected clock window. */
export function isValidOfflineWorkoutAuthorizationCapability(
  value: unknown,
  now: number,
): value is OfflineWorkoutAuthorizationCapability {
  if (!isOfflineWorkoutAuthorizationCapability(value)) return false;
  if (!isSafeTimestamp(now)) return false;
  if (value.generation !== authorizationGeneration) return false;
  if (now < value.issuedAt) return false;
  if (now > value.expiresAt) return false;
  return true;
}

/** Invalidates every issued capability. Used by background, logout and account switch. */
export function invalidateOfflineWorkoutAuthorization(): { status: 'invalidated' } {
  authorizationGeneration += 1;
  return { status: 'invalidated' };
}

/**
 * The single minting entry point. Requires a strictly valid stored record plus
 * the owner/draft triple match. Nothing here creates a session or API authority.
 */
export function authorizeOfflineWorkout(input: {
  rawRecord: unknown;
  ownerUserId: string | null | undefined;
  draft: unknown;
  now: number;
}): OfflineWorkoutAuthorizationLifecycle {
  const parsed = parseOfflineWorkoutAuthorizationRecord(input.rawRecord);
  if (!parsed.ok) return { status: 'denied', reason: parsed.reason };

  const time = validateOfflineWorkoutAuthorizationTime(parsed.record, input.now);
  if (!time.ok) {
    if (time.reason === 'expired') return { status: 'expired', record: parsed.record };
    return { status: 'denied', reason: time.reason };
  }

  const binding = validateOfflineWorkoutAuthorizationBinding({
    record: parsed.record,
    ownerUserId: input.ownerUserId,
    draft: input.draft,
  });
  if (!binding.ok) return { status: 'denied', reason: binding.reason };

  return { status: 'validated', capability: issueCapability(parsed.record, binding.readOnly) };
}