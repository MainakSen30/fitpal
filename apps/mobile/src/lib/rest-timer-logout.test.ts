/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import { loadRestTimerHydration } from './rest-timer-hydration';
import {
  createRestTimerLogoutCleanup,
  createRestTimerPersistence,
  endRestTimerLogout,
  isRestTimerLogoutBlocked,
} from './rest-timer-persistence';
import {
  REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
  createInMemoryRestTimerStorage,
  createRestTimerStorage,
  restTimerStorageKey,
  serializeRestTimerSnapshot,
  type RestTimerSnapshot,
  type RestTimerStorageLike,
} from './rest-timer-storage';
import {
  REST_TIMER_DEFAULT_SECONDS,
  createRestTimerState,
  startRestTimer,
  syncRestTimer,
} from './rest-timer';

const NOW = 1_700_000_000_000;

function baseSnapshot(overrides: Partial<RestTimerSnapshot> = {}): RestTimerSnapshot {
  return {
    schemaVersion: REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
    revision: 1,
    userId: 'logout-user',
    configuredDurationSeconds: REST_TIMER_DEFAULT_SECONDS,
    timer: { status: 'idle' },
    savedAt: NOW,
    ...overrides,
  };
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flushMicrotasks(turns = 10): Promise<void> {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

function setup() {
  const store = createInMemoryRestTimerStorage();
  const storage = createRestTimerStorage({ secureStore: store });
  const cleanup = createRestTimerLogoutCleanup({ storage });
  return { store, storage, cleanup };
}

function gatedStore(gateRevision: number) {
  const store = createInMemoryRestTimerStorage();
  const gate = deferred();
  let gated = false;
  const secureStore: RestTimerStorageLike = {
    async getItemAsync(key) {
      return store.getItemAsync(key);
    },
    async setItemAsync(key, value) {
      const parsed = JSON.parse(value) as RestTimerSnapshot;
      if (!gated && parsed.revision === gateRevision) {
        gated = true;
        await gate.promise;
      }
      return store.setItemAsync(key, value);
    },
    async deleteItemAsync(key) {
      return store.deleteItemAsync(key);
    },
  };
  return { store, secureStore, gate, isGated: () => gated };
}

describe('rest timer explicit-logout cleanup', () => {
  it('clears a running snapshot', async () => {
    const userId = 'logout-running';
    const { store, storage, cleanup } = setup();
    await storage.write(
      baseSnapshot({
        userId,
        revision: 3,
        timer: { status: 'running', durationMs: 90_000, deadline: NOW + 90_000 },
      }),
    );

    expect(await cleanup.clear(userId)).toEqual({ kind: 'cleared', revision: 4 });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it('clears a paused snapshot', async () => {
    const userId = 'logout-paused';
    const { store, storage, cleanup } = setup();
    await storage.write(
      baseSnapshot({
        userId,
        revision: 7,
        timer: { status: 'paused', durationMs: 90_000, remainingMs: 42_000 },
      }),
    );

    expect(await cleanup.clear(userId)).toEqual({ kind: 'cleared', revision: 8 });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it('clears a completed snapshot', async () => {
    const userId = 'logout-complete';
    const { store, storage, cleanup } = setup();
    await storage.write(
      baseSnapshot({
        userId,
        revision: 2,
        timer: { status: 'complete', durationMs: 90_000, completionFeedbackDelivered: true },
      }),
    );

    expect(await cleanup.clear(userId)).toEqual({ kind: 'cleared', revision: 3 });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it('allocates a revision strictly higher than every accepted write', async () => {
    const userId = 'logout-higher';
    const { storage, cleanup } = setup();
    await storage.write(baseSnapshot({ userId, revision: 1 }));
    await storage.write(baseSnapshot({ userId, revision: 2 }));
    await storage.write(baseSnapshot({ userId, revision: 3 }));

    const result = await cleanup.clear(userId);
    expect(result).toEqual({ kind: 'cleared', revision: 4 });
    cleanup.release(userId);
  });

  it('keeps a failed write revision consumed and rejects reusing it', async () => {
    const userId = 'logout-failed-write';
    const store = createInMemoryRestTimerStorage();
    let failRevision2 = true;
    const flakyStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        const parsed = JSON.parse(value) as RestTimerSnapshot;
        if (failRevision2 && parsed.revision === 2) {
          failRevision2 = false;
          throw new Error('write failed');
        }
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: flakyStore });
    await storage.write(baseSnapshot({ userId, revision: 1 }));
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed(userId, 1);

    const failed = await persistence.persist({
      userId,
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    expect(failed.kind).toBe('failed');
    if (failed.kind === 'failed') expect(failed.revision).toBe(2);
    expect(storage._getLatestKnownRevision(userId)).toBe(2);

    expect(
      await persistence.persist({
        userId,
        state: startRestTimer(90, NOW),
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 3 });
  });

  it('allocates a higher revision when logout follows a failed write', async () => {
    const userId = 'logout-after-failure';
    const store = createInMemoryRestTimerStorage();
    let failRevision2 = true;
    const flakyStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        const parsed = JSON.parse(value) as RestTimerSnapshot;
        if (failRevision2 && parsed.revision === 2) {
          failRevision2 = false;
          throw new Error('write failed');
        }
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: flakyStore });
    const cleanup = createRestTimerLogoutCleanup({ storage });
    await storage.write(baseSnapshot({ userId, revision: 1 }));
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed(userId, 1);
    const failed = await persistence.persist({
      userId,
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    expect(failed.kind).toBe('failed');

    const cleared = await cleanup.clear(userId);
    expect(cleared).toEqual({ kind: 'cleared', revision: 3 });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it('a queued write cannot resurrect the snapshot after clear', async () => {
    const userId = 'logout-queued-write';
    const { store, secureStore, gate, isGated } = gatedStore(11);
    const storage = createRestTimerStorage({ secureStore });
    const cleanup = createRestTimerLogoutCleanup({ storage });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed(userId, 10);

    const write = persistence.persist({
      userId,
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    await flushMicrotasks();
    expect(isGated()).toBe(true);

    const clear = cleanup.clear(userId);
    await flushMicrotasks();
    gate.resolve();

    expect(await write).toEqual({ kind: 'ok', revision: 11 });
    expect(await clear).toEqual({ kind: 'cleared', revision: 12 });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);

    // A stale writer below the clear revision cannot recreate it.
    const stale = await storage.write(baseSnapshot({ userId, revision: 11 }));
    expect(stale.kind).toBe('stale');
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it('a delayed completion cannot recreate the snapshot after logout', async () => {
    const userId = 'logout-delayed-completion';
    const { store, secureStore, gate, isGated } = gatedStore(6);
    const storage = createRestTimerStorage({ secureStore });
    const cleanup = createRestTimerLogoutCleanup({ storage });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed(userId, 5);
    const complete = syncRestTimer(startRestTimer(5, NOW), NOW + 5_000);

    const completionWrite = persistence.persist({
      userId,
      state: complete,
      configuredDurationSeconds: 90,
      completionFeedbackDelivered: true,
    });
    await flushMicrotasks();
    expect(isGated()).toBe(true);

    const clear = cleanup.clear(userId);
    await flushMicrotasks();
    gate.resolve();

    expect(await completionWrite).toEqual({ kind: 'ok', revision: 6 });
    expect(await clear).toEqual({ kind: 'cleared', revision: 7 });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);

    // Any completion/retry after the block is refused, so it stays cleared.
    expect(
      await persistence.persist({
        userId,
        state: complete,
        configuredDurationSeconds: 90,
        completionFeedbackDelivered: true,
      }),
    ).toEqual({ kind: 'skipped' });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it('a pending retryPersistence cannot recreate the snapshot after logout', async () => {
    const userId = 'logout-retry';
    const { store, storage, cleanup } = setup();
    await storage.write(baseSnapshot({ userId, revision: 4 }));
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed(userId, 4);

    expect(await cleanup.clear(userId)).toEqual({ kind: 'cleared', revision: 5 });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    expect(isRestTimerLogoutBlocked(userId)).toBe(true);

    expect(
      await persistence.persist({
        userId,
        state: createRestTimerState(),
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'skipped' });
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it('surfaces a failed clear instead of claiming success', async () => {
    const userId = 'logout-failed-clear';
    const store = createInMemoryRestTimerStorage();
    const failingStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync() {
        throw new Error('SecureStore unavailable');
      },
    };
    const storage = createRestTimerStorage({ secureStore: failingStore });
    const cleanup = createRestTimerLogoutCleanup({ storage });
    await storage.write(baseSnapshot({ userId, revision: 3 }));
    store.values.set(
      restTimerStorageKey(userId),
      serializeRestTimerSnapshot(baseSnapshot({ userId, revision: 3 })),
    );

    const result = await cleanup.clear(userId);
    expect(result.kind).toBe('failed');
    if (result.kind === 'failed') expect(result.reason).toBe('storage');
    expect(store.values.has(restTimerStorageKey(userId))).toBe(true);
    // Failure re-opens writes for the still-authenticated user.
    expect(isRestTimerLogoutBlocked(userId)).toBe(false);
  });

  it('retrying a failed cleanup uses a fresh higher revision', async () => {
    const userId = 'logout-retry-clear';
    const store = createInMemoryRestTimerStorage();
    let failDelete = true;
    const flakyStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        if (failDelete) {
          failDelete = false;
          throw new Error('SecureStore unavailable');
        }
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: flakyStore });
    const cleanup = createRestTimerLogoutCleanup({ storage });
    store.values.set(
      restTimerStorageKey(userId),
      serializeRestTimerSnapshot(baseSnapshot({ userId, revision: 3 })),
    );

    const first = await cleanup.clear(userId);
    expect(first.kind).toBe('failed');
    if (first.kind !== 'failed' || first.revision === undefined) {
      throw new Error('expected a failed clear with a revision');
    }
    expect(store.values.has(restTimerStorageKey(userId))).toBe(true);

    const second = await cleanup.clear(userId);
    expect(second.kind).toBe('cleared');
    if (second.kind !== 'cleared') throw new Error('expected cleared');
    expect(second.revision).toBeGreaterThan(first.revision);
    expect(store.values.has(restTimerStorageKey(userId))).toBe(false);
    cleanup.release(userId);
  });

  it("never clears another user's snapshot", async () => {
    const { store, storage, cleanup } = setup();
    await storage.write(baseSnapshot({ userId: 'logout-a', revision: 2 }));
    await storage.write(baseSnapshot({ userId: 'logout-b', revision: 2 }));

    expect(await cleanup.clear('logout-a')).toEqual({ kind: 'cleared', revision: 3 });
    expect(store.values.has(restTimerStorageKey('logout-a'))).toBe(false);
    expect(store.values.has(restTimerStorageKey('logout-b'))).toBe(true);
    const userB = await storage.read('logout-b');
    expect(userB.kind).toBe('ok');
    if (userB.kind === 'ok') expect(userB.snapshot.revision).toBe(2);
    cleanup.release('logout-a');
  });

  it('same-user re-login hydrates idle and writes above the clear revision', async () => {
    const userId = 'logout-relogin';
    const { store, storage, cleanup } = setup();
    await storage.write(
      baseSnapshot({
        userId,
        revision: 5,
        timer: { status: 'running', durationMs: 90_000, deadline: NOW + 90_000 },
      }),
    );
    expect(await cleanup.clear(userId)).toEqual({ kind: 'cleared', revision: 6 });

    // New session for the same user: the durable snapshot is gone, but the
    // controller floor carries the clear revision into hydration.
    const hydration = await loadRestTimerHydration({ storage, userId, now: () => NOW });
    if (!hydration || hydration.kind !== 'ready') throw new Error('expected ready');
    expect(hydration.source).toBe('missing');
    expect(hydration.state).toEqual(createRestTimerState());
    expect(hydration.configuredDurationSeconds).toBe(REST_TIMER_DEFAULT_SECONDS);
    expect(hydration.revision).toBe(6);

    endRestTimerLogout(userId);
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed(userId, hydration.revision);
    expect(
      await persistence.persist({
        userId,
        state: hydration.state,
        configuredDurationSeconds: hydration.configuredDurationSeconds,
      }),
    ).toEqual({ kind: 'ok', revision: 7 });

    const read = await storage.read(userId);
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.snapshot.revision).toBe(7);
      expect(read.snapshot.timer).toEqual({ status: 'idle' });
      expect(read.snapshot.configuredDurationSeconds).toBe(REST_TIMER_DEFAULT_SECONDS);
    }
    expect(store.values.has(restTimerStorageKey(userId))).toBe(true);
  });

  it('identity change without explicit logout preserves the previous snapshot', async () => {
    const { store, storage } = setup();
    await storage.write(baseSnapshot({ userId: 'logout-identity-a', revision: 2 }));

    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('logout-identity-b', null);
    expect(
      await persistence.persist({
        userId: 'logout-identity-b',
        state: startRestTimer(60, NOW),
        configuredDurationSeconds: 60,
      }),
    ).toEqual({ kind: 'ok', revision: 1 });

    const a = await storage.read('logout-identity-a');
    expect(a.kind).toBe('ok');
    if (a.kind === 'ok') expect(a.snapshot.revision).toBe(2);
    expect(store.values.has(restTimerStorageKey('logout-identity-a'))).toBe(true);
  });

  it('a missing user id causes no storage mutation', async () => {
    const userId = 'logout-existing';
    let deletes = 0;
    const store = createInMemoryRestTimerStorage();
    const countingStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        deletes += 1;
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: countingStore });
    const cleanup = createRestTimerLogoutCleanup({ storage });
    await storage.write(baseSnapshot({ userId, revision: 2 }));
    const before = store.values.get(restTimerStorageKey(userId));

    expect(await cleanup.clear(null)).toEqual({ kind: 'skipped' });
    expect(await cleanup.clear(undefined)).toEqual({ kind: 'skipped' });
    expect(await cleanup.clear('')).toEqual({ kind: 'skipped' });
    expect(await cleanup.clear('   ')).toEqual({ kind: 'skipped' });

    expect(deletes).toBe(0);
    expect(store.values.get(restTimerStorageKey(userId))).toBe(before);
  });

  it("a late old-session result cannot update the new user's state", async () => {
    const { store, secureStore, gate, isGated } = gatedStore(11);
    const storage = createRestTimerStorage({ secureStore });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });

    persistence.seed('logout-late-a', 10);
    const oldWrite = persistence.persist({
      userId: 'logout-late-a',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    await flushMicrotasks();
    expect(isGated()).toBe(true);

    persistence.seed('logout-late-b', null);
    expect(
      await persistence.persist({
        userId: 'logout-late-b',
        state: startRestTimer(60, NOW),
        configuredDurationSeconds: 60,
      }),
    ).toEqual({ kind: 'ok', revision: 1 });

    gate.resolve();
    expect(await oldWrite).toEqual({ kind: 'ok', revision: 11 });

    // The old result must not move user B's revision to 12.
    expect(
      await persistence.persist({
        userId: 'logout-late-b',
        state: createRestTimerState(),
        configuredDurationSeconds: 60,
      }),
    ).toEqual({ kind: 'ok', revision: 2 });

    const b = await storage.read('logout-late-b');
    expect(b.kind).toBe('ok');
    if (b.kind === 'ok') expect(b.snapshot.revision).toBe(2);
    expect(store.values.has(restTimerStorageKey('logout-late-a'))).toBe(true);
  });
});
