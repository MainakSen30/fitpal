import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { API_URL } from './api-url';
import { AUTH_TOKEN_KEY } from './signup-storage';
import { recordLocalWorkoutDraftOwner } from './workout-draft-owner';

export type SessionUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  phone?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
};

export type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';
export type SessionErrorReason = 'network' | 'server' | 'storage-read' | 'cleanup';

export type SessionSnapshot = {
  status: SessionStatus;
  user: SessionUser | null;
  errorReason?: SessionErrorReason;
};

export type SessionStorage = {
  readToken: () => Promise<string | null>;
  saveToken: (token: string) => Promise<void>;
  deleteToken: () => Promise<void>;
};

export type SessionValidation =
  | { kind: 'authenticated'; user: SessionUser }
  | { kind: 'no-session' }
  | { kind: 'unauthorized' }
  | { kind: 'network' }
  | { kind: 'server' };

export function isSessionUser(value: unknown): value is SessionUser {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const user = value as { id?: unknown };
  return typeof user.id === 'string' && user.id.length > 0;
}

export type SessionAccessState =
  | 'loading'
  | 'unauthenticated'
  | 'error'
  | 'unresolved'
  | 'restricted'
  | 'verified';

/**
 * Fail-closed product-access classification. Only a validated user with the
 * literal boolean emailVerified === true is verified; missing or malformed
 * verification data is unresolved, never verified.
 */
export function classifySessionAccess(state: SessionSnapshot): SessionAccessState {
  if (state.status === 'loading') return 'loading';
  if (state.status === 'unauthenticated') return 'unauthenticated';
  if (state.status === 'error') return 'error';

  if (!isSessionUser(state.user)) return 'unresolved';
  const emailVerified = (state.user as { emailVerified?: unknown }).emailVerified;
  if (emailVerified === true) return 'verified';
  if (emailVerified === false) return 'restricted';
  return 'unresolved';
}

export const secureSessionStorage: SessionStorage = {
  readToken: () => SecureStore.getItemAsync(AUTH_TOKEN_KEY),
  saveToken: (token) => SecureStore.setItemAsync(AUTH_TOKEN_KEY, token),
  deleteToken: () => SecureStore.deleteItemAsync(AUTH_TOKEN_KEY),
};

const meClient = axios.create({
  baseURL: `${API_URL}/api/v1`,
  headers: { 'Content-Type': 'application/json' },
});

/** `/auth/me` returns 200 with `{ user: null }` for missing or revoked sessions. */
export function classifyMeResponse(data: unknown): SessionValidation {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { kind: 'server' };
  }
  const user = (data as { user?: unknown }).user;
  if (user === null) return { kind: 'no-session' };
  if (isSessionUser(user)) return { kind: 'authenticated', user };
  return { kind: 'server' };
}

export async function validateSessionToken(token: string): Promise<SessionValidation> {
  try {
    const response = await meClient.get('/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    return classifyMeResponse(response.data);
  } catch (error) {
    const status = (error as { response?: { status?: number } }).response?.status;
    if (status === 401) return { kind: 'unauthorized' };
    if (status === undefined) return { kind: 'network' };
    return { kind: 'server' };
  }
}

const LOADING: SessionSnapshot = { status: 'loading', user: null };
const UNAUTHENTICATED: SessionSnapshot = { status: 'unauthenticated', user: null };

function authenticated(user: SessionUser | null): SessionSnapshot {
  return { status: 'authenticated', user };
}

function failed(reason: SessionErrorReason): SessionSnapshot {
  return { status: 'error', user: null, errorReason: reason };
}

export type SessionController = ReturnType<typeof createSessionController>;

export function createSessionController(options: {
  storage: SessionStorage;
  validate: (token: string) => Promise<SessionValidation>;
}) {
  let snapshot: SessionSnapshot = LOADING;
  let token: string | null = null;
  let revision = 0;
  let pendingRestore: Promise<void> | null = null;
  let pendingRestoreRevision: number | null = null;
  let pendingInvalidation: Promise<boolean> | null = null;
  let pendingInvalidationRevision: number | null = null;
  /** In-flight identity bootstrap for the current token/generation (single-flight). */
  let pendingIdentity: Promise<void> | null = null;
  let pendingIdentityToken: string | null = null;
  let pendingIdentityRevision: number | null = null;
  /** Server revoked the token and only local SecureStore deletion is outstanding. */
  let pendingLogoutCleanup = false;
  const listeners = new Set<() => void>();

  function publish(next: SessionSnapshot): void {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function getSnapshot(): SessionSnapshot {
    return snapshot;
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function currentToken(): string | null {
    return token;
  }

  function clearPendingIdentity(): void {
    pendingIdentity = null;
    pendingIdentityToken = null;
    pendingIdentityRevision = null;
  }

  function clearPendingIdentityIfMatches(t: string | null, rev: number | null): void {
    if (pendingIdentityToken === t && pendingIdentityRevision === rev) {
      clearPendingIdentity();
    }
  }

  function clearPendingRestore(): void {
    pendingRestore = null;
    pendingRestoreRevision = null;
  }

  async function runIdentityBootstrap(expectedToken: string, expectedRevision: number): Promise<void> {
    let result: SessionValidation;
    try {
      result = await options.validate(expectedToken);
    } catch {
      result = { kind: 'server' };
    }

    if (expectedRevision !== revision || token !== expectedToken) return;
    // Clear single-flight before notifying listeners so an immediate retry never reuses this settled task.
    clearPendingIdentityIfMatches(expectedToken, expectedRevision);

    if (result.kind === 'authenticated') {
      // Record local draft owner only after server-resolved identity. Best-effort; never blocks auth.
      void recordLocalWorkoutDraftOwner(result.user.id);
      publish(authenticated(result.user));
      return;
    }
    if (result.kind === 'unauthorized' || result.kind === 'no-session') {
      await invalidate(expectedToken);
      return;
    }
    // Preserve authenticated session (token present) but unresolved identity; allow retry without logout.
    if (result.kind === 'network') {
      publish({ status: 'authenticated', user: null, errorReason: 'network' });
      return;
    }
    if (result.kind === 'server') {
      publish({ status: 'authenticated', user: null, errorReason: 'server' });
      return;
    }
  }

  function startIdentityBootstrap(expectedToken: string, expectedRevision: number): Promise<void> {
    if (
      pendingIdentity
      && pendingIdentityToken === expectedToken
      && pendingIdentityRevision === expectedRevision
    ) {
      return pendingIdentity;
    }
    if (expectedRevision !== revision || token !== expectedToken) {
      return Promise.resolve();
    }
    const shouldClearError =
      snapshot.status === 'authenticated' && !snapshot.user && snapshot.errorReason !== undefined;
    pendingIdentityToken = expectedToken;
    pendingIdentityRevision = expectedRevision;
    const task = (async () => {
      try {
        await runIdentityBootstrap(expectedToken, expectedRevision);
      } finally {
        clearPendingIdentityIfMatches(expectedToken, expectedRevision);
      }
    })();
    pendingIdentity = task;
    if (shouldClearError && expectedRevision === revision && token === expectedToken) {
      publish(authenticated(null));
    }
    return task;
  }

  function bootstrapIdentity(): Promise<void> {
    const t = token;
    if (!t) return Promise.resolve();
    if (snapshot.status !== 'authenticated') return Promise.resolve();
    if (snapshot.user) return Promise.resolve();
    return startIdentityBootstrap(t, revision);
  }

  function establish(nextToken: string, user: SessionUser | null = null): boolean {
    if (typeof nextToken !== 'string' || nextToken.length === 0) return false;
    revision += 1;
    pendingLogoutCleanup = false;
    token = nextToken;
    clearPendingRestore();
    if (user) {
      // Server-resolved user provided by caller (login/signup verification). Record owner best-effort.
      void recordLocalWorkoutDraftOwner(user.id);
      clearPendingIdentity();
    }
    publish(authenticated(user));
    if (!user) {
      void startIdentityBootstrap(nextToken, revision);
    }
    return true;
  }

  /** Logout already revoked and deleted the token; only the in-memory state changes. */
  function logoutCompleted(): void {
    revision += 1;
    pendingLogoutCleanup = false;
    token = null;
    clearPendingRestore();
    clearPendingIdentity();
    publish(UNAUTHENTICATED);
  }

  /**
   * The server already revoked `expectedToken`, so it can never authenticate
   * again. Drop it from memory synchronously and keep the gate loading until
   * the logout flow reports whether local SecureStore deletion finished.
   * Returns false when a newer session has replaced the token.
   */
  function remoteRevoked(expectedToken: string): boolean {
    if (!token || token !== expectedToken) return false;
    pendingLogoutCleanup = true;
    revision += 1;
    token = null;
    clearPendingRestore();
    clearPendingIdentity();
    publish(LOADING);
    return true;
  }

  /** Local token deletion failed after the server revoked the session. */
  function localCleanupFailed(): void {
    if (!pendingLogoutCleanup) return;
    pendingLogoutCleanup = false;
    revision += 1;
    clearPendingRestore();
    clearPendingIdentity();
    publish(failed('cleanup'));
  }

  function invalidate(expectedToken?: string): Promise<boolean> {
    if (pendingInvalidation && pendingInvalidationRevision === revision) {
      return pendingInvalidation;
    }
    if (expectedToken !== undefined && (!token || expectedToken !== token)) {
      return Promise.resolve(false);
    }

    const expectedRevision = ++revision;
    pendingLogoutCleanup = false;
    token = null;
    clearPendingRestore();
    clearPendingIdentity();

    let taskRef: Promise<boolean> | null = null;
    const clearIfCurrent = () => {
      if (pendingInvalidation === taskRef) {
        pendingInvalidation = null;
        pendingInvalidationRevision = null;
      }
    };

    const task = (async () => {
      try {
        let deleted = false;
        try {
          await options.storage.deleteToken();
          deleted = true;
        } catch {
          // Never claim a full cleanup when SecureStore deletion failed.
        }

        clearIfCurrent();
        if (expectedRevision === revision) {
          publish(deleted ? UNAUTHENTICATED : failed('cleanup'));
          return deleted;
        }

        // A newer login may have written its token while this delete was in
        // flight; put it back so an old 401 cannot erase the new session.
        if (token) void options.storage.saveToken(token).catch(() => {});
        return false;
      } finally {
        clearIfCurrent();
      }
    })();

    taskRef = task;
    pendingInvalidation = task;
    pendingInvalidationRevision = expectedRevision;
    return task;
  }

  function invalidateToken(rejectedToken: string): Promise<boolean> {
    return invalidate(rejectedToken);
  }

  /**
   * restore() and token-only establish() each start a new revision, so their
   * /auth/me work is intentionally never coalesced -- even for identical
   * tokens -- because a cross-generation result cannot prove the newer session
   * is still active. Overlap costs one redundant request, never a stale write.
   */
  function restore(): Promise<void> {
    if (pendingRestore && pendingRestoreRevision === revision) return pendingRestore;

    const expectedRevision = ++revision;
    pendingLogoutCleanup = false;
    clearPendingIdentity();
    publish(LOADING);

    let taskRef: Promise<void> | null = null;
    const clearIfCurrent = () => {
      if (pendingRestore === taskRef) clearPendingRestore();
    };

    const task = (async () => {
      try {
        let stored: string | null;
        try {
          stored = await options.storage.readToken();
        } catch {
          clearIfCurrent();
          // A failed read is not evidence that the user has no session.
          if (expectedRevision === revision) publish(failed('storage-read'));
          return;
        }

        if (expectedRevision !== revision) return;
        if (!stored) {
          clearIfCurrent();
          token = null;
          clearPendingIdentity();
          publish(UNAUTHENTICATED);
          return;
        }

        token = stored;
        let result: SessionValidation;
        try {
          result = await options.validate(stored);
        } catch {
          result = { kind: 'server' };
        }

        if (expectedRevision !== revision) return;
        clearIfCurrent();
        if (result.kind === 'authenticated') {
          // Record local draft owner only after server-resolved identity. Best-effort; never blocks auth.
          void recordLocalWorkoutDraftOwner(result.user.id);
          publish(authenticated(result.user));
          return;
        }
        if (result.kind === 'network') {
          publish(failed('network'));
          return;
        }
        if (result.kind === 'server') {
          publish(failed('server'));
          return;
        }

        // `{ user: null }` and 401 both mean the stored session is no longer valid.
        await invalidate(stored);
      } finally {
        clearIfCurrent();
      }
    })();

    taskRef = task;
    pendingRestore = task;
    pendingRestoreRevision = expectedRevision;
    return task;
  }

  async function retry(): Promise<boolean> {
    if (snapshot.status === 'error' && snapshot.errorReason === 'cleanup') {
      return invalidate();
    }
    // A token-only session already owns a valid token; re-validate in place
    // instead of restore(), which re-reads storage and can block on failure.
    if (snapshot.status === 'authenticated' && !snapshot.user && token) {
      await bootstrapIdentity();
      return true;
    }
    await restore();
    return true;
  }

  return {
    subscribe,
    getSnapshot,
    currentToken,
    establish,
    logoutCompleted,
    remoteRevoked,
    localCleanupFailed,
    invalidate,
    invalidateToken,
    restore,
    retry,
    bootstrapIdentity,
  };
}

export const session = createSessionController({
  storage: secureSessionStorage,
  validate: validateSessionToken,
});

/** Persist first so a shared-state update never advertises an unsaved token. */
export async function establishPersistedSession(token: string, user?: SessionUser): Promise<void> {
  await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
  session.establish(token, user);
}

export type SessionGateView =
  | { kind: 'loading' }
  | { kind: 'blocking-error'; reason: SessionErrorReason }
  | { kind: 'app'; identityRetryReason: 'network' | 'server' | null };

/** Keep authenticated navigation accessible while identity bootstrap is pending or transiently failing. */
export function resolveSessionGateView(state: SessionSnapshot): SessionGateView {
  if (state.status === 'loading') {
    return { kind: 'loading' };
  }
  if (state.status === 'error') {
    return { kind: 'blocking-error', reason: state.errorReason ?? 'server' };
  }
  if (
    state.status === 'authenticated'
    && !state.user
    && (state.errorReason === 'network' || state.errorReason === 'server')
  ) {
    return { kind: 'app', identityRetryReason: state.errorReason };
  }
  return { kind: 'app', identityRetryReason: null };
}

export type SessionGateBoundary =
  | { kind: 'loading' }
  | { kind: 'error'; reason: SessionErrorReason }
  | { kind: 'restricted'; email: string | null }
  | { kind: 'unresolved'; reason: 'network' | 'server' | 'unknown' }
  | { kind: 'verified' }
  | { kind: 'unauthenticated' };

/**
 * Central navigation boundary. Only `verified` mounts product navigation.
 * `error` is a transport/bootstrap failure (caller may apply the existing
 * offline-recovery carveout for genuine network errors). Restricted/unresolved
 * never mount product navigation.
 */
export function resolveSessionGateBoundary(state: SessionSnapshot): SessionGateBoundary {
  const access = classifySessionAccess(state);
  if (access === 'loading') return { kind: 'loading' };
  if (access === 'unauthenticated') return { kind: 'unauthenticated' };
  if (access === 'error') return { kind: 'error', reason: state.errorReason ?? 'server' };
  if (access === 'restricted') {
    const email =
      state.user && typeof state.user.email === 'string' && state.user.email.trim().length > 0
        ? state.user.email.trim()
        : null;
    return { kind: 'restricted', email };
  }
  if (access === 'unresolved') {
    const reason =
      state.errorReason === 'network' || state.errorReason === 'server'
        ? state.errorReason
        : 'unknown';
    return { kind: 'unresolved', reason };
  }
  return { kind: 'verified' };
}

export function useSessionSnapshot(): SessionSnapshot {
  return useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
}
