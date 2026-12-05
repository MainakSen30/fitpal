export type LogoutResult = 'revoked' | 'no-token' | 'failed' | 'cleanup-failed';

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
};

/**
 * Clear the outgoing user's local data first, then revoke and delete the token.
 * If cleanup fails we deliberately stop before revoking: the user stays in the
 * current session (so no stale state can surface under another account) and can
 * retry with a fresh, higher revision.
 */
export function createLogoutService(actions: LogoutActions) {
  let pending: Promise<LogoutResult> | null = null;

  return {
    revoke(): Promise<LogoutResult> {
      if (pending) return pending;

      pending = (async (): Promise<LogoutResult> => {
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

        try {
          const token = await actions.getToken();
          if (!token) return 'no-token';
          await actions.post({
            url: '/auth/logout',
            headers: { Authorization: `Bearer ${token}` },
          });
          await actions.deleteToken();
          // Deliberately stays blocked: the outgoing session must not write
          // again. The next authenticated hydration for this user re-opens it.
          return 'revoked';
        } catch {
          // Authentication logout failed; the user remains signed in, so local
          // persistence must be usable again while the clear already applied.
          if (userId && actions.cleanup) actions.cleanup.release(userId);
          return 'failed';
        }
      })().finally(() => {
        pending = null;
      });

      return pending;
    },
  };
}
