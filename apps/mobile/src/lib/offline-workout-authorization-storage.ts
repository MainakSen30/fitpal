import {
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  checkOfflineWorkoutProvisioningEligibility,
  createOfflineWorkoutAuthorizationRecord,
  evaluateOfflineWorkoutAuthorization,
  parseOfflineWorkoutAuthorizationRecord,
  type OfflineWorkoutAuthorizationCapability,
  type OfflineWorkoutAuthorizationDenialReason,
  type OfflineWorkoutAuthorizationRecord,
} from "./offline-workout-authorization";
import {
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
  | "invalid-clock";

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
    case "unsupported-schema":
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
    case "biometrics-unavailable":
      return "secure-store-failure";
  }
}

// Module-private runtime registry. This is the only place capabilities are minted.
// In-process identity boundary only (not cryptographic). Code in the same JS runtime
// must not be given a public issuer; this module exports validate/invalidate only.
const issuedCapabilities = new WeakSet<object>();
let authorizationGeneration = 0;
let unlockSequence = 0;
// Provisioning is separately sequenced from capability issuance: a newer
// attempt or an invalidation supersedes an in-flight attempt, and provisioning
// never mints a capability.
let provisionSequence = 0;
let provisionEpoch = 0;

/**
 * FIFO serialization for the fixed protected key. Writes and clears share this
 * chain so a newer attempt can never be overwritten by an older in-flight
 * native operation. Rejections are contained so one failure cannot poison the
 * queue for later operations.
 */
let protectedMutationTail: Promise<void> = Promise.resolve();

function enqueueProtectedMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = protectedMutationTail.then(operation, operation);
  protectedMutationTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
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

/** Invalidates every issued capability (background/logout/account switch/replace/disable). */
export function invalidateOfflineWorkoutAuthorization(): {
  status: "invalidated";
  generation: number;
} {
  authorizationGeneration += 1;
  unlockSequence += 1;
  provisionEpoch += 1;
  provisionSequence += 1;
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
 */
export async function unlockOfflineWorkoutAuthorization(
  deps: UnlockOfflineWorkoutAuthorizationDeps,
): Promise<OfflineWorkoutAuthResult> {
  const seq = ++unlockSequence;
  const isStale = () => seq !== unlockSequence;

  // 1. Protected SecureStore read is the provenance boundary.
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
  if (raw === null) return { ok: false, reason: "missing-record" };

  // 2. Parse record. Its userId/workoutId remain untrusted lookup hints until binding passes.
  const parsed = parseOfflineWorkoutAuthorizationRecord(raw);
  if (!parsed.ok) return { ok: false, reason: mapDenial(parsed.reason) };

  // 3. Read owner record via trusted existing parser/store. Do not use the convenience
  // wrapper that collapses storage errors into null.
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
  // The draft storage validates schema and enforces document.userId === expectedUserId.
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

  // 5. Pure evaluation: time, triple identity, workout binding, recovery policy.
  const decision = evaluateOfflineWorkoutAuthorization({
    rawRecord: raw,
    ownerUserId: owner.userId,
    draft: draftRead.document,
    now: deps.now(),
  });
  if (isStale()) return { ok: false, reason: "superseded" };
  if (decision.status === "expired")
    return { ok: false, reason: "expired-record" };
  if (decision.status === "denied")
    return { ok: false, reason: mapDenial(decision.reason) };
  if (decision.status !== "validated")
    return { ok: false, reason: "secure-store-failure" };

  // 6. Issue capability only after the protected read and all validation succeeded.
  const capability = issueCapability(decision.record, decision.readOnly);
  return {
    ok: true,
    capability,
    record: decision.record,
    workoutId: decision.workoutId,
    readOnly: decision.readOnly,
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
  try {
    await deps.secureStore.setItemAsync(
      OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
      JSON.stringify(parsed.record),
      {
        requireAuthentication: true,
        authenticationPrompt: deps.prompt ?? OFFLINE_WORKOUT_AUTH_PROMPT,
      },
    );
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

/**
 * Narrow lifecycle clear for logout / account switch / explicit disablement.
 * Invalidates first so the capability fails closed even if deletion fails. Never
 * issues authority and always targets the fixed key.
 */
export function clearOfflineWorkoutAuthorizationRecord(deps: {
  secureStore: OfflineWorkoutAuthSecureStoreLike;
  prompt?: string;
}): Promise<OfflineWorkoutAuthDeleteResult> {
  // In-memory invalidation is immediate; the protected delete may wait behind
  // an in-flight write. A failed delete never becomes a durable success claim.
  invalidateOfflineWorkoutAuthorization();
  return enqueueProtectedMutation(() =>
    deleteProtectedAuthorizationRecord(deps),
  );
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
    user: { id: string } | null;
  };
};

export type OfflineWorkoutProvisioningFailure =
  | "opt-in-required"
  | "not-server-authenticated"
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
  now: () => number;
  prompt?: string;
};

function currentServerUserId(session: ProvisioningSessionLike): string | null {
  try {
    const snapshot = session.getSnapshot();
    if (snapshot.status !== "authenticated" || !snapshot.user) return null;
    return typeof snapshot.user.id === "string" &&
      snapshot.user.id.trim().length > 0
      ? snapshot.user.id
      : null;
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
    case "invalid-record-shape":
    case "expired":
    case "clock-rollback":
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
  seq: number,
  epoch: number,
): Promise<OfflineWorkoutProvisioningResult> {
  const startUserId = currentServerUserId(deps.session);
  if (!startUserId) return { ok: false, reason: "not-server-authenticated" };

  const isStale = () =>
    seq !== provisionSequence ||
    epoch !== provisionEpoch ||
    currentServerUserId(deps.session) !== startUserId;

  // Availability must come from the platform capability check, never a caller
  // boolean or a platform/config assumption.
  let biometricsAvailable: boolean;
  try {
    biometricsAvailable = deps.canUseBiometrics() === true;
  } catch {
    return { ok: false, reason: "biometric-check-failed" };
  }
  if (!biometricsAvailable)
    return { ok: false, reason: "biometrics-unavailable" };
  if (isStale()) return { ok: false, reason: "superseded" };

  // Owner: independent trusted read. The record's userId is never used here.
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

  // Pure eligibility + fresh record creation. No draft or record is accepted
  // from the caller, and completed+unresolved remains read-only.
  const eligibility = checkOfflineWorkoutProvisioningEligibility({
    optedIn: true,
    serverUserId: startUserId,
    ownerUserId: owner.userId,
    draft: draftRead.document,
    biometricsAvailable: true,
  });
  if (eligibility.status !== "eligible") {
    return { ok: false, reason: mapProvisioningDenial(eligibility.reason) };
  }

  const created = createOfflineWorkoutAuthorizationRecord({
    userId: startUserId,
    workoutId: eligibility.workoutId,
    now: deps.now(),
  });
  if (!created.ok)
    return { ok: false, reason: mapProvisioningDenial(created.reason) };

  const writeDeps =
    deps.prompt === undefined
      ? { secureStore: deps.secureStore }
      : { secureStore: deps.secureStore, prompt: deps.prompt };

  // FIFO with the clear path: an older attempt that has not started its native
  // write skips here; an older attempt already writing finishes, and any newer
  // valid attempt runs after it and becomes the final record.
  return enqueueProtectedMutation(async () => {
    if (isStale()) return { ok: false, reason: "superseded" };

    const written = await writeProtectedAuthorizationRecord(
      writeDeps,
      created.record,
    );
    if (!written.ok) {
      if (written.reason === "auth-cancelled-or-rejected") {
        return { ok: false, reason: "write-auth-cancelled" };
      }
      if (written.reason === "biometric-unavailable") {
        return { ok: false, reason: "write-biometric-unavailable" };
      }
      return { ok: false, reason: "write-failed" };
    }

    // A session switch or clear during the protected write must never report
    // success. The record may already exist; only a later clear removes it.
    if (isStale()) return { ok: false, reason: "superseded" };

    return {
      ok: true,
      workoutId: eligibility.workoutId,
      readOnly: eligibility.readOnly,
    };
  });
}

/**
 * The one production provisioning entry point. Callers supply nothing: consent
 * is the explicit confirmation that invokes this function, and every identity,
 * storage, biometric and clock dependency is bound here from trusted modules.
 * This is an application-level boundary, not a same-runtime security boundary.
 */
export async function enableOfflineWorkoutAuthorization(): Promise<OfflineWorkoutProvisioningResult> {
  // Sequence is claimed synchronously so a newer invocation supersedes an older
  // in-flight attempt even while dependencies are still loading.
  const seq = ++provisionSequence;
  const epoch = provisionEpoch;

  // Loaded inside the entry so importing this module never pulls native
  // modules into unrelated callers or tests.
  const { createProvisioningDependencies } = await import(
    "./offline-workout-authorization-production-deps"
  );

  return runProvisioningWorkflow(createProvisioningDependencies(), seq, epoch);
}

/**
 * Test-only reset for module-private registry state. Not exported from index barrels.
 * Keeps tests isolated without adding a public production reset API.
 */
export function _resetOfflineWorkoutAuthorizationAdapterForTests(): void {
  authorizationGeneration = 0;
  unlockSequence = 0;
  provisionSequence = 0;
  provisionEpoch = 0;
  protectedMutationTail = Promise.resolve();
}
