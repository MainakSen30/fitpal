export type LogoutResult =
  | 'revoked'
  | 'no-token'
  | 'failed'
  | 'cleanup-failed'
  | 'local-cleanup-failed';

export type LogoutCleanupOutcome = 'cleared' | 'skipped' | 'failed';

export type LogoutActions = {
  getToken: () => Promise<string | null>;
  deleteToken: () => Promise<void>;
  post: (request: { url: string; headers: { Authorization: string } }) => Promise<unknown>;
  /**
   * Phase 5.4: authoritative authenticated user id, read synchronously before
   * any session invalidation. Optional so the service stays usable standalone.
   */
  getUserId?: () => string | null;
  /** User-scoped local cleanup, ordered before server revocation. */
  cleanup?: {
    run: (userId: string) => Promise<LogoutCleanupOutcome>;
    release: (userId: string) => void;
  };
  /**
   * Called synchronously once the server confirms revocation, before local token
   * deletion. Lets the session drop the now-unusable token immediately.
   */
  onRemoteRevoked?: (token: string) => void;
};

/**
 * Clear the outgoing user's local data first, then revoke and delete the token.
 * If cleanup fails we deliberately stop before revoking: the user stays in the
 * current session (so no stale state can surface under another account) and can
 * retry with a fresh, higher revision.
 *
 * If the server revokes but SecureStore deletion fails, the result distinguishes
 * that state (`local-cleanup-failed`) and the exact revoked token is remembered
 * in memory. Retrying then performs only local deletion, never a second server
 * revocation. The marker is token-scoped, so a later login is unaffected.
 */
export function createLogoutService(actions: LogoutActions) {
  let pending: Promise<LogoutResult> | null = null;
  /** Token whose remote revocation already succeeded but local deletion did not. */
  let remoteRevokedToken: string | null = null;

  async function deleteLocalToken(): Promise<boolean> {
    try {
      await actions.deleteToken();
      remoteRevokedToken = null;
      return true;
    } catch {
      return false;
    }
  }

  async function deleteRevokedTokenLocally(): Promise<LogoutResult> {
    return (await deleteLocalToken()) ? 'revoked' : 'local-cleanup-failed';
  }

  return {
    revoke(): Promise<LogoutResult> {
      if (pending) return pending;

      pending = (async (): Promise<LogoutResult> => {
        // Only local deletion remains for a token already revoked remotely.
        // Never repeat server revocation, and never run timer cleanup again.
        if (remoteRevokedToken !== null) {
          let current: string | null;
          try {
            current = await actions.getToken();
          } catch {
            return 'local-cleanup-failed';
          }
          if (current === remoteRevokedToken) return deleteRevokedTokenLocally();
          // A different token means a newer session; forget the stale marker.
          remoteRevokedToken = null;
        }

        const userId = actions.getUserId?.() ?? null;
        if (userId && actions.cleanup) {
          let cleanupOutcome: LogoutCleanupOutcome;
          try {
            cleanupOutcome = await actions.cleanup.run(userId);
          } catch {
            cleanupOutcome = 'failed';
          }
          if (cleanupOutcome === 'failed') {
            // Not a successful sign out and not silent: leave the token/session
            // untouched and re-open local persistence for a deliberate retry.
            actions.cleanup.release(userId);
            return 'cleanup-failed';
          }
        }

        let token: string | null;
        try {
          token = await actions.getToken();
        } catch {
          if (userId && actions.cleanup) actions.cleanup.release(userId);
          return 'failed';
        }
        if (!token) return 'no-token';

        try {
          await actions.post({
            url: '/auth/logout',
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch {
          // Authentication logout failed; the user remains signed in, so local
          // persistence must be usable again while the clear already applied.
          if (userId && actions.cleanup) actions.cleanup.release(userId);
          return 'failed';
        }

        // Remote revocation succeeded. Keep the timer blocked, drop the token
        // from memory now, and remember this exact token so a retry never
        // revokes it again.
        remoteRevokedToken = token;
        actions.onRemoteRevoked?.(token);
        if (await deleteLocalToken()) return 'revoked';
        return 'local-cleanup-failed';
      })().finally(() => {
        pending = null;
      });

      return pending;
    },
  };
}
