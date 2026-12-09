export const WORKOUT_DRAFT_OWNER_KEY = "fitpal.workout-draft-owner.v1";

export type LocalWorkoutDraftOwner = {
  /** Server-verified user id recorded when an authenticated session was resolved. Not proof of current auth. */
  userId: string;
};

export type WorkoutDraftOwnerStorageLike = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseLocalWorkoutDraftOwner(
  raw: string | null,
): LocalWorkoutDraftOwner | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const userId = value.userId;
  if (typeof userId !== "string" || userId.trim().length === 0) return null;
  // Reject unknown keys to keep the record minimal and unambiguous.
  const allowed = new Set(["userId"]);
  if (Object.keys(value).some((k) => !allowed.has(k))) return null;
  return { userId };
}

export function serializeLocalWorkoutDraftOwner(
  owner: LocalWorkoutDraftOwner,
): string {
  const parsed = parseLocalWorkoutDraftOwner(JSON.stringify(owner));
  if (!parsed) throw new Error("Invalid local workout draft owner");
  return JSON.stringify(parsed);
}

async function getDefaultStore(): Promise<WorkoutDraftOwnerStorageLike> {
  const SecureStore = await import("expo-secure-store");
  return {
    getItemAsync: (key) => SecureStore.getItemAsync(key),
    setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
  };
}

/**
 * In-process FIFO serialization for the fixed owner key. Prevents compare-and-clear
 * races with newer owner writes. Not cross-process atomic.
 */
let ownerMutationTail: Promise<void> = Promise.resolve();
function enqueueOwnerMutation<T>(operation: () => Promise<T>): Promise<T> {
  const result = ownerMutationTail.then(operation, operation);
  ownerMutationTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/**
 * Reads the locally recorded draft owner. Returns null on missing/corrupt/unavailable
 * data (fail closed). This identifies local draft ownership only; it NEVER authorizes
 * server authentication or API requests.
 */
export async function readLocalWorkoutDraftOwner(
  store?: WorkoutDraftOwnerStorageLike,
): Promise<LocalWorkoutDraftOwner | null> {
  const s = store ?? (await getDefaultStore());
  try {
    const raw = await s.getItemAsync(WORKOUT_DRAFT_OWNER_KEY);
    return parseLocalWorkoutDraftOwner(raw);
  } catch {
    return null;
  }
}

/**
 * Records the server-resolved authenticated user id for local draft ownership.
 * Call only after the server has authenticated/resolved this user. Best-effort;
 * failure leaves no owner (fail closed for draft access).
 */
export async function recordLocalWorkoutDraftOwner(
  userId: string,
  store?: WorkoutDraftOwnerStorageLike,
): Promise<boolean> {
  if (typeof userId !== "string" || userId.trim().length === 0) return false;
  try {
    const s = store ?? (await getDefaultStore());
    await enqueueOwnerMutation(async () => {
      await s.setItemAsync(
        WORKOUT_DRAFT_OWNER_KEY,
        serializeLocalWorkoutDraftOwner({ userId }),
      );
    });
    return true;
  } catch {
    return false;
  }
}

export async function clearLocalWorkoutDraftOwner(
  store?: WorkoutDraftOwnerStorageLike,
): Promise<boolean> {
  try {
    const s = store ?? (await getDefaultStore());
    await enqueueOwnerMutation(async () => {
      await s.deleteItemAsync(WORKOUT_DRAFT_OWNER_KEY);
    });
    return true;
  } catch {
    return false;
  }
}

export type ClearLocalWorkoutDraftOwnerForUserResult =
  | { kind: "cleared" }
  | { kind: "absent" }
  | { kind: "mismatch"; ownerUserId: string }
  | { kind: "storage-error"; cause?: unknown }
  | { kind: "invalid-owner-record" };

/**
 * Clears the local owner record only when it is proven to belong to the target
 * server-authenticated user. Missing owner is treated as already complete.
 * Malformed/unreadable owner records fail closed (no deletion).
 * Serialized with owner writes to prevent stale compare-and-clear races.
 */
export async function clearLocalWorkoutDraftOwnerForUser(
  userId: string,
  store?: WorkoutDraftOwnerStorageLike,
): Promise<ClearLocalWorkoutDraftOwnerForUserResult> {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    return {
      kind: "storage-error",
      cause: new Error("userId must be a non-empty string"),
    };
  }
  try {
    const s = store ?? (await getDefaultStore());
    return await enqueueOwnerMutation(async () => {
      let raw: string | null;
      try {
        raw = await s.getItemAsync(WORKOUT_DRAFT_OWNER_KEY);
      } catch (cause) {
        return { kind: "storage-error", cause };
      }
      if (raw === null) return { kind: "absent" };
      const owner = parseLocalWorkoutDraftOwner(raw);
      if (!owner) return { kind: "invalid-owner-record" };
      if (owner.userId !== userId)
        return { kind: "mismatch", ownerUserId: owner.userId };
      try {
        await s.deleteItemAsync(WORKOUT_DRAFT_OWNER_KEY);
      } catch (cause) {
        return { kind: "storage-error", cause };
      }
      return { kind: "cleared" };
    });
  } catch (cause) {
    return { kind: "storage-error", cause };
  }
}

export type LocalDraftAccess =
  | { kind: "allowed"; userId: string }
  | { kind: "no-owner" }
  | { kind: "owner-mismatch"; ownerUserId: string };

/**
 * Determines whether a server-authenticated user may access a local draft.
 * - No local owner => no access (fail closed).
 * - Server user differs from local owner => no access (account isolation).
 * - Match => allowed for that user.
 *
 * The serverUserId argument MUST be the server-resolved authenticated user id
 * (session.user.id). This function does not itself authenticate; it only compares.
 */
export async function resolveLocalDraftAccess(
  serverUserId: string | null | undefined,
  store?: WorkoutDraftOwnerStorageLike,
): Promise<LocalDraftAccess> {
  if (typeof serverUserId !== "string" || serverUserId.trim().length === 0) {
    // No server-authenticated identity resolved - cannot authorize sync, and we also
    // cannot confirm ownership without an explicit owner record match request context.
    // Fail closed.
    return { kind: "no-owner" };
  }
  const owner = await readLocalWorkoutDraftOwner(store);
  if (!owner) return { kind: "no-owner" };
  if (owner.userId !== serverUserId)
    return { kind: "owner-mismatch", ownerUserId: owner.userId };
  return { kind: "allowed", userId: serverUserId };
}

/**
 * For local-only draft reads before server auth is resolved (offline cold start),
 * the caller may use the recorded local owner ONLY as draft storage scope. This
 * must never be treated as server authentication. Callers must still block API
 * sync/replay until a server-resolved session.user.id matches.
 */
export async function readLocalDraftOwnerForOfflineScope(
  store?: WorkoutDraftOwnerStorageLike,
): Promise<string | null> {
  const owner = await readLocalWorkoutDraftOwner(store);
  return owner?.userId ?? null;
}
