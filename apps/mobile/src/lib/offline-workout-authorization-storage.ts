import {
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  checkOfflineWorkoutProvisioningEligibility,
  createOfflineWorkoutAuthorizationRecord,
  evaluateOfflineWorkoutAuthorization,
  offlineWorkoutAuthEpochStorageKey,
  parseOfflineWorkoutAuthorizationEpochRecord,
  parseOfflineWorkoutAuthorizationRecord,
  serializeOfflineWorkoutAuthorizationEpochRecord,
  type OfflineWorkoutAuthorizationCapability,
  type OfflineWorkoutAuthorizationDenialReason,
  type OfflineWorkoutAuthorizationEpochRecord,
  type OfflineWorkoutAuthorizationRecord,
} from "./offline-workout-authorization";
import {
  clearLocalWorkoutDraftOwnerForUser,
  parseLocalWorkoutDraftOwner,
  WORKOUT_DRAFT_OWNER_KEY,
  type WorkoutDraftOwnerStorageLike,
} from "./workout-draft-owner";
import type { WorkoutDraftStorageController } from "./workout-draft-storage";

export type OfflineWorkoutAuthSecureStoreLike = {
  getItemAsync: (
    key: string,
    options?: {
      requireAuthentication?: boolean;
      authenticationPrompt?: string;
    },
  ) => Promise<string | null>;
  setItemAsync: (
    key: string,
    value: string,
    options?: {
      requireAuthentication?: boolean;
      authenticationPrompt?: string;
    },
  ) => Promise<void>;
  deleteItemAsync: (
    key: string,
    options?: {
      requireAuthentication?: boolean;
      authenticationPrompt?: string;
    },
  ) => Promise<void>;
};

export const OFFLINE_WORKOUT_AUTH_PROMPT = "Unlock your saved workout";

export type OfflineWorkoutAuthErrorCategory =
  | "superseded"
  | "missing-record"
  | "auth-cancelled-or-rejected"
  | "biometric-unavailable"
  | "protected-key-invalidated"
  | "secure-store-failure"
  | "malformed-record"
  | "expired-record"
  | "clock-rollback"
  | "owner-missing"
  | "owner-storage-error"
  | "draft-missing"
  | "draft-corrupt"
  | "draft-storage-error"
  | "identity-mismatch"
  | "workout-mismatch"
  | "completed-finalized"
  | "ambiguous-draft-workout"
  | "invalid-draft"
  | "invalid-clock"
  | "legacy-authorization-record"
  | "revocation-state-missing"
  | "revocation-state-invalid"
  | "revocation-state-unreadable"
  | "revocation-state-revoked"
  | "authorization-epoch-mismatch"
  | "authorization-generation-mismatch"
  | "revocation-in-progress";

export type OfflineWorkoutAuthResult =
  | {
      ok: true;
      capability: OfflineWorkoutAuthorizationCapability;
      record: OfflineWorkoutAuthorizationRecord;
      workoutId: string;
      readOnly: boolean;
    }
  | { ok: false; reason: OfflineWorkoutAuthErrorCategory; cause?: unknown };

export type OfflineWorkoutAuthWriteResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "auth-cancelled-or-rejected"
        | "biometric-unavailable"
        | "secure-store-failure";
      cause?: unknown;
    };

export type OfflineWorkoutAuthDeleteResult = OfflineWorkoutAuthWriteResult;

export type OfflineWorkoutAuthorizationCleanupResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "revocation-state-unreadable"
        | "revocation-state-invalid"
        | "revocation-write-failed"
        | "owner-storage-error"
        | "owner-clear-failed"
        | "owner-mismatch";
      cause?: unknown;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function classifySecureStoreError(
  error: unknown,
): Extract<
  OfflineWorkoutAuthErrorCategory,
  | "auth-cancelled-or-rejected"
  | "biometric-unavailable"
  | "protected-key-invalidated"
  | "secure-store-failure"
> {
  const message =
    isRecord(error) && typeof error.message === "string"
      ? error.message.toLowerCase()
      : "";
  // Best-effort classification from platform-native messages. Unknown messages fall back to
  // secure-store-failure so we never misreport an auth outcome as corruption.
  if (
    message.includes("cancel") ||
    message.includes("user denied") ||
    message.includes("user fallback") ||
    message.includes("not recognized") ||
    message.includes("authentication failed") ||
    message.includes("too many attempts") ||
    message.includes("lockout") ||
    message.includes("passcode not set") // some platforms report this as auth failure
  ) {
    return "auth-cancelled-or-rejected";
  }
  if (
    message.includes("not available") ||
    message.includes("no biometrics") ||
    message.includes("not enrolled") ||
    message.includes("biometry is not available") ||
    message.includes("unsupported")
  ) {
    return "biometric-unavailable";
  }
  if (
    message.includes("invalidated") ||
    message.includes("key permanently invalidated")
  ) {
    return "protected-key-invalidated";
  }
  return "secure-store-failure";
}

function mapDenial(
  reason: OfflineWorkoutAuthorizationDenialReason,
): OfflineWorkoutAuthErrorCategory {
  switch (reason) {
    case "missing-record":
      return "missing-record";
    case "corrupted-record":
    case "invalid-record-shape":
    case "invalid-timestamp":
    case "invalid-identifier":
      return "malformed-record";
    case "expired":
      return "expired-record";
    case "clock-rollback":
      return "clock-rollback";
    case "invalid-clock":
      return "invalid-clock";
    case "missing-owner":
      return "owner-missing";
    case "owner-mismatch":
    case "draft-owner-mismatch":
      return "identity-mismatch";
    case "missing-draft":
    case "missing-snapshot":
      return "draft-missing";
    case "invalid-draft":
      return "invalid-draft";
    case "completed-finalized":
      return "completed-finalized";
    case "ambiguous-draft-workout":
      return "ambiguous-draft-workout";
    case "workout-mismatch":
      return "workout-mismatch";
    case "opt-in-required":
    case "not-server-authenticated":
    case "email-verification-required":
    case "biometrics-unavailable":
      return "secure-store-failure";
    case "unsupported-schema":
    case "verification-attestation-required":
    case "legacy-authorization-record":
      return "legacy-authorization-record";
    case "revocation-state-missing":
      return "revocation-state-missing";
    case "revocation-state-invalid":
      return "revocation-state-invalid";
    case "revocation-state-unreadable":
      return "revocation-state-unreadable";
    case "revocation-state-revoked":
      return "revocation-state-revoked";
    case "authorization-epoch-mismatch":
      return "authorization-epoch-mismatch";
    case "authorization-generation-mismatch":
      return "authorization-generation-mismatch";
    case "revocation-in-progress":
      return "revocation-in-progress";
  }
}

// Module-private runtime registry. This is the only place capabilities are minted.
// In-process identity boundary only (not cryptographic). Code in the same JS runtime
// must not be given a public issuer; this module exports validate/invalidate only.
const issuedCapabilities = new WeakSet<object>();
let authorizationGeneration = 0;
let unlockSequence = 0;
// Provisioning attempts are ordered globally at the entry point, then resolved
// per user inside the workflow: a newer attempt only supersedes older attempts
// for the same user. Explicit global invalidation (lock/account switch) uses
// `provisionEpoch` to supersede every in-flight attempt.
let provisionAttemptSequence = 0;
let provisionEpoch = 0;
const latestProvisionAttemptByUser = new Map<string, number>();
const provisioningInvalidationByUser = new Map<string, number>();

/** Per-user in-process lifecycle gates. Not durable and not cross-runtime. */
const revocationInProgressUsers = new Set<string>();
const provisioningInProgressUsers = new Set<string>();
const userLifecycleTails = new Map<string, Promise<void>>();

/**
 * FIFO serialization for the fixed protected key. ALL reads/writes/deletes of
 * the fixed protected record must participate so ownership checks and mutations
 * cannot race across users. Rejections are contained so one failure cannot poison
 * the queue for later operations.
 *
 * Unlock performs the OS-authenticated SecureStore read outside this queue to
 * avoid holding the global queue across a biometric/passcode prompt. Safety is
 * preserved with a protected-key mutation version: every queued mutation bumps
 * the version, and unlock fails closed/revalidates when a mutation happened during
 * the prompted read.
 */
let protectedMutationTail: Promise<void> = Promise.resolve();
let protectedKeyVersion = 0;

function bumpProvisioningInvalidation(userId: string): void {
  provisioningInvalidationByUser.set(
    userId,
    (provisioningInvalidationByUser.get(userId) ?? 0) + 1,
  );
}

function enqueueProtectedMutation<T>(
  operation: (ctx: { mutationVersion: number }) => Promise<T>,
): Promise<T> {
  const result = protectedMutationTail.then(
    async () => {
      protectedKeyVersion += 1;
      return operation({ mutationVersion: protectedKeyVersion });
    },
    async () => {
      protectedKeyVersion += 1;
      return operation({ mutationVersion: protectedKeyVersion });
    },
  );
  protectedMutationTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/** Read-only serialized access to the fixed protected key (no version bump). */
function enqueueProtectedRead<T>(operation: () => Promise<T>): Promise<T> {
  const result = protectedMutationTail.then(operation, operation);
  protectedMutationTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function currentProtectedKeyVersion(): number {
  return protectedKeyVersion;
}

function enqueueUserLifecycle<T>(
  userId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = userLifecycleTails.get(userId) ?? Promise.resolve();
  const result = previous.then(operation, operation);
  const tail = result.then(
    () => undefined,
    () => undefined,
  );
  userLifecycleTails.set(userId, tail);
  void tail.then(() => {
    if (userLifecycleTails.get(userId) === tail)
      userLifecycleTails.delete(userId);
  });
  return result;
}

/**
 * Tokenized per-user barriers prevent an old finally block from releasing a newer
 * operation's barrier. Revocation supersedes only that user's in-flight
 * provisioning; global invalidation stays a separate concern.
 */
let lifecycleBarrierToken = 0;
const revocationBarrierTokens = new Map<string, number>();
const provisioningBarrierTokens = new Map<string, number>();

function beginRevocationBarrier(userId: string): number {
  const token = ++lifecycleBarrierToken;
  revocationInProgressUsers.add(userId);
  revocationBarrierTokens.set(userId, token);
  // Supersede in-flight provisioning for this user only. A revocation for one
  // user must not turn another user's successfully activated provisioning into
  // `superseded`.
  bumpProvisioningInvalidation(userId);
  return token;
}

function endRevocationBarrier(userId: string, token: number): void {
  if (revocationBarrierTokens.get(userId) === token) {
    revocationBarrierTokens.delete(userId);
    revocationInProgressUsers.delete(userId);
  }
}

function beginProvisioningBarrier(userId: string): number {
  const token = ++lifecycleBarrierToken;
  provisioningInProgressUsers.add(userId);
  provisioningBarrierTokens.set(userId, token);
  return token;
}

function endProvisioningBarrier(userId: string, token: number): void {
  if (provisioningBarrierTokens.get(userId) === token) {
    provisioningBarrierTokens.delete(userId);
    provisioningInProgressUsers.delete(userId);
  }
}

function isLifecycleBusy(userId: string): boolean {
  return (
    revocationInProgressUsers.has(userId) ||
    provisioningInProgressUsers.has(userId)
  );
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

/**
 * Production and tests supply this from a platform CSPRNG. The runtime has no
 * built-in secure source here, so an absent or failing source must fail closed
 * rather than fall back to a predictable value.
 */
export type OfflineWorkoutAuthRandomSource = () => string;

function createAuthorizationGenerationId(
  randomUUID: OfflineWorkoutAuthRandomSource,
): string | null {
  try {
    const id = randomUUID();
    return isUuid(id) ? id : null;
  } catch {
    return null;
  }
}

type EpochReadResult =
  | { ok: true; record: OfflineWorkoutAuthorizationEpochRecord | null }
  | {
      ok: false;
      reason: "revocation-state-unreadable" | "revocation-state-invalid";
    };

async function readEpochRecord(
  store: OfflineWorkoutAuthSecureStoreLike,
  userId: string,
): Promise<EpochReadResult> {
  const key = offlineWorkoutAuthEpochStorageKey(userId);
  let raw: string | null;
  try {
    raw = await store.getItemAsync(key);
  } catch {
    return { ok: false, reason: "revocation-state-unreadable" };
  }
  if (raw === null) return { ok: true, record: null };
  const parsed = parseOfflineWorkoutAuthorizationEpochRecord(raw, userId);
  if (!parsed.ok) return { ok: false, reason: "revocation-state-invalid" };
  return { ok: true, record: parsed.record };
}

async function writeEpochRecord(
  store: OfflineWorkoutAuthSecureStoreLike,
  record: OfflineWorkoutAuthorizationEpochRecord,
): Promise<
  | { ok: true }
  | {
      ok: false;
      reason:
        | "revocation-write-failed"
        | "revocation-state-invalid"
        | "revocation-state-unreadable";
    }
> {
  const key = offlineWorkoutAuthEpochStorageKey(record.userId);
  let serialized: string;
  try {
    serialized = serializeOfflineWorkoutAuthorizationEpochRecord(record);
  } catch {
    return { ok: false, reason: "revocation-state-invalid" };
  }
  try {
    await store.setItemAsync(key, serialized);
  } catch {
    return { ok: false, reason: "revocation-write-failed" };
  }
  const readBack = await readEpochRecord(store, record.userId);
  if (!readBack.ok) return readBack;
  const current = readBack.record;
  if (
    !current ||
    current.schemaVersion !== record.schemaVersion ||
    current.userId !== record.userId ||
    current.epoch !== record.epoch ||
    current.authorizationGeneration !== record.authorizationGeneration ||
    current.state !== record.state ||
    current.updatedAt !== record.updatedAt
  ) {
    return { ok: false, reason: "revocation-write-failed" };
  }
  return { ok: true };
}

function nextEpochNumber(
  existing: OfflineWorkoutAuthorizationEpochRecord | null,
): { ok: true; epoch: number } | { ok: false } {
  if (!existing) return { ok: true, epoch: 1 };
  const next = existing.epoch + 1;
  if (!Number.isSafeInteger(next) || next <= existing.epoch) {
    return { ok: false };
  }
  return { ok: true, epoch: next };
}

function makeRevokedEpochRecord(
  userId: string,
  existing: OfflineWorkoutAuthorizationEpochRecord | null,
  now: number,
  generationId: string,
): OfflineWorkoutAuthorizationEpochRecord | null {
  const next = nextEpochNumber(existing);
  if (!next.ok) return null;
  return {
    schemaVersion: 1,
    userId,
    epoch: next.epoch,
    authorizationGeneration: generationId,
    state: "revoked",
    updatedAt: now,
  };
}

function makePendingEpochRecord(
  userId: string,
  existing: OfflineWorkoutAuthorizationEpochRecord | null,
  now: number,
  generationId: string,
): OfflineWorkoutAuthorizationEpochRecord | null {
  const next = nextEpochNumber(existing);
  if (!next.ok) return null;
  return {
    schemaVersion: 1,
    userId,
    epoch: next.epoch,
    authorizationGeneration: generationId,
    state: "pending",
    updatedAt: now,
  };
}

function makeActiveEpochRecordFromPending(
  pending: OfflineWorkoutAuthorizationEpochRecord,
  now: number,
): OfflineWorkoutAuthorizationEpochRecord {
  return {
    ...pending,
    state: "active",
    updatedAt: now,
  };
}

function issueCapability(
  record: OfflineWorkoutAuthorizationRecord,
  readOnly: boolean,
): OfflineWorkoutAuthorizationCapability {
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

/** Runtime trust + generation + time + binding validation. No minting. */
export function isValidOfflineWorkoutAuthorizationCapability(
  value: unknown,
  input: { now: number; userId: string; workoutId: string },
): value is OfflineWorkoutAuthorizationCapability {
  if (
    typeof value !== "object" ||
    value === null ||
    !issuedCapabilities.has(value)
  )
    return false;
  const cap = value as OfflineWorkoutAuthorizationCapability;
  if (cap.generation !== authorizationGeneration) return false;
  if (
    typeof input.now !== "number" ||
    !Number.isSafeInteger(input.now) ||
    input.now <= 0
  )
    return false;
  if (input.now < cap.issuedAt) return false;
  if (input.now >= cap.expiresAt) return false;
  if (cap.userId !== input.userId) return false;
  if (cap.workoutId !== input.workoutId) return false;
  return true;
}

/** Invalidates issued capabilities without superseding provisioning. */
function invalidateIssuedCapabilities(): void {
  authorizationGeneration += 1;
  unlockSequence += 1;
}

/** Invalidates every issued capability (background/logout/account switch/replace/disable). */
export function invalidateOfflineWorkoutAuthorization(): {
  status: "invalidated";
  generation: number;
} {
  invalidateIssuedCapabilities();
  // Global invalidation also supersedes every in-flight provisioning attempt.
  provisionEpoch += 1;
  return { status: "invalidated", generation: authorizationGeneration };
}

export type UnlockOfflineWorkoutAuthorizationDeps = {
  secureStore: OfflineWorkoutAuthSecureStoreLike;
  ownerStore: WorkoutDraftOwnerStorageLike;
  draftStorage: Pick<WorkoutDraftStorageController, "read">;
  now: () => number;
  prompt?: string;
};

/**
 * The ONLY trusted unlock path. Reads the protected record itself, then reads
 * owner and draft through trusted storage readers. Caller-supplied owner/draft
 * are intentionally not accepted.
 *
 * The authenticated SecureStore read cannot be held inside the global protected-key
 * queue (it may show an OS prompt). Instead we use a mutation version guard:
 * capture version before prompt, perform read, then serialize a post-read check.
 * If any protected-key mutation occurred during the read, fail closed and require
 * retry. This is an in-process consistency guard (not cross-process atomicity).
 */
export async function unlockOfflineWorkoutAuthorization(
  deps: UnlockOfflineWorkoutAuthorizationDeps,
): Promise<OfflineWorkoutAuthResult> {
  const seq = ++unlockSequence;
  const isStale = () => seq !== unlockSequence;

  // 1. Protected SecureStore read is the provenance boundary.
  const versionBeforeRead = currentProtectedKeyVersion();
  let raw: string | null;
  try {
    raw = await deps.secureStore.getItemAsync(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      {
        requireAuthentication: true,
        authenticationPrompt: deps.prompt ?? OFFLINE_WORKOUT_AUTH_PROMPT,
      },
    );
  } catch (error) {
    if (isStale()) return { ok: false, reason: "superseded" };
    return { ok: false, reason: classifySecureStoreError(error), cause: error };
  }
  if (isStale()) return { ok: false, reason: "superseded" };

  // Serialize with protected-key mutations: if any mutation happened during the
  // prompted read, the record we observed may be stale/replaced/deleted.
  const versionConsistent = await enqueueProtectedRead(async () => {
    return versionBeforeRead === currentProtectedKeyVersion() && !isStale();
  });
  if (!versionConsistent) return { ok: false, reason: "superseded" };
  if (raw === null) return { ok: false, reason: "missing-record" };

  // 2. Parse record. Its userId/workoutId remain untrusted lookup hints until binding passes.
  const parsed = parseOfflineWorkoutAuthorizationRecord(raw);
  if (!parsed.ok) return { ok: false, reason: mapDenial(parsed.reason) };
  if (isLifecycleBusy(parsed.record.userId)) {
    return { ok: false, reason: "revocation-in-progress" };
  }

  // 2b. Durable revocation marker is required (fail closed when missing/invalid/unreadable).
  const epochRead = await readEpochRecord(
    deps.secureStore,
    parsed.record.userId,
  );
  if (isStale()) return { ok: false, reason: "superseded" };
  if (!epochRead.ok) return { ok: false, reason: epochRead.reason };

  // 3. Read owner record via trusted existing parser/store.
  let ownerRaw: string | null;
  try {
    ownerRaw = await deps.ownerStore.getItemAsync(WORKOUT_DRAFT_OWNER_KEY);
  } catch (error) {
    if (isStale()) return { ok: false, reason: "superseded" };
    return { ok: false, reason: "owner-storage-error", cause: error };
  }
  if (isStale()) return { ok: false, reason: "superseded" };
  const owner = parseLocalWorkoutDraftOwner(ownerRaw);
  if (!owner) return { ok: false, reason: "owner-missing" };

  // 4. Read draft through trusted storage API using record.userId only as lookup hint.
  let draftRead: Awaited<
    ReturnType<UnlockOfflineWorkoutAuthorizationDeps["draftStorage"]["read"]>
  >;
  try {
    draftRead = await deps.draftStorage.read(parsed.record.userId);
  } catch (error) {
    if (isStale()) return { ok: false, reason: "superseded" };
    return { ok: false, reason: "draft-storage-error", cause: error };
  }
  if (isStale()) return { ok: false, reason: "superseded" };
  if (draftRead.kind === "missing")
    return { ok: false, reason: "draft-missing" };
  if (draftRead.kind === "storage-error")
    return { ok: false, reason: "draft-storage-error", cause: draftRead.error };
  if (draftRead.kind === "invalid") {
    if (draftRead.reason === "user-mismatch")
      return { ok: false, reason: "identity-mismatch" };
    if (draftRead.reason === "corrupted")
      return { ok: false, reason: "draft-corrupt" };
    return { ok: false, reason: "invalid-draft" };
  }

  // 5. Pure evaluation: time, triple identity, workout binding, durable revocation marker,
  // and recovery policy.
  const decision = evaluateOfflineWorkoutAuthorization({
    rawRecord: raw,
    ownerUserId: owner.userId,
    draft: draftRead.document,
    now: deps.now(),
    epochMarker: epochRead.record,
  });
  if (isStale()) return { ok: false, reason: "superseded" };
  if (decision.status === "expired")
    return { ok: false, reason: "expired-record" };
  if (decision.status === "denied")
    return { ok: false, reason: mapDenial(decision.reason) };
  if (decision.status !== "validated")
    return { ok: false, reason: "secure-store-failure" };

  // 6. Final serialized issuance gate. No protected-key mutation may have occurred
  // during unlock's async work, and lifecycle must not be revoking/provisioning.
  // Re-read marker before issuance so a revocation that completed during async work is observed.
  const finalEpochRead = await readEpochRecord(
    deps.secureStore,
    parsed.record.userId,
  );
  if (isStale()) return { ok: false, reason: "superseded" };
  if (!finalEpochRead.ok) return { ok: false, reason: finalEpochRead.reason };

  const canIssue = await enqueueProtectedRead(async () => {
    if (isStale()) return false;
    if (isLifecycleBusy(parsed.record.userId)) return false;
    if (versionBeforeRead !== currentProtectedKeyVersion()) return false;
    return true;
  });
  if (!canIssue) {
    return {
      ok: false,
      reason: isLifecycleBusy(parsed.record.userId)
        ? "revocation-in-progress"
        : "superseded",
    };
  }

  // Re-evaluate under the final marker/read state.
  const finalDecision = evaluateOfflineWorkoutAuthorization({
    rawRecord: raw,
    ownerUserId: owner.userId,
    draft: draftRead.document,
    now: deps.now(),
    epochMarker: finalEpochRead.record,
  });
  if (isStale()) return { ok: false, reason: "superseded" };
  if (finalDecision.status === "expired")
    return { ok: false, reason: "expired-record" };
  if (finalDecision.status === "denied")
    return { ok: false, reason: mapDenial(finalDecision.reason) };
  if (finalDecision.status !== "validated")
    return { ok: false, reason: "secure-store-failure" };

  if (isLifecycleBusy(parsed.record.userId)) {
    return { ok: false, reason: "revocation-in-progress" };
  }
  const capability = issueCapability(
    finalDecision.record,
    finalDecision.readOnly,
  );
  return {
    ok: true,
    capability,
    record: finalDecision.record,
    workoutId: finalDecision.workoutId,
    readOnly: finalDecision.readOnly,
  };
}

/**
 * Module-private protected write. Deliberately not exported: 2B.4.3 provisioning
 * must run opt-in, server-identity, owner/draft binding and biometric gates before
 * it can reach this. No caller may persist a caller-constructed record directly.
 */
async function writeProtectedAuthorizationRecord(
  deps: { secureStore: OfflineWorkoutAuthSecureStoreLike; prompt?: string },
  record: OfflineWorkoutAuthorizationRecord,
): Promise<OfflineWorkoutAuthWriteResult> {
  const parsed = parseOfflineWorkoutAuthorizationRecord(JSON.stringify(record));
  if (!parsed.ok) return { ok: false, reason: "secure-store-failure" };
  const options = {
    requireAuthentication: true,
    authenticationPrompt: deps.prompt ?? OFFLINE_WORKOUT_AUTH_PROMPT,
  };
  try {
    await deps.secureStore.setItemAsync(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(parsed.record),
      options,
    );
  } catch (error) {
    const c = classifySecureStoreError(error);
    return {
      ok: false,
      reason: c === "protected-key-invalidated" ? "secure-store-failure" : c,
      cause: error,
    };
  }
  // Read-back verification: a write that persisted different bytes (or nothing
  // verifiable) is ambiguous and must fail closed. The caller rolls the epoch
  // marker back to revoked so the record can never become usable.
  let readBack: string | null;
  try {
    readBack = await deps.secureStore.getItemAsync(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      options,
    );
  } catch (error) {
    return { ok: false, reason: "secure-store-failure", cause: error };
  }
  const readBackParsed =
    readBack === null ? null : parseOfflineWorkoutAuthorizationRecord(readBack);
  if (readBackParsed === null || !readBackParsed.ok) {
    return { ok: false, reason: "secure-store-failure" };
  }
  const verifiedRecord = readBackParsed.record;
  const verified =
    verifiedRecord.schemaVersion === parsed.record.schemaVersion &&
    verifiedRecord.userId === parsed.record.userId &&
    verifiedRecord.workoutId === parsed.record.workoutId &&
    verifiedRecord.issuedAt === parsed.record.issuedAt &&
    verifiedRecord.expiresAt === parsed.record.expiresAt &&
    verifiedRecord.authorizationEpoch === parsed.record.authorizationEpoch &&
    verifiedRecord.authorizationGeneration ===
      parsed.record.authorizationGeneration &&
    verifiedRecord.verificationAttestation ===
      parsed.record.verificationAttestation;
  if (!verified) return { ok: false, reason: "secure-store-failure" };
  return { ok: true };
}

async function deleteProtectedAuthorizationRecord(deps: {
  secureStore: OfflineWorkoutAuthSecureStoreLike;
  prompt?: string;
}): Promise<OfflineWorkoutAuthDeleteResult> {
  try {
    await deps.secureStore.deleteItemAsync(OFFLINE_WORKOUT_AUTH_STORAGE_KEY, {
      requireAuthentication: true,
      authenticationPrompt: deps.prompt ?? OFFLINE_WORKOUT_AUTH_PROMPT,
    });
    return { ok: true };
  } catch (error) {
    const c = classifySecureStoreError(error);
    return {
      ok: false,
      reason: c === "protected-key-invalidated" ? "secure-store-failure" : c,
      cause: error,
    };
  }
}

async function readProtectedAuthorizationRecordRaw(
  secureStore: OfflineWorkoutAuthSecureStoreLike,
): Promise<
  | { ok: true; raw: string | null }
  | { ok: false; reason: "secure-store-failure"; cause?: unknown }
> {
  try {
    const raw = await secureStore.getItemAsync(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
    );
    return { ok: true, raw };
  } catch (error) {
    return { ok: false, reason: "secure-store-failure", cause: error };
  }
}

/**
 * Remove the fixed protected record only when it is provably this user's and
 * this provisioning generation's record. Callers must already hold the global
 * protected-key critical section. Returns a verified outcome where possible.
 */
async function removeProtectedRecordForAuthorizationGeneration(
  secureStore: OfflineWorkoutAuthSecureStoreLike,
  userId: string,
  authorizationGeneration: string,
): Promise<
  | "deleted"
  | "absent"
  | "skipped-other-user"
  | "skipped-other-generation"
  | "uninspectable"
  | "delete-failed"
  | "delete-unverified"
> {
  const read = await readProtectedAuthorizationRecordRaw(secureStore);
  if (!read.ok) return "uninspectable";
  if (read.raw === null) return "absent";
  const parsed = parseOfflineWorkoutAuthorizationRecord(read.raw);
  if (!parsed.ok) return "uninspectable";
  if (parsed.record.userId !== userId) return "skipped-other-user";
  if (parsed.record.authorizationGeneration !== authorizationGeneration)
    return "skipped-other-generation";
  try {
    await secureStore.deleteItemAsync(OFFLINE_WORKOUT_AUTH_STORAGE_KEY);
  } catch {
    return "delete-failed";
  }
  const after = await readProtectedAuthorizationRecordRaw(secureStore);
  // Delete resolved, but the slot could not be read back: do not claim a
  // verified tombstone. Marker verification may still make the attempt safe.
  if (!after.ok) return "delete-unverified";
  if (after.raw === null) return "deleted";
  const afterParsed = parseOfflineWorkoutAuthorizationRecord(after.raw);
  if (
    afterParsed.ok &&
    afterParsed.record.userId === userId &&
    afterParsed.record.authorizationGeneration === authorizationGeneration
  ) {
    return "delete-failed";
  }
  // Absent, replaced by another user/generation, or uninspectable after a
  // successful delete: this attempt's record is no longer present.
  return "deleted";
}

/**
 * Ambiguous-activation / late-supersession recovery. Revokes this attempt's
 * marker (never a newer generation's) and removes only this attempt's protected
 * record, then verifies that at least one of the two boundaries is provably
 * non-authorizing. Callers must already hold the global protected-key critical
 * section.
 *
 * This is deliberately best-effort: missing marker, absent record, a newer
 * generation, or a verified revocation/deletion all count as safe. Only when
 * neither boundary can be proven safe does this report failure, which callers
 * must surface as an indeterminate cleanup failure rather than "inactive".
 */
async function revokeProvisioningAttemptLocked(opts: {
  secureStore: OfflineWorkoutAuthSecureStoreLike;
  randomUUID: OfflineWorkoutAuthRandomSource;
  userId: string;
  authorizationGeneration: string;
  now: number;
}): Promise<{ safe: boolean }> {
  let markerSafe = false;

  const epochRead = await readEpochRecord(opts.secureStore, opts.userId);
  if (epochRead.ok) {
    const current = epochRead.record;
    if (
      !current ||
      current.authorizationGeneration !== opts.authorizationGeneration ||
      current.state === "revoked"
    ) {
      markerSafe = true;
    } else {
      const generationId = createAuthorizationGenerationId(opts.randomUUID);
      const revoked = generationId
        ? makeRevokedEpochRecord(opts.userId, current, opts.now, generationId)
        : null;
      if (revoked) {
        const written = await writeEpochRecord(opts.secureStore, revoked);
        if (written.ok) markerSafe = true;
      }
    }
  }

  // Re-read to verify the marker is not still authorizing (active/pending) for
  // this attempt's generation.
  const verify = await readEpochRecord(opts.secureStore, opts.userId);
  markerSafe = verify.ok
    ? !(
        verify.record &&
        verify.record.authorizationGeneration ===
          opts.authorizationGeneration &&
        (verify.record.state === "active" || verify.record.state === "pending")
      )
    : false;

  const recordResult = await removeProtectedRecordForAuthorizationGeneration(
    opts.secureStore,
    opts.userId,
    opts.authorizationGeneration,
  );
  const recordSafe =
    recordResult === "deleted" ||
    recordResult === "absent" ||
    recordResult === "skipped-other-user" ||
    recordResult === "skipped-other-generation";

  return { safe: markerSafe || recordSafe };
}

/**
 * User-scoped compare-and-delete for the fixed protected key.
 * Inspection and deletion run inside the same global protected-key critical section.
 * Never deletes another user's record, and never blindly deletes malformed/unreadable records.
 */
export async function clearOfflineWorkoutAuthorizationRecordForUser(deps: {
  secureStore: OfflineWorkoutAuthSecureStoreLike;
  userId: string;
  prompt?: string;
}): Promise<
  | {
      ok: true;
      status:
        | "deleted"
        | "absent"
        | "skipped-other-user"
        | "skipped-uninspectable";
    }
  | {
      ok: false;
      reason:
        | "owner-storage-error"
        | "auth-cancelled-or-rejected"
        | "biometric-unavailable"
        | "secure-store-failure";
      cause?: unknown;
    }
> {
  if (typeof deps.userId !== "string" || deps.userId.trim().length === 0) {
    return {
      ok: false,
      reason: "secure-store-failure",
      cause: new Error("userId required"),
    };
  }
  // In-memory invalidation is immediate; protected-key mutation is serialized.
  // This is user-scoped: it supersedes only this user's in-flight provisioning.
  invalidateIssuedCapabilities();
  bumpProvisioningInvalidation(deps.userId);
  return enqueueProtectedMutation(async () => {
    const read = await readProtectedAuthorizationRecordRaw(deps.secureStore);
    if (!read.ok) {
      return { ok: false, reason: read.reason, cause: read.cause };
    }
    if (read.raw === null) return { ok: true, status: "absent" };
    const parsed = parseOfflineWorkoutAuthorizationRecord(read.raw);
    if (!parsed.ok) return { ok: true, status: "skipped-uninspectable" };
    if (parsed.record.userId !== deps.userId) {
      return { ok: true, status: "skipped-other-user" };
    }
    const deleted = await deleteProtectedAuthorizationRecord(deps);
    if (!deleted.ok)
      return { ok: false, reason: deleted.reason, cause: deleted.cause };
    return { ok: true, status: "deleted" };
  });
}

/**
 * Legacy narrow clear helper. Kept for compatibility but now requires a target userId
 * and performs compare-and-delete; it no longer blindly deletes the fixed key.
 */
export function clearOfflineWorkoutAuthorizationRecord(deps: {
  secureStore: OfflineWorkoutAuthSecureStoreLike;
  userId: string;
  prompt?: string;
}): Promise<
  | { ok: true; status?: string }
  | {
      ok: false;
      reason:
        | "auth-cancelled-or-rejected"
        | "biometric-unavailable"
        | "secure-store-failure"
        | "owner-storage-error";
      cause?: unknown;
    }
> {
  return clearOfflineWorkoutAuthorizationRecordForUser(deps).then((r) => {
    if (!r.ok) return r;
    return { ok: true, status: r.status };
  });
}

/**
 * Durable logout revocation for a known server-authenticated user. This is the
 * logout-path entry point: it invalidates in-memory capabilities first, then
 * durably revokes the user's epoch marker (verified by read-back), then clears
 * the local owner record only when the stored owner is proven to belong to the same
 * user, then attempts to delete the fixed protected record only when it is safe
 * and user-matched. Draft data is never deleted.
 *
 * Protected-record inspection and conditional deletion are performed inside one
 * global protected-key critical section. Missing/malformed/unreadable/other-user
 * records are never blindly deleted. Deletion failure is non-fatal only after
 * durable revocation is independently confirmed.
 */
export async function revokeOfflineWorkoutAuthorizationForUser(
  userId: string,
  deps: {
    secureStore: OfflineWorkoutAuthSecureStoreLike;
    ownerStore: WorkoutDraftOwnerStorageLike;
    randomUUID: OfflineWorkoutAuthRandomSource;
    now: () => number;
  },
): Promise<OfflineWorkoutAuthorizationCleanupResult> {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    return { ok: false, reason: "revocation-state-invalid" };
  }

  // Immediate in-process fail-closed barrier before queueing durable work.
  // Capability invalidation is global/conservative; provisioning supersession is
  // per-user so another user's successful attempt is not misreported.
  invalidateIssuedCapabilities();
  const barrierToken = beginRevocationBarrier(userId);

  return enqueueUserLifecycle(userId, async () => {
    try {
      const now = deps.now();
      if (typeof now !== "number" || !Number.isSafeInteger(now) || now <= 0) {
        return { ok: false, reason: "revocation-state-invalid" };
      }

      const generationId = createAuthorizationGenerationId(deps.randomUUID);
      if (!generationId) {
        // No safe random source: do not reuse/re-activate state.
        return { ok: false, reason: "revocation-write-failed" };
      }

      const epochRead = await readEpochRecord(deps.secureStore, userId);
      if (!epochRead.ok) return { ok: false, reason: epochRead.reason };

      const revoked = makeRevokedEpochRecord(
        userId,
        epochRead.record,
        now,
        generationId,
      );
      if (!revoked) return { ok: false, reason: "revocation-write-failed" };
      const written = await writeEpochRecord(deps.secureStore, revoked);
      if (!written.ok) return { ok: false, reason: written.reason };

      // Durable revocation is confirmed (writeEpochRecord read-back verified).
      // Owner clear is compare-and-clear and user-scoped; it must not delete another user's owner.
      const ownerResult = await clearLocalWorkoutDraftOwnerForUser(
        userId,
        deps.ownerStore,
      );
      if (ownerResult.kind === "storage-error") {
        return {
          ok: false,
          reason: "owner-storage-error",
          cause: ownerResult.cause,
        };
      }
      if (ownerResult.kind === "invalid-owner-record") {
        // Fail closed: do not guess ownership.
        return {
          ok: false,
          reason: "owner-storage-error",
          cause: new Error("invalid-owner-record"),
        };
      }
      if (ownerResult.kind === "mismatch") {
        // Durable revocation is already verified. A different user's owner record
        // must not be deleted, but this is no longer a sign-out blocker: offline
        // authority is already non-authorizing. Continue to protected cleanup.
      }

      // Protected-record deletion is non-fatal only after verified revocation.
      // Inspection + conditional delete happen atomically inside the global protected-key queue.
      const protectedResult = await enqueueProtectedMutation(async () => {
        const read = await readProtectedAuthorizationRecordRaw(
          deps.secureStore,
        );
        if (!read.ok) {
          // Cannot inspect record; durable revocation already blocks reuse.
          return {
            ok: true as const,
            status: "skipped-uninspectable" as const,
          };
        }
        if (read.raw === null)
          return { ok: true as const, status: "absent" as const };
        const parsed = parseOfflineWorkoutAuthorizationRecord(read.raw);
        if (!parsed.ok || parsed.record.userId !== userId) {
          return {
            ok: true as const,
            status: "skipped-other-user-or-invalid" as const,
          };
        }
        try {
          await deps.secureStore.deleteItemAsync(
            OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
          );
          return { ok: true as const, status: "deleted" as const };
        } catch {
          // Best-effort physical deletion after durable revocation.
          return {
            ok: true as const,
            status: "delete-failed-after-revocation" as const,
          };
        }
      });
      void protectedResult;
      return { ok: true };
    } finally {
      endRevocationBarrier(userId, barrierToken);
    }
  });
}

/**
 * Zero-argument production unlock for the restricted offline route. It binds the
 * same trusted wiring as provisioning; capability issuance stays inside
 * `unlockOfflineWorkoutAuthorization`. It never creates or changes a session.
 */
export async function unlockOfflineWorkoutAuthorizationFromStorage(): Promise<OfflineWorkoutAuthResult> {
  const { createProvisioningDependencies } = await import(
    "./offline-workout-authorization-production-deps"
  );
  const deps = createProvisioningDependencies();
  return unlockOfflineWorkoutAuthorization({
    secureStore: deps.secureStore,
    ownerStore: deps.ownerStore,
    draftStorage: deps.draftStorage,
    now: deps.now,
  });
}

type ProvisioningSessionLike = {
  getSnapshot: () => {
    status: "loading" | "authenticated" | "unauthenticated" | "error";
    user: { id: string; emailVerified?: boolean } | null;
  };
  /** Existing session-controller validation path; never a raw network call here. */
  retry: () => Promise<boolean>;
};

export type OfflineWorkoutProvisioningFailure =
  | "opt-in-required"
  | "not-server-authenticated"
  | "email-verification-required"
  | "superseded"
  | "biometric-check-failed"
  | "biometrics-unavailable"
  | "owner-missing"
  | "owner-storage-error"
  | "draft-missing"
  | "draft-corrupt"
  | "draft-storage-error"
  | "identity-mismatch"
  | "workout-mismatch"
  | "completed-finalized"
  | "ambiguous-draft-workout"
  | "invalid-draft"
  | "invalid-clock"
  | "write-failed"
  | "cleanup-failed"
  | "write-auth-cancelled"
  | "write-biometric-unavailable";

export type OfflineWorkoutProvisioningResult =
  | { ok: true; workoutId: string; readOnly: boolean }
  | { ok: false; reason: OfflineWorkoutProvisioningFailure };

type ProvisioningDependencies = {
  /** Live server-validated session controller. Never caller-supplied. */
  session: ProvisioningSessionLike;
  secureStore: OfflineWorkoutAuthSecureStoreLike;
  ownerStore: WorkoutDraftOwnerStorageLike;
  draftStorage: Pick<WorkoutDraftStorageController, "read">;
  canUseBiometrics: () => boolean;
  randomUUID: OfflineWorkoutAuthRandomSource;
  now: () => number;
  prompt?: string;
};

type ProvisioningIdentity = { userId: string; emailVerified: boolean };

function currentProvisioningIdentity(
  session: ProvisioningSessionLike,
): ProvisioningIdentity | null {
  try {
    const snapshot = session.getSnapshot();
    if (snapshot.status !== "authenticated" || !snapshot.user) return null;
    const userId =
      typeof snapshot.user.id === "string" && snapshot.user.id.trim().length > 0
        ? snapshot.user.id
        : null;
    if (!userId) return null;
    return { userId, emailVerified: snapshot.user.emailVerified === true };
  } catch {
    return null;
  }
}

function mapProvisioningDenial(
  reason: OfflineWorkoutAuthorizationDenialReason,
): OfflineWorkoutProvisioningFailure {
  switch (reason) {
    case "opt-in-required":
      return "opt-in-required";
    case "not-server-authenticated":
      return "not-server-authenticated";
    case "email-verification-required":
      return "email-verification-required";
    case "biometrics-unavailable":
      return "biometrics-unavailable";
    case "missing-owner":
      return "owner-missing";
    case "owner-mismatch":
    case "draft-owner-mismatch":
      return "identity-mismatch";
    case "missing-draft":
    case "missing-snapshot":
      return "draft-missing";
    case "ambiguous-draft-workout":
      return "ambiguous-draft-workout";
    case "completed-finalized":
      return "completed-finalized";
    case "workout-mismatch":
      return "workout-mismatch";
    case "invalid-draft":
      return "invalid-draft";
    case "invalid-clock":
    case "invalid-timestamp":
      return "invalid-clock";
    case "invalid-identifier":
    case "missing-record":
    case "corrupted-record":
    case "unsupported-schema":
    case "verification-attestation-required":
    case "invalid-record-shape":
    case "expired":
    case "clock-rollback":
    case "legacy-authorization-record":
    case "revocation-state-missing":
    case "revocation-state-invalid":
    case "revocation-state-unreadable":
    case "revocation-state-revoked":
    case "authorization-epoch-mismatch":
    case "authorization-generation-mismatch":
    case "revocation-in-progress":
      return "invalid-draft";
  }
}

/**
 * Private provisioning workflow. The only production path to
 * `writeProtectedAuthorizationRecord`, reachable solely through
 * `enableOfflineWorkoutAuthorization` below. Requires a live server-validated
 * identity, an independent owner/draft read, biometric availability and a
 * successful protected write. Never issues a capability and never exposes the
 * record.
 */
async function runProvisioningWorkflow(
  deps: ProvisioningDependencies,
  attempt: number,
  epoch: number,
): Promise<OfflineWorkoutProvisioningResult> {
  // Revalidate through the existing session controller before trusting identity.
  // This closes the window where a long-lived snapshot outlives a server-side
  // logout, password reset or account change.
  try {
    await deps.session.retry();
  } catch {
    return { ok: false, reason: "not-server-authenticated" };
  }
  const startIdentity = currentProvisioningIdentity(deps.session);
  if (!startIdentity) return { ok: false, reason: "not-server-authenticated" };
  if (startIdentity.emailVerified !== true)
    return { ok: false, reason: "email-verification-required" };
  const startUserId = startIdentity.userId;

  // Resolve the global attempt order per user: only a newer attempt for the same
  // user supersedes this one. An older attempt that reaches the workflow after a
  // newer one must not overwrite the newer marker or report success.
  const latestAttempt = latestProvisionAttemptByUser.get(startUserId) ?? 0;
  if (attempt > latestAttempt)
    latestProvisionAttemptByUser.set(startUserId, attempt);
  const invalidationAtStart =
    provisioningInvalidationByUser.get(startUserId) ?? 0;
  const isStale = () => {
    const current = currentProvisioningIdentity(deps.session);
    return (
      (latestProvisionAttemptByUser.get(startUserId) ?? 0) !== attempt ||
      epoch !== provisionEpoch ||
      current?.userId !== startUserId ||
      current.emailVerified !== true ||
      revocationInProgressUsers.has(startUserId) ||
      (provisioningInvalidationByUser.get(startUserId) ?? 0) !==
        invalidationAtStart
    );
  };

  // Only a revocation blocks entry here. A same-user provisioning already in
  // flight must NOT fail-fast: this attempt queues behind it on the per-user
  // lifecycle tail and supersedes it via the per-user attempt order instead.
  if (revocationInProgressUsers.has(startUserId)) {
    return { ok: false, reason: "superseded" };
  }

  // Availability must come from the platform capability check, never a caller boolean.
  let biometricsAvailable: boolean;
  try {
    biometricsAvailable = deps.canUseBiometrics() === true;
  } catch {
    return { ok: false, reason: "biometric-check-failed" };
  }
  if (!biometricsAvailable)
    return { ok: false, reason: "biometrics-unavailable" };
  if (isStale()) return { ok: false, reason: "superseded" };

  // Owner: independent trusted read.
  let ownerRaw: string | null;
  try {
    ownerRaw = await deps.ownerStore.getItemAsync(WORKOUT_DRAFT_OWNER_KEY);
  } catch {
    return {
      ok: false,
      reason: isStale() ? "superseded" : "owner-storage-error",
    };
  }
  if (isStale()) return { ok: false, reason: "superseded" };
  const owner = parseLocalWorkoutDraftOwner(ownerRaw);
  if (!owner) return { ok: false, reason: "owner-missing" };
  if (owner.userId !== startUserId)
    return { ok: false, reason: "identity-mismatch" };

  // Draft: independent trusted read scoped to the server-validated user id.
  let draftRead: Awaited<
    ReturnType<ProvisioningDependencies["draftStorage"]["read"]>
  >;
  try {
    draftRead = await deps.draftStorage.read(startUserId);
  } catch {
    return {
      ok: false,
      reason: isStale() ? "superseded" : "draft-storage-error",
    };
  }
  if (isStale()) return { ok: false, reason: "superseded" };
  if (draftRead.kind === "missing")
    return { ok: false, reason: "draft-missing" };
  if (draftRead.kind === "storage-error")
    return { ok: false, reason: "draft-storage-error" };
  if (draftRead.kind === "invalid") {
    if (draftRead.reason === "user-mismatch")
      return { ok: false, reason: "identity-mismatch" };
    if (draftRead.reason === "corrupted")
      return { ok: false, reason: "draft-corrupt" };
    return { ok: false, reason: "invalid-draft" };
  }

  const eligibility = checkOfflineWorkoutProvisioningEligibility({
    optedIn: true,
    serverUserId: startUserId,
    ownerUserId: owner.userId,
    draft: draftRead.document,
    biometricsAvailable: true,
    emailVerified: startIdentity.emailVerified,
  });
  if (eligibility.status !== "eligible") {
    return { ok: false, reason: mapProvisioningDenial(eligibility.reason) };
  }

  const writeDeps =
    deps.prompt === undefined
      ? { secureStore: deps.secureStore }
      : { secureStore: deps.secureStore, prompt: deps.prompt };

  // FIFO with revocation path per user and fixed-key mutation queue.
  // Lock order: per-user lifecycle queue -> global protected-key queue (never reversed).
  return enqueueUserLifecycle(startUserId, async () => {
    if (isStale() || isLifecycleBusy(startUserId)) {
      return { ok: false, reason: "superseded" };
    }
    const barrierToken = beginProvisioningBarrier(startUserId);
    try {
      const now = deps.now();
      const generationId = createAuthorizationGenerationId(deps.randomUUID);
      if (!generationId) return { ok: false, reason: "write-failed" };

      const existingEpoch = await readEpochRecord(
        deps.secureStore,
        startUserId,
      );
      if (!existingEpoch.ok) return { ok: false, reason: "write-failed" };

      const pendingEpoch = makePendingEpochRecord(
        startUserId,
        existingEpoch.record,
        now,
        generationId,
      );
      if (!pendingEpoch) return { ok: false, reason: "write-failed" };

      const created = createOfflineWorkoutAuthorizationRecord({
        userId: startUserId,
        workoutId: eligibility.workoutId,
        now,
        authorizationEpoch: pendingEpoch.epoch,
        authorizationGeneration: pendingEpoch.authorizationGeneration,
      });
      if (!created.ok)
        return { ok: false, reason: mapProvisioningDenial(created.reason) };

      const cleanupAttempt = () =>
        revokeProvisioningAttemptLocked({
          secureStore: deps.secureStore,
          randomUUID: deps.randomUUID,
          userId: startUserId,
          authorizationGeneration: pendingEpoch.authorizationGeneration,
          now,
        });

      const provisioned =
        await enqueueProtectedMutation<OfflineWorkoutProvisioningResult>(
          async () => {
            // Re-check after queue wait: logout/revocation wins.
            if (isStale() || revocationInProgressUsers.has(startUserId)) {
              return { ok: false, reason: "superseded" };
            }

            // 1) Persist non-authorizing pending marker (verified). Unlock rejects pending.
            const pendingWritten = await writeEpochRecord(
              deps.secureStore,
              pendingEpoch,
            );
            if (!pendingWritten.ok)
              return { ok: false, reason: "write-failed" };

            if (isStale() || revocationInProgressUsers.has(startUserId)) {
              const cleanup = await cleanupAttempt();
              return cleanup.safe
                ? { ok: false, reason: "superseded" }
                : { ok: false, reason: "cleanup-failed" };
            }

            // 2) Write protected record while marker is pending (not usable).
            const written = await writeProtectedAuthorizationRecord(
              writeDeps,
              created.record,
            );
            if (!written.ok) {
              const cleanup = await cleanupAttempt();
              if (!cleanup.safe) return { ok: false, reason: "cleanup-failed" };
              if (written.reason === "auth-cancelled-or-rejected") {
                return { ok: false, reason: "write-auth-cancelled" };
              }
              if (written.reason === "biometric-unavailable") {
                return { ok: false, reason: "write-biometric-unavailable" };
              }
              return { ok: false, reason: "write-failed" };
            }

            // 3) A session switch, revocation or newer attempt during the protected
            // write must never report success. Tombstone our exact generation only.
            if (isStale() || revocationInProgressUsers.has(startUserId)) {
              const cleanup = await cleanupAttempt();
              return cleanup.safe
                ? { ok: false, reason: "superseded" }
                : { ok: false, reason: "cleanup-failed" };
            }

            // 4) Activate marker only after protected record write succeeded.
            const active = makeActiveEpochRecordFromPending(pendingEpoch, now);
            const activated = await writeEpochRecord(deps.secureStore, active);
            if (!activated.ok) {
              // A failed write may still have persisted the active marker. Revoke
              // and tombstone this exact generation, then verify. If neither can be
              // proven non-authorizing, report an indeterminate cleanup failure.
              const cleanup = await cleanupAttempt();
              return cleanup.safe
                ? { ok: false, reason: "write-failed" }
                : { ok: false, reason: "cleanup-failed" };
            }

            // Final consistency check: do not report success if lifecycle changed.
            if (isStale() || revocationInProgressUsers.has(startUserId)) {
              const cleanup = await cleanupAttempt();
              return cleanup.safe
                ? { ok: false, reason: "superseded" }
                : { ok: false, reason: "cleanup-failed" };
            }

            return {
              ok: true,
              workoutId: eligibility.workoutId,
              readOnly: eligibility.readOnly,
            };
          },
        );

      // Result consistency: a revocation/attempt change raised while the protected
      // mutation was queued or completing must win over a success claim. Revoke and
      // tombstone this exact attempt before calling it superseded; when that cannot
      // be verified, report the indeterminate cleanup failure instead.
      if (provisioned.ok && isStale()) {
        const cleanup = await enqueueProtectedMutation(() =>
          revokeProvisioningAttemptLocked({
            secureStore: deps.secureStore,
            randomUUID: deps.randomUUID,
            userId: startUserId,
            authorizationGeneration: pendingEpoch.authorizationGeneration,
            now,
          }),
        );
        return cleanup.safe
          ? { ok: false, reason: "superseded" }
          : { ok: false, reason: "cleanup-failed" };
      }
      return provisioned;
    } finally {
      endProvisioningBarrier(startUserId, barrierToken);
    }
  });
}

/**
 * The one production provisioning entry point. Callers supply nothing: consent
 * is the explicit confirmation that invokes this function, and every identity,
 * storage, biometric and clock dependency is bound here from trusted modules.
 * This is an application-level boundary, not a same-runtime security boundary.
 */
export async function enableOfflineWorkoutAuthorization(): Promise<OfflineWorkoutProvisioningResult> {
  // Order is claimed synchronously so attempts stay ordered even while
  // dependencies are still loading. The order is resolved per user inside the
  // workflow so one user's attempt cannot supersede another user's.
  const attempt = ++provisionAttemptSequence;
  const epoch = provisionEpoch;

  // Loaded inside the entry so importing this module never pulls native
  // modules into unrelated callers or tests.
  const { createProvisioningDependencies } = await import(
    "./offline-workout-authorization-production-deps"
  );

  return runProvisioningWorkflow(
    createProvisioningDependencies(),
    attempt,
    epoch,
  );
}

/**
 * Test-only reset for module-private registry state. Not exported from index barrels.
 * Keeps tests isolated without adding a public production reset API.
 */
export function _resetOfflineWorkoutAuthorizationAdapterForTests(): void {
  authorizationGeneration = 0;
  unlockSequence = 0;
  provisionAttemptSequence = 0;
  provisionEpoch = 0;
  latestProvisionAttemptByUser.clear();
  provisioningInvalidationByUser.clear();
  protectedMutationTail = Promise.resolve();
  protectedKeyVersion = 0;
  revocationInProgressUsers.clear();
  provisioningInProgressUsers.clear();
  userLifecycleTails.clear();
  revocationBarrierTokens.clear();
  provisioningBarrierTokens.clear();
}
