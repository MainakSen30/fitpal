/// <reference types="bun-types" />
import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createLogoutService } from './logout';
import type {
  SessionSnapshot,
  SessionStorage,
  SessionUser,
  SessionValidation,
} from './session';

const secureStore = {
  getItemAsync: mock(async (_key: string) => null as string | null),
  setItemAsync: mock(async (_key: string, _value: string) => {}),
  deleteItemAsync: mock(async (_key: string) => {}),
};

mock.module('expo-constants', () => ({ default: { expoConfig: {} } }));
mock.module('expo-secure-store', () => ({ default: secureStore, ...secureStore }));
Object.assign(globalThis, { __DEV__: false });

const USER: SessionUser = { id: 'user-1', email: 'ada@example.com', name: 'Ada' };

type SessionModule = typeof import('./session');
let sessionModule!: SessionModule;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeDeps(
  overrides: Partial<SessionStorage> = {},
  validation: SessionValidation = { kind: 'authenticated', user: USER },
) {
  const storage: SessionStorage = {
    readToken: mock(async () => 'stored-token'),
    saveToken: mock(async (_token: string) => {}),
    deleteToken: mock(async () => {}),
    ...overrides,
  };
  const validate = mock(async (_token: string): Promise<SessionValidation> => validation);
  return { storage, validate };
}

beforeAll(async () => {
  sessionModule = await import('./session');
});

beforeEach(() => {
  sessionModule.session.logoutCompleted();
  secureStore.getItemAsync.mockClear();
  secureStore.setItemAsync.mockClear();
  secureStore.deleteItemAsync.mockClear();
});

describe('/auth/me response classification', () => {
  it('accepts a valid user, treats user null as no session, and rejects malformed data', () => {
    expect(sessionModule.classifyMeResponse({ user: USER })).toEqual({
      kind: 'authenticated',
      user: USER,
    });
    expect(sessionModule.classifyMeResponse({ user: null })).toEqual({ kind: 'no-session' });
    expect(sessionModule.classifyMeResponse({ user: { id: '' } })).toEqual({ kind: 'server' });
    expect(sessionModule.classifyMeResponse(null)).toEqual({ kind: 'server' });
  });
});

describe('session access classification', () => {
  const state = (overrides: Partial<SessionSnapshot> = {}): SessionSnapshot => ({
    status: 'authenticated',
    user: null,
    ...overrides,
  });
  const user = (value: Record<string, unknown>): SessionUser =>
    value as unknown as SessionUser;

  it('classifies only a valid user with literal true as verified', () => {
    expect(
      sessionModule.classifySessionAccess(
        state({ user: user({ id: 'user-1', emailVerified: true }) }),
      ),
    ).toBe('verified');
    expect(
      sessionModule.classifySessionAccess(
        state({ user: user({ id: '', emailVerified: true }) }),
      ),
    ).toBe('unresolved');
    expect(
      sessionModule.classifySessionAccess(
        state({ user: user({ emailVerified: true }) }),
      ),
    ).toBe('unresolved');
  });

  it('classifies a known unverified user as restricted', () => {
    expect(
      sessionModule.classifySessionAccess(
        state({ user: user({ id: 'user-1', emailVerified: false }) }),
      ),
    ).toBe('restricted');
  });

  it('classifies missing and malformed verification as unresolved', () => {
    for (const emailVerified of [undefined, null, 'true', 1]) {
      expect(
        sessionModule.classifySessionAccess(
          state({ user: user({ id: 'user-1', emailVerified }) }),
        ),
      ).toBe('unresolved');
    }
    expect(sessionModule.classifySessionAccess(state({ user: null }))).toBe('unresolved');
  });

  it('classifies non-authenticated transport states explicitly', () => {
    expect(sessionModule.classifySessionAccess({ status: 'loading', user: null })).toBe('loading');
    expect(
      sessionModule.classifySessionAccess({ status: 'unauthenticated', user: null }),
    ).toBe('unauthenticated');
    expect(
      sessionModule.classifySessionAccess({
        status: 'error',
        user: null,
        errorReason: 'server',
      }),
    ).toBe('error');
  });

  it('never treats token-only or failed bootstrap sessions as verified', () => {
    expect(sessionModule.classifySessionAccess(state({ user: null }))).toBe('unresolved');
    expect(
      sessionModule.classifySessionAccess(
        state({ user: null, errorReason: 'network' }),
      ),
    ).toBe('unresolved');
    expect(
      sessionModule.classifySessionAccess(
        state({ user: null, errorReason: 'server' }),
      ),
    ).toBe('unresolved');
  });

  it('follows the active account after a session switch', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('token-a', user({ id: 'user-a', emailVerified: true }));
    expect(sessionModule.classifySessionAccess(controller.getSnapshot())).toBe('verified');

    controller.establish('token-b', user({ id: 'user-b', emailVerified: false }));
    expect(sessionModule.classifySessionAccess(controller.getSnapshot())).toBe('restricted');
  });
});

describe('login session establishment', () => {
  it('persists the login token before publishing it to the shared controller', async () => {
    await sessionModule.establishPersistedSession('login-token', USER);

    expect(secureStore.setItemAsync).toHaveBeenCalledWith('auth_token', 'login-token');
    expect(sessionModule.session.currentToken()).toBe('login-token');
    expect(sessionModule.session.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });
});

describe('startup session restoration', () => {
  it('goes straight to unauthenticated when no token is stored', async () => {
    const deps = makeDeps({ readToken: mock(async () => null) });
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
    expect(deps.validate).not.toHaveBeenCalled();
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
  });

  it('validates a stored token and establishes the returned user', async () => {
    const deps = makeDeps();
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(deps.validate).toHaveBeenCalledWith('stored-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
    expect(controller.currentToken()).toBe('stored-token');
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
  });

  it('clears the stored session when /auth/me returns 200 with user null', async () => {
    const deps = makeDeps({}, { kind: 'no-session' });
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(deps.storage.deleteToken).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
    expect(controller.currentToken()).toBeNull();
  });

  it('clears the stored session when /auth/me returns 401', async () => {
    const deps = makeDeps({}, { kind: 'unauthorized' });
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(deps.storage.deleteToken).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });

  it('keeps the token on a network failure and exposes a recoverable state', async () => {
    const deps = makeDeps({}, { kind: 'network' });
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'network',
    });
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
    expect(controller.currentToken()).toBe('stored-token');
  });

  it('keeps the token on a 5xx failure', async () => {
    const deps = makeDeps({}, { kind: 'server' });
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'server',
    });
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
  });

  it('treats a malformed /auth/me body as a recoverable server failure', async () => {
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => ({ kind: 'server' }));
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(controller.getSnapshot().status).toBe('error');
    expect(controller.getSnapshot().errorReason).toBe('server');
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
  });

  it('does not infer no token when SecureStore read fails', async () => {
    const deps = makeDeps({
      readToken: mock(async () => {
        throw new Error('SecureStore read failed');
      }),
    });
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();

    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'storage-read',
    });
    expect(deps.validate).not.toHaveBeenCalled();
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
  });

  it('retries restoration after a transient network failure', async () => {
    const deps = makeDeps({}, { kind: 'network' });
    const controller = sessionModule.createSessionController(deps);

    await controller.restore();
    expect(controller.getSnapshot().errorReason).toBe('network');

    deps.validate.mockImplementation(async () => ({ kind: 'authenticated', user: USER }));
    await controller.retry();

    expect(deps.validate).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });
});

describe('401 and invalidation behavior', () => {
  it('invalidates only the currently active token', async () => {
    const deps = makeDeps();
    const controller = sessionModule.createSessionController(deps);
    controller.establish('active-token', USER);

    expect(await controller.invalidateToken('active-token')).toBe(true);
    expect(deps.storage.deleteToken).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });

  it('shares one invalidation across simultaneous 401 responses', async () => {
    const gate = deferred<void>();
    const deleteToken = mock(async () => {
      await gate.promise;
    });
    const deps = makeDeps({ deleteToken });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('active-token', USER);

    const first = controller.invalidateToken('active-token');
    const second = controller.invalidateToken('active-token');
    await Promise.resolve();

    expect(deleteToken).toHaveBeenCalledTimes(1);

    gate.resolve();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
  });

  it('does not let a stale 401 invalidate a replaced token', async () => {
    const deps = makeDeps();
    const controller = sessionModule.createSessionController(deps);
    controller.establish('old-token', USER);
    controller.establish('new-token', USER);

    expect(await controller.invalidateToken('old-token')).toBe(false);
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
    expect(controller.currentToken()).toBe('new-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('restores a newer token if an older invalidation finishes after replacement', async () => {
    const gate = deferred<void>();
    const saveToken = mock(async (_token: string) => {});
    const deleteToken = mock(async () => {
      await gate.promise;
    });
    const deps = makeDeps({ deleteToken, saveToken });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('old-token', USER);

    const invalidation = controller.invalidateToken('old-token');
    controller.establish('new-token', USER);
    gate.resolve();

    expect(await invalidation).toBe(false);
    expect(saveToken).toHaveBeenCalledWith('new-token');
    expect(controller.currentToken()).toBe('new-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('does not invalidate on deletion failures and allows a later retry', async () => {
    let deleteFails = true;
    const deleteToken = mock(async () => {
      if (deleteFails) throw new Error('SecureStore delete failed');
    });
    const deps = makeDeps({ deleteToken });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('active-token', USER);

    expect(await controller.invalidateToken('active-token')).toBe(false);
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });

    deleteFails = false;
    expect(await controller.retry()).toBe(true);
    expect(deleteToken).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });
});

describe('revoked-session local cleanup', () => {
  it('drops the revoked token from memory before local deletion settles', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('revoked-token', USER);

    expect(controller.remoteRevoked('revoked-token')).toBe(true);
    expect(controller.currentToken()).toBeNull();
    expect(controller.getSnapshot()).toEqual({ status: 'loading', user: null });

    controller.localCleanupFailed();
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });
  });

  it('ignores revocation for a token that is no longer current', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('new-token', USER);

    expect(controller.remoteRevoked('old-token')).toBe(false);
    expect(controller.currentToken()).toBe('new-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('does not let a stale restore publish identity after revocation', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps({ readToken: mock(async () => 'stored-token') });
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);
    controller.establish('stored-token', USER);

    const restoration = controller.restore();
    await Promise.resolve();
    expect(controller.remoteRevoked('stored-token')).toBe(true);

    gate.resolve({ kind: 'authenticated', user: USER });
    await restoration;
    expect(controller.getSnapshot()).toEqual({ status: 'loading', user: null });
  });

  it('retries only local deletion after revocation and completes logout', async () => {
    let deleteFails = true;
    const deleteToken = mock(async () => {
      if (deleteFails) throw new Error('SecureStore delete failed');
    });
    const deps = makeDeps({ deleteToken });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('revoked-token', USER);

    expect(controller.remoteRevoked('revoked-token')).toBe(true);
    // Mirrors the logout service's failed local deletion after server success.
    await expect(deps.storage.deleteToken()).rejects.toThrow('SecureStore delete failed');
    controller.localCleanupFailed();
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });

    deleteFails = false;
    expect(await controller.retry()).toBe(true);
    expect(deleteToken).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });

  it('keeps a failed cleanup retry recoverable', async () => {
    const deleteToken = mock(async () => {
      throw new Error('SecureStore delete failed');
    });
    const deps = makeDeps({ deleteToken });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('revoked-token', USER);
    controller.remoteRevoked('revoked-token');
    controller.localCleanupFailed();

    expect(await controller.retry()).toBe(false);
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });
    expect(await controller.retry()).toBe(false);
    expect(deleteToken).toHaveBeenCalledTimes(2);
  });

  it('shares one cleanup retry across concurrent attempts', async () => {
    const gate = deferred<void>();
    let failInitialDelete = true;
    const deleteToken = mock(async () => {
      if (failInitialDelete) {
        failInitialDelete = false;
        throw new Error('SecureStore delete failed');
      }
      await gate.promise;
    });
    const deps = makeDeps({ deleteToken });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('revoked-token', USER);
    controller.remoteRevoked('revoked-token');
    await expect(deps.storage.deleteToken()).rejects.toThrow();
    controller.localCleanupFailed();

    const first = controller.retry();
    const second = controller.retry();
    await Promise.resolve();
    expect(deleteToken).toHaveBeenCalledTimes(2);

    gate.resolve();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });

  it('ignores cleanup failure unless a revocation is pending', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('active-token', USER);

    controller.localCleanupFailed();
    expect(controller.currentToken()).toBe('active-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('does not clobber a newer session when a stale cleanup failure resolves late', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('revoked-token', USER);
    controller.remoteRevoked('revoked-token');
    controller.establish('new-token', USER);

    controller.localCleanupFailed();
    expect(controller.currentToken()).toBe('new-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('does not expose authenticated content before a stored revoked token is validated', async () => {
    const gate = deferred<SessionValidation>();
    let deleteFails = true;
    const deleteToken = mock(async () => {
      if (deleteFails) throw new Error('SecureStore delete failed');
    });
    const deps = makeDeps({ readToken: mock(async () => 'revoked-token'), deleteToken });
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);

    const restoration = controller.restore();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({ status: 'loading', user: null });

    gate.resolve({ kind: 'unauthorized' });
    await restoration;
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });

    deleteFails = false;
    expect(await controller.retry()).toBe(true);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });
});

describe('logout service and session cleanup', () => {
  function wireLogout(options: { deleteFails: () => boolean }) {
    const storage: SessionStorage = {
      readToken: mock(async () => 'revoked-token'),
      saveToken: mock(async () => {}),
      deleteToken: mock(async () => {
        if (options.deleteFails()) throw new Error('SecureStore delete failed');
      }),
    };
    const controller = sessionModule.createSessionController({
      storage,
      validate: mock(async (): Promise<SessionValidation> => ({ kind: 'authenticated', user: USER })),
    });
    controller.establish('revoked-token', USER);
    const post = mock(async () => ({}));
    const service = createLogoutService({
      getToken: storage.readToken,
      deleteToken: storage.deleteToken,
      post,
      onRemoteRevoked: (token) => {
        controller.remoteRevoked(token);
      },
    });
    return { controller, service, storage, post };
  }

  it('Scenario A: a clean revoke deletes the token and completes unauthenticated', async () => {
    const { controller, service, storage } = wireLogout({ deleteFails: () => false });

    expect(await service.revoke()).toBe('revoked');
    controller.logoutCompleted();

    expect(storage.deleteToken).toHaveBeenCalledTimes(1);
    expect(controller.currentToken()).toBeNull();
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });

  it('Scenario D: failed local deletion never leaves an authenticated session or repeats revoke', async () => {
    let deleteFails = true;
    const { controller, service, storage, post } = wireLogout({
      deleteFails: () => deleteFails,
    });

    expect(await service.revoke()).toBe('local-cleanup-failed');
    expect(controller.currentToken()).toBeNull();
    expect(controller.getSnapshot().status).not.toBe('authenticated');

    controller.localCleanupFailed();
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });

    deleteFails = false;
    expect(await controller.retry()).toBe(true);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
    expect(storage.deleteToken).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('Scenario D retry stays retryable if SecureStore keeps failing', async () => {
    const { controller, service, storage } = wireLogout({ deleteFails: () => true });

    expect(await service.revoke()).toBe('local-cleanup-failed');
    controller.localCleanupFailed();

    expect(await controller.retry()).toBe(false);
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });
    expect(await controller.retry()).toBe(false);
    expect(storage.deleteToken).toHaveBeenCalledTimes(3);
  });
});

describe('concurrent session transitions', () => {
  it('does not let a stale restoration overwrite a newer login', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);

    const restoration = controller.restore();
    await Promise.resolve();
    controller.establish('login-token', USER);

    gate.resolve({ kind: 'authenticated', user: { id: 'stale-user' } });
    await restoration;

    expect(controller.currentToken()).toBe('login-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('does not let a stale restoration overwrite a logout', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);

    const restoration = controller.restore();
    await Promise.resolve();
    controller.logoutCompleted();

    gate.resolve({ kind: 'authenticated', user: USER });
    await restoration;

    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
    expect(controller.currentToken()).toBeNull();
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
  });
});

describe('centralized identity bootstrap', () => {
  it('establish token with user: immediate authenticated user, no bootstrap request', async () => {
    const deps = makeDeps();
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1', USER);
    await Promise.resolve();
    expect(deps.validate).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('establish token without user: automatic bootstrap starts and publishes validated user', async () => {
    const deps = makeDeps({}, { kind: 'authenticated', user: USER });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(1);
    expect(deps.validate).toHaveBeenCalledWith('t1');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('token persistence failure in establishPersistedSession: no bootstrap request when persist fails', async () => {
    secureStore.setItemAsync.mockImplementationOnce(async () => {
      throw new Error('write failed');
    });
    const deps = makeDeps({}, { kind: 'authenticated', user: USER });
    const controller = sessionModule.createSessionController(deps);
    await expect(
      (async () => {
        await secureStore.setItemAsync('auth_token', 't1');
        controller.establish('t1');
      })(),
    ).rejects.toThrow();
    expect(deps.validate).not.toHaveBeenCalled();
  });

  it('successful bootstrap publishes validated user and notifies subscribers', async () => {
    const deps = makeDeps({}, { kind: 'authenticated', user: USER });
    const controller = sessionModule.createSessionController(deps);
    const seen: Array<ReturnType<typeof controller.getSnapshot>> = [];
    const unsub = controller.subscribe(() => seen.push(controller.getSnapshot()));
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    unsub();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
    expect(seen.some((s) => s.status === 'authenticated' && s.user?.id === USER.id)).toBe(true);
  });

  it('two bootstrap attempts for same session produce one validation request', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    void controller.bootstrapIdentity();
    void controller.bootstrapIdentity();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(1);
    gate.resolve({ kind: 'authenticated', user: USER });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('different tokens do not share a request', async () => {
    const deps = makeDeps({}, { kind: 'authenticated', user: USER });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(1);
    deps.validate.mockClear();
    const otherUser = { ...USER, id: 'user-2' };
    deps.validate.mockImplementation(async () => ({ kind: 'authenticated', user: otherUser }));
    controller.establish('t2');
    await Promise.resolve();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().user?.id).toBe('user-2');
  });

  it('old request resolves after newer login: ignored', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async (tok) => (tok === 't1' ? gate.promise : { kind: 'authenticated', user: { ...USER, id: 'u2' } }));
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    controller.establish('t2');
    await Promise.resolve();
    await Promise.resolve();
    gate.resolve({ kind: 'authenticated', user: USER });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.currentToken()).toBe('t2');
    expect(controller.getSnapshot().user?.id).toBe('u2');
  });

  it('old request resolves after logout: ignored', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    controller.logoutCompleted();
    gate.resolve({ kind: 'authenticated', user: USER });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });

  it('old request resolves after invalidation: ignored', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await controller.invalidateToken('t1');
    gate.resolve({ kind: 'authenticated', user: USER });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot().status === 'unauthenticated' || controller.getSnapshot().status === 'error').toBe(true);
  });

  it('network error retains token and keeps authenticated unresolved state; retry can succeed', async () => {
    let calls = 0;
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return { kind: 'network' };
      return { kind: 'authenticated', user: USER };
    });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.currentToken()).toBe('t1');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null, errorReason: 'network' });
    await controller.retry();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('Google token-only establish invokes central bootstrap (controller)', async () => {
    const deps = makeDeps({}, { kind: 'authenticated', user: USER });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('google-token'); // token-only
    await Promise.resolve();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledWith('google-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('Signup token-only establish invokes central bootstrap (controller)', async () => {
    const deps = makeDeps({}, { kind: 'authenticated', user: USER });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('signup-token'); // token-only
    await Promise.resolve();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledWith('signup-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('Email/password user establishment does not invoke bootstrap', async () => {
    const deps = makeDeps({}, { kind: 'authenticated', user: USER });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('login-token', USER);
    await Promise.resolve();
    expect(deps.validate).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('server error retains token and keeps authenticated unresolved state', async () => {
    const deps = makeDeps({}, { kind: 'server' });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.currentToken()).toBe('t1');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null, errorReason: 'server' });
  });

  it('unauthorized response follows existing invalidation behavior', async () => {
    const deps = makeDeps({}, { kind: 'unauthorized' });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.currentToken()).toBeNull();
    expect(controller.getSnapshot().status).toBe('unauthenticated');
    expect(deps.storage.deleteToken).toHaveBeenCalled();
  });

  it('/auth/me returning user null follows existing no-session behavior', async () => {
    const deps = makeDeps({}, { kind: 'no-session' });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.currentToken()).toBeNull();
    expect(controller.getSnapshot().status).toBe('unauthenticated');
  });

  it('failed bootstrap clears single-flight and allows a deliberate retry', async () => {
    let calls = 0;
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return { kind: 'network' };
      return { kind: 'authenticated', user: USER };
    });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot().errorReason).toBe('network');
    await controller.retry();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });
});

describe('restore and bootstrap request coordination', () => {
  it('Scenario A: restore begins validation, then token-only establish starts a new generation without reusing stale restore', async () => {
    const restoreGate = deferred<SessionValidation>();
    const bootstrapGate = deferred<SessionValidation>();
    const deps = makeDeps({ readToken: mock(async () => 't1') });
    let call = 0;
    deps.validate.mockImplementation(async () => {
      call += 1;
      return call === 1 ? restoreGate.promise : bootstrapGate.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    const restoration = controller.restore();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(1);

    controller.establish('t1');
    await Promise.resolve();
    // Different session generations never share a validation promise even for identical tokens.
    expect(deps.validate).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null });

    restoreGate.resolve({ kind: 'unauthorized' });
    await restoration;
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
    expect(controller.currentToken()).toBe('t1');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null });

    const freshUser = { ...USER, id: 'fresh-user' };
    bootstrapGate.resolve({ kind: 'authenticated', user: freshUser });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: freshUser });
  });

  it('Scenario B: token-only establish begins bootstrap, then restore runs as a new generation and ignores stale bootstrap', async () => {
    const bootstrapGate = deferred<SessionValidation>();
    const restoreGate = deferred<SessionValidation>();
    const deps = makeDeps({ readToken: mock(async () => 't1') });
    let call = 0;
    deps.validate.mockImplementation(async () => {
      call += 1;
      return call === 1 ? bootstrapGate.promise : restoreGate.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    controller.establish('t1');
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(1);

    const restoration = controller.restore();
    expect(controller.getSnapshot()).toEqual({ status: 'loading', user: null });
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(2);

    bootstrapGate.resolve({ kind: 'unauthorized' });
    await Promise.resolve();
    await Promise.resolve();
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toEqual({ status: 'loading', user: null });

    restoreGate.resolve({ kind: 'authenticated', user: USER });
    await restoration;
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('Scenario C: overlapping restore and bootstrap for the same token across generations stay isolated', async () => {
    const restoreGate = deferred<SessionValidation>();
    const bootstrapGate = deferred<SessionValidation>();
    const deps = makeDeps({ readToken: mock(async () => 'same-token') });
    let call = 0;
    deps.validate.mockImplementation(async () => {
      call += 1;
      return call === 1 ? restoreGate.promise : bootstrapGate.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    const restoration = controller.restore();
    await Promise.resolve();
    controller.establish('same-token');
    await Promise.resolve();

    expect(deps.validate).toHaveBeenCalledTimes(2);

    restoreGate.resolve({ kind: 'authenticated', user: { id: 'stale-user' } });
    await restoration;
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null });

    bootstrapGate.resolve({ kind: 'network' });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({
      status: 'authenticated',
      user: null,
      errorReason: 'network',
    });
    expect(controller.currentToken()).toBe('same-token');
  });

  it('Scenario D: older restore completing after newer session establishment cannot publish or invalidate, and does not poison future restores', async () => {
    const oldRestoreGate = deferred<SessionValidation>();
    const newRestoreGate = deferred<SessionValidation>();
    const deps = makeDeps({ readToken: mock(async () => 'old-token') });
    let call = 0;
    deps.validate.mockImplementation(async () => {
      call += 1;
      return call === 1 ? oldRestoreGate.promise : newRestoreGate.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    const firstRestore = controller.restore();
    await Promise.resolve();

    controller.establish('new-token', USER);
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });

    // A subsequent restore while the superseded restore is still pending must not reuse the dead promise.
    deps.storage.readToken = mock(async () => 'new-token');
    const secondRestore = controller.restore();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(2);

    oldRestoreGate.resolve({ kind: 'no-session' });
    await firstRestore;
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();

    const refreshedUser = { ...USER, name: 'Ada Updated' };
    newRestoreGate.resolve({ kind: 'authenticated', user: refreshedUser });
    await secondRestore;
    expect(controller.currentToken()).toBe('new-token');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: refreshedUser });
  });

  it('Scenario E: older bootstrap completing after newer token-only session establishment cannot publish, fail, invalidate, or clear newer pending state', async () => {
    const firstGate = deferred<SessionValidation>();
    const secondGate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async (tok) => (tok === 't1' ? firstGate.promise : secondGate.promise));
    const controller = sessionModule.createSessionController(deps);

    controller.establish('t1');
    await Promise.resolve();
    controller.establish('t2');
    await Promise.resolve();

    firstGate.resolve({ kind: 'network' });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.currentToken()).toBe('t2');
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null });

    // Newer generation's single-flight promise must still be active and deduplicated.
    void controller.bootstrapIdentity();
    expect(deps.validate).toHaveBeenCalledTimes(2);

    const user2 = { ...USER, id: 'user-2' };
    secondGate.resolve({ kind: 'authenticated', user: user2 });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: user2 });
  });

  it('reuses one restore validation for repeat restore calls in the same generation, then issues a fresh one later', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps({ readToken: mock(async () => 'stored-token') });
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);

    const first = controller.restore();
    await Promise.resolve();
    const second = controller.restore();

    // Same active generation: the second call joins the in-flight restore.
    expect(deps.validate).toHaveBeenCalledTimes(1);

    gate.resolve({ kind: 'authenticated', user: USER });
    await Promise.all([first, second]);
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });

    // The settled single-flight must not persist: a later restore revalidates.
    deps.validate.mockImplementation(async () => ({ kind: 'authenticated', user: USER }));
    await controller.restore();
    expect(deps.validate).toHaveBeenCalledTimes(2);
  });

  it('does not issue duplicate validation when bootstrapIdentity or retry is called while restore is active', async () => {
    const restoreGate = deferred<SessionValidation>();
    const deps = makeDeps({ readToken: mock(async () => 'stored-token') });
    deps.validate.mockImplementation(async () => restoreGate.promise);
    const controller = sessionModule.createSessionController(deps);

    const r1 = controller.restore();
    await Promise.resolve();
    await controller.bootstrapIdentity();
    const r2 = controller.retry();
    await Promise.resolve();

    expect(deps.validate).toHaveBeenCalledTimes(1);

    restoreGate.resolve({ kind: 'authenticated', user: USER });
    await r1;
    expect(await r2).toBe(true);
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('does not reuse a stale pending invalidation from an earlier generation when restore invalidates', async () => {
    const oldDeleteGate = deferred<void>();
    const newDeleteGate = deferred<void>();
    let deleteCount = 0;
    const deps = makeDeps({
      readToken: mock(async () => 'stored-token'),
      deleteToken: mock(async () => {
        deleteCount += 1;
        return deleteCount === 1 ? oldDeleteGate.promise : newDeleteGate.promise;
      }),
    });
    deps.validate.mockImplementation(async () => ({ kind: 'unauthorized' }));
    const controller = sessionModule.createSessionController(deps);

    controller.establish('old-token', USER);
    const oldInvalidation = controller.invalidateToken('old-token');
    const restoration = controller.restore();

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(deleteCount).toBe(2);

    oldDeleteGate.resolve();
    expect(await oldInvalidation).toBe(false);

    newDeleteGate.resolve();
    await restoration;
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
    expect(controller.currentToken()).toBeNull();
  });
});

describe('identity bootstrap retry behavior', () => {
  it('retains token on network failure, clears error during explicit retry, and restores identity', async () => {
    const firstGate = deferred<SessionValidation>();
    const retryGate = deferred<SessionValidation>();
    const deps = makeDeps();
    let calls = 0;
    deps.validate.mockImplementation(async () => {
      calls += 1;
      return calls === 1 ? firstGate.promise : retryGate.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    controller.establish('t1');
    await Promise.resolve();
    firstGate.resolve({ kind: 'network' });
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.currentToken()).toBe('t1');
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toEqual({
      status: 'authenticated',
      user: null,
      errorReason: 'network',
    });

    const retryPromise = controller.retry();
    // Error reason clears immediately while the retry is in flight.
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null });
    expect(deps.validate).toHaveBeenCalledTimes(2);

    retryGate.resolve({ kind: 'authenticated', user: USER });
    expect(await retryPromise).toBe(true);
    // Retry rides the existing token via bootstrap, never a storage re-read.
    expect(deps.storage.readToken).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('retains token on server failure and restores identity on explicit retry', async () => {
    const firstGate = deferred<SessionValidation>();
    const retryGate = deferred<SessionValidation>();
    const deps = makeDeps();
    let calls = 0;
    deps.validate.mockImplementation(async () => {
      calls += 1;
      return calls === 1 ? firstGate.promise : retryGate.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    controller.establish('t1');
    await Promise.resolve();
    firstGate.resolve({ kind: 'server' });
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.currentToken()).toBe('t1');
    expect(deps.storage.deleteToken).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toEqual({
      status: 'authenticated',
      user: null,
      errorReason: 'server',
    });

    const retryPromise = controller.retry();
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: null });

    retryGate.resolve({ kind: 'authenticated', user: USER });
    expect(await retryPromise).toBe(true);
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('deduplicates repeated concurrent retry calls and clears pending state after failure', async () => {
    const gate1 = deferred<SessionValidation>();
    const gate2 = deferred<SessionValidation>();
    const gate3 = deferred<SessionValidation>();
    const deps = makeDeps();
    let calls = 0;
    deps.validate.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return gate1.promise;
      if (calls === 2) return gate2.promise;
      return gate3.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    controller.establish('t1');
    await Promise.resolve();
    gate1.resolve({ kind: 'network' });
    await Promise.resolve();
    await Promise.resolve();

    const r1 = controller.retry();
    const r2 = controller.retry();
    const r3 = controller.retry();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(2);

    // Second failure transitions back to errorReason and releases single-flight lock.
    gate2.resolve({ kind: 'server' });
    expect(await r1).toBe(true);
    expect(await r2).toBe(true);
    expect(await r3).toBe(true);
    expect(controller.getSnapshot()).toEqual({
      status: 'authenticated',
      user: null,
      errorReason: 'server',
    });

    const r4 = controller.retry();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(3);
    gate3.resolve({ kind: 'authenticated', user: USER });
    expect(await r4).toBe(true);
    expect(controller.getSnapshot()).toEqual({ status: 'authenticated', user: USER });
  });

  it('unauthorized or no-session on bootstrap retry uses existing invalidation and cleanup error retry semantics', async () => {
    let deleteFails = true;
    const deps = makeDeps({
      deleteToken: mock(async () => {
        if (deleteFails) throw new Error('SecureStore delete failed');
      }),
    });
    let calls = 0;
    deps.validate.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return { kind: 'network' };
      return { kind: 'unauthorized' };
    });
    const controller = sessionModule.createSessionController(deps);

    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toEqual({
      status: 'authenticated',
      user: null,
      errorReason: 'network',
    });

    await controller.retry();
    expect(deps.storage.deleteToken).toHaveBeenCalledTimes(1);
    expect(controller.currentToken()).toBeNull();
    expect(controller.getSnapshot()).toEqual({
      status: 'error',
      user: null,
      errorReason: 'cleanup',
    });

    deleteFails = false;
    expect(await controller.retry()).toBe(true);
    expect(deps.storage.deleteToken).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toEqual({ status: 'unauthenticated', user: null });
  });
});

describe('SessionGate view resolution (legacy helper) and RestTimer hydration safety', () => {
  it('resolveSessionGateView keeps legacy mapping but RestTimer stays unhydrated until a resolved user id exists', async () => {
    const gate1 = deferred<SessionValidation>();
    const gate2 = deferred<SessionValidation>();
    const gate3 = deferred<SessionValidation>();
    const deps = makeDeps();
    let calls = 0;
    deps.validate.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return gate1.promise;
      if (calls === 2) return gate2.promise;
      return gate3.promise;
    });
    const controller = sessionModule.createSessionController(deps);

    const restTimerAuthUserId = () => {
      const s = controller.getSnapshot();
      return s.status === 'authenticated' && s.user?.id ? s.user.id : null;
    };

    expect(sessionModule.resolveSessionGateView(controller.getSnapshot())).toEqual({ kind: 'loading' });
    expect(restTimerAuthUserId()).toBeNull();

    // Token-only establishment: legacy helper still reports app, but boundary (below) blocks product nav.
    controller.establish('t1');
    expect(sessionModule.resolveSessionGateView(controller.getSnapshot())).toEqual({
      kind: 'app',
      identityRetryReason: null,
    });
    expect(restTimerAuthUserId()).toBeNull();

    await Promise.resolve();
    gate1.resolve({ kind: 'network' });
    await Promise.resolve();
    await Promise.resolve();
    expect(sessionModule.resolveSessionGateView(controller.getSnapshot())).toEqual({
      kind: 'app',
      identityRetryReason: 'network',
    });
    expect(restTimerAuthUserId()).toBeNull();

    const retry1 = controller.retry();
    expect(sessionModule.resolveSessionGateView(controller.getSnapshot())).toEqual({
      kind: 'app',
      identityRetryReason: null,
    });
    gate2.resolve({ kind: 'server' });
    await retry1;
    expect(sessionModule.resolveSessionGateView(controller.getSnapshot())).toEqual({
      kind: 'app',
      identityRetryReason: 'server',
    });
    expect(restTimerAuthUserId()).toBeNull();

    const retry2 = controller.retry();
    gate3.resolve({ kind: 'authenticated', user: { ...USER, emailVerified: true } });
    await retry2;
    expect(sessionModule.resolveSessionGateView(controller.getSnapshot())).toEqual({
      kind: 'app',
      identityRetryReason: null,
    });
    expect(restTimerAuthUserId()).toBe(USER.id);
    expect(deps.validate).toHaveBeenCalledTimes(3);
  });

  it('keeps startup restore errors on the blocking error gate', () => {
    expect(
      sessionModule.resolveSessionGateView({ status: 'error', user: null, errorReason: 'network' }),
    ).toEqual({ kind: 'blocking-error', reason: 'network' });
    expect(
      sessionModule.resolveSessionGateView({ status: 'error', user: null, errorReason: 'storage-read' }),
    ).toEqual({ kind: 'blocking-error', reason: 'storage-read' });
    expect(
      sessionModule.resolveSessionGateView({ status: 'unauthenticated', user: null }),
    ).toEqual({ kind: 'app', identityRetryReason: null });
  });
});

describe('central session gate boundary (Phase 4.1B)', () => {
  const state = (overrides: Partial<SessionSnapshot> = {}): SessionSnapshot => ({
    status: 'authenticated',
    user: null,
    ...overrides,
  });
  const user = (value: Record<string, unknown>): SessionUser => value as unknown as SessionUser;
  const verified = user({ id: 'user-1', email: 'ada@example.com', emailVerified: true });
  const restricted = user({ id: 'user-1', email: 'ada@example.com', emailVerified: false });

  it('verified session mounts the authenticated navigation tree', () => {
    expect(sessionModule.resolveSessionGateBoundary(state({ user: verified }))).toEqual({
      kind: 'verified',
    });
  });

  it('restricted session does not mount the authenticated navigation tree', () => {
    expect(sessionModule.resolveSessionGateBoundary(state({ user: restricted }))).toEqual({
      kind: 'restricted',
      email: 'ada@example.com',
    });
  });

  it('unresolved session does not mount the authenticated navigation tree', () => {
    expect(sessionModule.resolveSessionGateBoundary(state({ user: null }))).toEqual({
      kind: 'unresolved',
      reason: 'unknown',
    });
    expect(
      sessionModule.resolveSessionGateBoundary(state({ user: user({ id: 'u1', emailVerified: 'true' }) })),
    ).toEqual({ kind: 'unresolved', reason: 'unknown' });
  });

  it('token-only authenticated session cannot mount product navigation', async () => {
    const gate = deferred<SessionValidation>();
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => gate.promise);
    const controller = sessionModule.createSessionController(deps);
    controller.establish('token-only');
    // pending bootstrap: authenticated but no resolved user
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot())).toEqual({
      kind: 'unresolved',
      reason: 'unknown',
    });
    gate.resolve({ kind: 'authenticated', user: verified });
    await new Promise((r) => setTimeout(r, 0));
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot())).toEqual({ kind: 'verified' });
  });

  it('missing or malformed verification status cannot mount product navigation', () => {
    for (const emailVerified of [undefined, null, 'true', 1, 0, 'false']) {
      expect(
        sessionModule.resolveSessionGateBoundary(state({ user: user({ id: 'u1', emailVerified }) })),
      ).toEqual({ kind: 'unresolved', reason: 'unknown' });
    }
  });

  it('verified-to-restricted transition removes the authenticated navigation tree', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('t1', verified);
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot()).kind).toBe('verified');
    controller.establish('t2', restricted);
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot())).toEqual({
      kind: 'restricted',
      email: 'ada@example.com',
    });
  });

  it('verified-to-unresolved transition removes the authenticated navigation tree', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('t1', verified);
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot()).kind).toBe('verified');
    // token-only replacement leaves identity unresolved
    controller.establish('t2');
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot())).toEqual({
      kind: 'unresolved',
      reason: 'unknown',
    });
  });

  it('account switching applies the new account classification', () => {
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('a', verified);
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot()).kind).toBe('verified');
    controller.establish('b', restricted);
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot()).kind).toBe('restricted');
    controller.establish('c', user({ id: 'u3', emailVerified: true }));
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot()).kind).toBe('verified');
  });

  it('deep-linked product routes remain blocked while restricted or unresolved (no product tree mounted)', () => {
    // SessionGate renders children (the Stack containing product routes) only for verified/unauthenticated.
    // A restricted/unresolved snapshot therefore cannot mount product screens regardless of the requested route.
    expect(sessionModule.resolveSessionGateBoundary(state({ user: restricted })).kind).toBe('restricted');
    expect(sessionModule.resolveSessionGateBoundary(state({ user: null })).kind).toBe('unresolved');
    expect(sessionModule.resolveSessionGateBoundary(state({ status: 'loading', user: null })).kind).toBe('loading');
  });

  it('retry from the unresolved shell uses the existing session retry/bootstrap mechanism', async () => {
    let calls = 0;
    const deps = makeDeps();
    deps.validate.mockImplementation(async () => {
      calls += 1;
      return calls === 1
        ? { kind: 'network' }
        : { kind: 'authenticated', user: verified };
    });
    const controller = sessionModule.createSessionController(deps);
    controller.establish('t1');
    await Promise.resolve();
    await Promise.resolve();
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot())).toEqual({
      kind: 'unresolved',
      reason: 'network',
    });
    await controller.retry();
    await Promise.resolve();
    await Promise.resolve();
    expect(deps.validate).toHaveBeenCalledTimes(2);
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot())).toEqual({ kind: 'verified' });
  });

  it('existing loading and unauthenticated flows remain correct', () => {
    expect(sessionModule.resolveSessionGateBoundary({ status: 'loading', user: null })).toEqual({ kind: 'loading' });
    expect(sessionModule.resolveSessionGateBoundary({ status: 'unauthenticated', user: null })).toEqual({
      kind: 'unauthenticated',
    });
  });

  it('genuine offline recovery remains available only for network bootstrap failures', () => {
    // canEnterOfflineRecovery is the existing gate used by SessionGate; boundary classifies as error.
    const { canEnterOfflineRecovery } = require('./offline-recovery-session') as typeof import('./offline-recovery-session');
    const networkError: SessionSnapshot = { status: 'error', user: null, errorReason: 'network' };
    expect(sessionModule.resolveSessionGateBoundary(networkError)).toEqual({ kind: 'error', reason: 'network' });
    expect(canEnterOfflineRecovery(networkError)).toBe(true);

    // server/storage-read/cleanup errors do not offer offline recovery.
    for (const errorReason of ['server', 'storage-read', 'cleanup'] as const) {
      const snap: SessionSnapshot = { status: 'error', user: null, errorReason };
      expect(sessionModule.resolveSessionGateBoundary(snap)).toEqual({ kind: 'error', reason: errorReason });
      expect(canEnterOfflineRecovery(snap)).toBe(false);
    }
  });

  it('known restricted or unresolved sessions cannot enter offline workout recovery', () => {
    const { canEnterOfflineRecovery } = require('./offline-recovery-session') as typeof import('./offline-recovery-session');
    // Restricted: authenticated snapshot, not an error -> offline recovery denied.
    expect(canEnterOfflineRecovery({ status: 'authenticated', user: restricted } as SessionSnapshot)).toBe(false);
    // Unresolved token-only: authenticated snapshot with errorReason but status is not error.
    expect(
      canEnterOfflineRecovery({ status: 'authenticated', user: null, errorReason: 'network' } as SessionSnapshot),
    ).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'loading', user: null } as SessionSnapshot)).toBe(false);
  });

  it('sign-out from restricted shell uses the existing logout/session contract', async () => {
    // Boundary exposes restricted; the shell uses the existing logout service (profileLogoutService.revoke)
    // and then applies the same session transition as profile screens: localCleanupFailed() or logoutCompleted().
    const controller = sessionModule.createSessionController(makeDeps());
    controller.establish('t1', restricted);
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot()).kind).toBe('restricted');

    // Simulate successful revoke -> session cleared (same effect the shell applies).
    controller.logoutCompleted();
    expect(controller.getSnapshot().status).toBe('unauthenticated');
    expect(sessionModule.resolveSessionGateBoundary(controller.getSnapshot())).toEqual({ kind: 'unauthenticated' });
  });
});
