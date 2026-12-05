/// <reference types="bun-types" />
import { describe, expect, it, mock } from 'bun:test';
import { createLogoutService, type LogoutActions, type LogoutCleanupOutcome } from './logout';

function actions(overrides: Partial<LogoutActions> = {}) {
  return {
    getToken: mock(async () => 'session-token'),
    deleteToken: mock(async () => {}),
    post: mock(async () => ({})),
    ...overrides,
  };
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function cleanupActions(overrides: Partial<LogoutActions> = {}) {
  const run = mock(async (_userId: string): Promise<LogoutCleanupOutcome> => 'cleared');
  const release = mock((_userId: string) => {});
  return {
    run,
    release,
    actions: actions({
      getUserId: mock(() => 'user-1'),
      cleanup: { run, release },
      ...overrides,
    }),
  };
}

describe('createLogoutService', () => {
  it('revokes the server session before deleting the local token', async () => {
    const calls: string[] = [];
    const deps = actions({
      post: mock(async () => {
        calls.push('post');
        return {};
      }),
      deleteToken: mock(async () => {
        calls.push('delete');
      }),
    });

    expect(await createLogoutService(deps).revoke()).toBe('revoked');
    expect(deps.post).toHaveBeenCalledWith({
      url: '/auth/logout',
      headers: { Authorization: 'Bearer session-token' },
    });
    expect(deps.deleteToken).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['post', 'delete']);
  });

  it('keeps the token when the API reports 503', async () => {
    const deps = actions({
      post: mock(async () => {
        throw Object.assign(new Error('service unavailable'), { response: { status: 503 } });
      }),
    });

    expect(await createLogoutService(deps).revoke()).toBe('failed');
    expect(deps.deleteToken).not.toHaveBeenCalled();
  });

  it('keeps the token on a network failure', async () => {
    const deps = actions({
      post: mock(async () => {
        throw new Error('Network Error');
      }),
    });

    expect(await createLogoutService(deps).revoke()).toBe('failed');
    expect(deps.deleteToken).not.toHaveBeenCalled();
  });

  it('reports a retryable failure when token deletion fails after revocation', async () => {
    const deps = actions({
      deleteToken: mock(async () => {
        throw new Error('SecureStore unavailable');
      }),
    });

    expect(await createLogoutService(deps).revoke()).toBe('failed');
  });

  it('skips the API when no token is stored', async () => {
    const deps = actions({ getToken: mock(async () => null) });

    expect(await createLogoutService(deps).revoke()).toBe('no-token');
    expect(deps.post).not.toHaveBeenCalled();
    expect(deps.deleteToken).not.toHaveBeenCalled();
  });

  it('shares one in-flight request across duplicate taps', async () => {
    let finish!: () => void;
    const post = mock(() => new Promise<void>((resolve) => {
      finish = resolve;
    }));
    const deps = actions({ post });
    const service = createLogoutService(deps);

    const first = service.revoke();
    const second = service.revoke();
    await Promise.resolve();

    expect(post).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);

    finish();
    expect(await first).toBe('revoked');
    expect(await second).toBe('revoked');

    const third = service.revoke();
    await Promise.resolve();
    expect(post).toHaveBeenCalledTimes(2);
    finish();
    expect(await third).toBe('revoked');
  });

  it('clears local data before revoking and deleting the token', async () => {
    const calls: string[] = [];
    const { actions: deps } = cleanupActions({
      cleanup: {
        run: mock(async () => {
          calls.push('cleanup');
          return 'cleared' as LogoutCleanupOutcome;
        }),
        release: mock(() => {}),
      },
      post: mock(async () => {
        calls.push('post');
        return {};
      }),
      deleteToken: mock(async () => {
        calls.push('delete');
      }),
    });

    expect(await createLogoutService(deps).revoke()).toBe('revoked');
    expect(calls).toEqual(['cleanup', 'post', 'delete']);
  });

  it('does not revoke when cleanup fails and re-opens local persistence', async () => {
    const release = mock((_userId: string) => {});
    const { actions: deps } = cleanupActions({
      cleanup: { run: mock(async () => 'failed' as LogoutCleanupOutcome), release },
    });

    expect(await createLogoutService(deps).revoke()).toBe('cleanup-failed');
    expect(deps.post).not.toHaveBeenCalled();
    expect(deps.deleteToken).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith('user-1');
  });

  it('treats a throwing cleanup as a failure without revoking', async () => {
    const release = mock((_userId: string) => {});
    const { actions: deps } = cleanupActions({
      cleanup: {
        run: mock(async () => {
          throw new Error('SecureStore unavailable');
        }),
        release,
      },
    });

    expect(await createLogoutService(deps).revoke()).toBe('cleanup-failed');
    expect(deps.post).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith('user-1');
  });

  it('re-opens persistence when auth logout fails after the clear', async () => {
    const calls: string[] = [];
    const release = mock((_userId: string) => {});
    const { actions: deps } = cleanupActions({
      cleanup: {
        run: mock(async () => {
          calls.push('cleanup');
          return 'cleared' as LogoutCleanupOutcome;
        }),
        release,
      },
      post: mock(async () => {
        throw new Error('Network Error');
      }),
    });

    expect(await createLogoutService(deps).revoke()).toBe('failed');
    expect(calls).toEqual(['cleanup']);
    expect(deps.deleteToken).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith('user-1');
  });

  it('shares one cleanup across duplicate logout taps', async () => {
    const gate = deferred();
    const run = mock(async () => {
      await gate.promise;
      return 'cleared' as LogoutCleanupOutcome;
    });
    const { actions: deps } = cleanupActions({ cleanup: { run, release: mock(() => {}) } });
    const service = createLogoutService(deps);

    const first = service.revoke();
    const second = service.revoke();
    await Promise.resolve();

    expect(run).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);

    gate.resolve();
    expect(await first).toBe('revoked');
    expect(await second).toBe('revoked');
  });

  it('captures the outgoing user id before an identity change during cleanup', async () => {
    const gate = deferred();
    let currentUserId: string | null = 'user-a';
    const run = mock(async (userId: string) => {
      await gate.promise;
      // Identity flips while cleanup is in flight; the service must not re-read
      // it and must clear only the captured user.
      currentUserId = 'user-b';
      expect(userId).toBe('user-a');
      return 'cleared' as LogoutCleanupOutcome;
    });
    const { actions: deps } = cleanupActions({
      getUserId: mock(() => currentUserId),
      cleanup: { run, release: mock(() => {}) },
    });

    const revoke = createLogoutService(deps).revoke();
    await Promise.resolve();
    gate.resolve();

    expect(await revoke).toBe('revoked');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('user-a');
  });

  it('still revokes when no authenticated user id is available', async () => {
    const run = mock(async () => 'cleared' as LogoutCleanupOutcome);
    const { actions: deps } = cleanupActions({
      getUserId: mock(() => null),
      cleanup: { run, release: mock(() => {}) },
    });

    expect(await createLogoutService(deps).revoke()).toBe('revoked');
    expect(run).not.toHaveBeenCalled();
    expect(deps.post).toHaveBeenCalledTimes(1);
    expect(deps.deleteToken).toHaveBeenCalledTimes(1);
  });

  it('stays blocked after a successful revoke until the next hydration', async () => {
    // Mirrors useProfileLogout: invalidate only after a clean revoke, and keep
    // the outgoing user blocked so a late write cannot recreate the snapshot.
    const calls: string[] = [];
    const release = mock((_userId: string) => {});
    const { actions: deps } = cleanupActions({
      cleanup: {
        run: mock(async () => {
          calls.push('cleanup');
          return 'cleared' as LogoutCleanupOutcome;
        }),
        release,
      },
      deleteToken: mock(async () => {
        calls.push('delete');
      }),
    });

    const result = await createLogoutService(deps).revoke();
    expect(result).toBe('revoked');
    if (result === 'revoked') calls.push('invalidate');

    expect(calls).toEqual(['cleanup', 'delete', 'invalidate']);
    expect(release).not.toHaveBeenCalled();
  });
});
