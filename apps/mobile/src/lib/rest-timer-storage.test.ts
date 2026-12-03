/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
  createInMemoryRestTimerStorage,
  createRestTimerStorage,
  parseRestTimerSnapshot,
  restTimerStorageKey,
  restTimerStateToPersistedTimer,
  serializeRestTimerSnapshot,
  type RestTimerSnapshot,
  type RestTimerStorageLike,
  validateRestTimerSnapshot,
} from './rest-timer-storage';
import { REST_TIMER_DEFAULT_SECONDS } from './rest-timer';

function baseSnapshot(overrides: Partial<RestTimerSnapshot> = {}): RestTimerSnapshot {
  return {
    schemaVersion: REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
    revision: 1,
    userId: 'user-1',
    configuredDurationSeconds: REST_TIMER_DEFAULT_SECONDS,
    timer: { status: 'idle' },
    savedAt: 1_700_000_000_000,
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

async function flushMicrotasks(turns = 5): Promise<void> {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

describe('restTimerStorageKey', () => {
  it('scopes by user and encodes safely', () => {
    expect(restTimerStorageKey('user-1')).toBe('fitpal.rest-timer.v1.user-1');
    expect(restTimerStorageKey('a/b c')).toBe('fitpal.rest-timer.v1.a%2Fb%20c');
  });

  it('rejects empty user id', () => {
    expect(() => restTimerStorageKey('')).toThrow();
    expect(() => restTimerStorageKey('   ')).toThrow();
  });
});

describe('validateRestTimerSnapshot', () => {
  it('accepts valid running snapshot', () => {
    const snap = baseSnapshot({
      timer: {
        status: 'running',
        durationMs: 90_000,
        deadline: 1_700_000_090_000,
        context: { exerciseName: 'Squat', setNumber: 2 },
      },
    });
    expect(validateRestTimerSnapshot(snap, 'user-1').ok).toBe(true);
  });

  it('accepts valid paused snapshot', () => {
    const snap = baseSnapshot({ timer: { status: 'paused', durationMs: 90_000, remainingMs: 30_000 } });
    expect(validateRestTimerSnapshot(snap, 'user-1').ok).toBe(true);
  });

  it('accepts valid complete snapshot with feedback state', () => {
    const snap = baseSnapshot({
      timer: { status: 'complete', durationMs: 90_000, completionFeedbackDelivered: false },
    });
    expect(validateRestTimerSnapshot(snap, 'user-1').ok).toBe(true);
  });

  it('accepts valid idle snapshot with configured duration', () => {
    expect(validateRestTimerSnapshot(baseSnapshot({ configuredDurationSeconds: 120 }), 'user-1').ok).toBe(
      true,
    );
  });

  it('rejects invalid schema version', () => {
    expect(validateRestTimerSnapshot({ ...baseSnapshot(), schemaVersion: 0 }, 'user-1').ok).toBe(false);
  });

  it('rejects unsupported future schema version', () => {
    const res = validateRestTimerSnapshot({ ...baseSnapshot(), schemaVersion: 2 }, 'user-1');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('unsupported-schema');
  });

  it('rejects user mismatch', () => {
    const res = validateRestTimerSnapshot(baseSnapshot(), 'user-2');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('user-mismatch');
  });

  it('rejects invalid duration', () => {
    expect(validateRestTimerSnapshot(baseSnapshot({ configuredDurationSeconds: 4 }), 'user-1').ok).toBe(
      false,
    );
  });

  it('rejects invalid paused remaining', () => {
    expect(
      validateRestTimerSnapshot(
        baseSnapshot({ timer: { status: 'paused', durationMs: 90_000, remainingMs: 100_000 } }),
        'user-1',
      ).ok,
    ).toBe(false);
  });

  it('rejects invalid running deadline type', () => {
    expect(
      validateRestTimerSnapshot(
        baseSnapshot({ timer: { status: 'running', durationMs: 90_000, deadline: Number.NaN } }),
        'user-1',
      ).ok,
    ).toBe(false);
  });

  it('rejects invalid context', () => {
    expect(
      validateRestTimerSnapshot(
        baseSnapshot({
          timer: { status: 'running', durationMs: 90_000, deadline: 1, context: { setNumber: -1 } },
        }),
        'user-1',
      ).ok,
    ).toBe(false);
  });

  it('rejects invalid revision', () => {
    expect(validateRestTimerSnapshot(baseSnapshot({ revision: 0 }), 'user-1').ok).toBe(false);
  });

  it('rejects malformed shape', () => {
    expect(validateRestTimerSnapshot(null, 'user-1').ok).toBe(false);
    expect(validateRestTimerSnapshot({}, 'user-1').ok).toBe(false);
  });
});

describe('serialize/parse', () => {
  it('round-trips valid snapshot', () => {
    const snap = baseSnapshot({
      timer: {
        status: 'complete',
        durationMs: 45_000,
        completionFeedbackDelivered: true,
        context: { exerciseName: 'Bench' },
      },
    });
    const parsed = parseRestTimerSnapshot(serializeRestTimerSnapshot(snap), 'user-1');
    expect(parsed.kind).toBe('ok');
    if (parsed.kind === 'ok') expect(parsed.snapshot.timer.status).toBe('complete');
  });

  it('returns missing for null', () => {
    expect(parseRestTimerSnapshot(null, 'user-1').kind).toBe('missing');
  });

  it('returns corrupted for invalid json', () => {
    const res = parseRestTimerSnapshot('{bad', 'user-1');
    expect(res.kind).toBe('invalid');
    if (res.kind === 'invalid') expect(res.reason).toBe('corrupted');
  });
});

describe('restTimerStateToPersistedTimer', () => {
  it('maps states', () => {
    expect(restTimerStateToPersistedTimer({ status: 'idle' }, false)).toEqual({ status: 'idle' });
    expect(restTimerStateToPersistedTimer({ status: 'complete', durationMs: 90_000 }, true)).toEqual({
      status: 'complete',
      durationMs: 90_000,
      completionFeedbackDelivered: true,
    });
  });
});

describe('createRestTimerStorage', () => {
  it('missing returns missing', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    expect((await storage.read('user-1')).kind).toBe('missing');
  });

  it('writes and reads back', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    expect((await storage.write(baseSnapshot({ revision: 1 }))).kind).toBe('ok');
    const r = await storage.read('user-1');
    expect(r.kind).toBe('ok');
  });

  it('clears user snapshot', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    await storage.write(baseSnapshot({ revision: 1 }));
    expect((await storage.clear('user-1', 2)).kind).toBe('ok');
    expect((await storage.read('user-1')).kind).toBe('missing');
  });

  it('isolates different users', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    await storage.write(baseSnapshot({ revision: 1, userId: 'user-1' }));
    await storage.write(
      baseSnapshot({
        revision: 1,
        userId: 'user-2',
        timer: { status: 'paused', durationMs: 60_000, remainingMs: 10_000 },
      }),
    );
    const r1 = await storage.read('user-1');
    const r2 = await storage.read('user-2');
    expect(r1.kind).toBe('ok');
    expect(r2.kind).toBe('ok');
    if (r1.kind === 'ok') expect(r1.snapshot.timer.status).toBe('idle');
    if (r2.kind === 'ok') expect(r2.snapshot.timer.status).toBe('paused');
  });

  it('reports corrupted snapshot as invalid and deletes it safely', async () => {
    const store = createInMemoryRestTimerStorage();
    store.values.set(restTimerStorageKey('user-1'), '{bad json');
    const storage = createRestTimerStorage({ secureStore: store });
    const r = await storage.read('user-1');
    expect(r.kind).toBe('invalid');
    if (r.kind === 'invalid') expect(r.reason).toBe('corrupted');
    expect(store.values.has(restTimerStorageKey('user-1'))).toBe(false);
  });

  it('unsupported future schema read is non-destructive', async () => {
    const store = createInMemoryRestTimerStorage();
    const raw = JSON.stringify({ ...baseSnapshot(), schemaVersion: 2 });
    store.values.set(restTimerStorageKey('user-1'), raw);
    const storage = createRestTimerStorage({ secureStore: store });
    const r = await storage.read('user-1');
    expect(r.kind).toBe('invalid');
    if (r.kind === 'invalid') expect(r.reason).toBe('unsupported-schema');
    expect(store.values.get(restTimerStorageKey('user-1'))).toBe(raw);
  });

  it('sequential writes keep newest revision', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    await storage.write(baseSnapshot({ revision: 1, timer: { status: 'idle' } }));
    await storage.write(
      baseSnapshot({ revision: 2, timer: { status: 'running', durationMs: 90_000, deadline: 5 } }),
    );
    const r = await storage.read('user-1');
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.snapshot.revision).toBe(2);
  });

  it('concurrent writes cannot leave older revision as final value', async () => {
    const store = createInMemoryRestTimerStorage();
    const storage = createRestTimerStorage({ secureStore: store });
    await Promise.all([
      storage.write(baseSnapshot({ revision: 1, timer: { status: 'idle' } })),
      storage.write(
        baseSnapshot({ revision: 2, timer: { status: 'running', durationMs: 90_000, deadline: 10 } }),
      ),
    ]);
    const r = await storage.read('user-1');
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.snapshot.revision).toBe(2);
  });

  it('rejects stale write after restart when disk has newer revision', async () => {
    const store = createInMemoryRestTimerStorage();
    const first = createRestTimerStorage({ secureStore: store });
    await first.write(baseSnapshot({ revision: 5, timer: { status: 'idle' } }));

    const restarted = createRestTimerStorage({ secureStore: store });
    const stale = await restarted.write(
      baseSnapshot({ revision: 1, timer: { status: 'running', durationMs: 90_000, deadline: 10 } }),
    );
    expect(stale.kind).toBe('stale');
    if (stale.kind === 'stale') expect(stale.latestKnownRevision).toBe(5);

    const r = await restarted.read('user-1');
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.snapshot.revision).toBe(5);
  });

  it('rejects stale clear after restart when disk has newer revision', async () => {
    const store = createInMemoryRestTimerStorage();
    const first = createRestTimerStorage({ secureStore: store });
    await first.write(baseSnapshot({ revision: 5 }));

    const restarted = createRestTimerStorage({ secureStore: store });
    const stale = await restarted.clear('user-1', 1);
    expect(stale.kind).toBe('stale');
    if (stale.kind === 'stale') expect(stale.latestKnownRevision).toBe(5);

    const r = await restarted.read('user-1');
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.snapshot.revision).toBe(5);
  });

  it('does not overwrite unsupported future schema on fresh controller write', async () => {
    const store = createInMemoryRestTimerStorage();
    const raw = JSON.stringify({ ...baseSnapshot({ revision: 100 }), schemaVersion: 2 });
    store.values.set(restTimerStorageKey('user-1'), raw);
    const storage = createRestTimerStorage({ secureStore: store });
    const res = await storage.write(baseSnapshot({ revision: 1 }));
    expect(res.kind).toBe('invalid');
    if (res.kind === 'invalid') expect(res.reason).toBe('unsupported-schema');
    expect(store.values.get(restTimerStorageKey('user-1'))).toBe(raw);
  });

  it('does not delete unsupported future schema on fresh controller clear', async () => {
    const store = createInMemoryRestTimerStorage();
    const raw = JSON.stringify({ ...baseSnapshot({ revision: 100 }), schemaVersion: 2 });
    store.values.set(restTimerStorageKey('user-1'), raw);
    const storage = createRestTimerStorage({ secureStore: store });
    const res = await storage.clear('user-1', 1);
    expect(res.kind).toBe('invalid');
    if (res.kind === 'invalid') expect(res.reason).toBe('unsupported-schema');
    expect(store.values.get(restTimerStorageKey('user-1'))).toBe(raw);
  });

  it('queued write-clear-write preserves newest write', async () => {
    const store = createInMemoryRestTimerStorage();
    const gate = deferred<void>();
    let gated = false;
    const gatedStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        const parsed = JSON.parse(value) as RestTimerSnapshot;
        if (!gated && parsed.revision === 10) {
          gated = true;
          await gate.promise;
        }
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: gatedStore });

    const w10 = storage.write(
      baseSnapshot({ revision: 10, timer: { status: 'running', durationMs: 90_000, deadline: 10 } }),
    );
    await flushMicrotasks();
    const c11 = storage.clear('user-1', 11);
    const w12 = storage.write(
      baseSnapshot({ revision: 12, timer: { status: 'paused', durationMs: 90_000, remainingMs: 20_000 } }),
    );
    await flushMicrotasks();

    gate.resolve();
    await Promise.all([w10, c11, w12]);

    const r = await storage.read('user-1');
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') {
      expect(r.snapshot.revision).toBe(12);
      expect(r.snapshot.timer.status).toBe('paused');
    }
  });

  it('clear followed by no write leaves snapshot missing and stale write cannot resurrect', async () => {
    const store = createInMemoryRestTimerStorage();
    const gate = deferred<void>();
    let gated = false;
    const gatedStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        const parsed = JSON.parse(value) as RestTimerSnapshot;
        if (!gated && parsed.revision === 10) {
          gated = true;
          await gate.promise;
        }
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: gatedStore });

    const w10 = storage.write(baseSnapshot({ revision: 10 }));
    await flushMicrotasks();
    const c11 = storage.clear('user-1', 11);
    await flushMicrotasks();
    gate.resolve();
    await Promise.all([w10, c11]);
    expect((await storage.read('user-1')).kind).toBe('missing');

    const stale = await storage.write(baseSnapshot({ revision: 9 }));
    expect(stale.kind).toBe('stale');
    expect((await storage.read('user-1')).kind).toBe('missing');
  });

  it('treats equal revision as stale/conflict for writes', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    expect((await storage.write(baseSnapshot({ revision: 2 }))).kind).toBe('ok');
    const second = await storage.write(
      baseSnapshot({ revision: 2, timer: { status: 'running', durationMs: 90_000, deadline: 1 } }),
    );
    expect(second.kind).toBe('stale');
    if (second.kind === 'stale') expect(second.latestKnownRevision).toBe(2);
    const r = await storage.read('user-1');
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.snapshot.timer.status).toBe('idle');
  });

  it('treats equal revision as stale/conflict for clear after write', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    await storage.write(baseSnapshot({ revision: 2 }));
    const c = await storage.clear('user-1', 2);
    expect(c.kind).toBe('stale');
    if (c.kind === 'stale') expect(c.latestKnownRevision).toBe(2);
    expect((await storage.read('user-1')).kind).toBe('ok');
  });

  it('invalid snapshot cleanup does not delete newer valid snapshot', async () => {
    const store = createInMemoryRestTimerStorage();
    store.values.set(restTimerStorageKey('user-1'), '{bad json');
    const gate = deferred<void>();
    let deleteCalls = 0;
    const racingStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        deleteCalls += 1;
        if (deleteCalls === 1) await gate.promise;
        return store.deleteItemAsync(key);
      },
    };

    const reader = createRestTimerStorage({ secureStore: racingStore });
    const writer = createRestTimerStorage({ secureStore: store });

    const readPromise = reader.read('user-1');
    await flushMicrotasks();

    const writePromise = writer.write(
      baseSnapshot({ revision: 2, timer: { status: 'running', durationMs: 90_000, deadline: 123 } }),
    );
    let writeSettled = false;
    void writePromise.then(() => {
      writeSettled = true;
    });
    await flushMicrotasks();
    expect(writeSettled).toBe(false);

    gate.resolve();
    const [readResult, writeResult] = await Promise.all([readPromise, writePromise]);
    expect(writeResult.kind).toBe('ok');
    expect(readResult.kind === 'ok' || readResult.kind === 'invalid').toBe(true);
    if (readResult.kind === 'ok') expect(readResult.snapshot.revision).toBe(2);

    const finalRead = await writer.read('user-1');
    expect(finalRead.kind).toBe('ok');
    if (finalRead.kind === 'ok') expect(finalRead.snapshot.revision).toBe(2);
  });

  it('invalid-shape cleanup race preserves newer valid snapshot', async () => {
    const store = createInMemoryRestTimerStorage();
    store.values.set(restTimerStorageKey('user-1'), JSON.stringify({ nope: true }));
    const gate = deferred<void>();
    let deleteCalls = 0;
    const racingStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        deleteCalls += 1;
        if (deleteCalls === 1) await gate.promise;
        return store.deleteItemAsync(key);
      },
    };
    const reader = createRestTimerStorage({ secureStore: racingStore });
    const writer = createRestTimerStorage({ secureStore: store });
    const readPromise = reader.read('user-1');
    await flushMicrotasks();
    const writePromise = writer.write(baseSnapshot({ revision: 3 }));
    let writeSettled = false;
    void writePromise.then(() => {
      writeSettled = true;
    });
    await flushMicrotasks();
    expect(writeSettled).toBe(false);
    gate.resolve();
    const [, writeResult] = await Promise.all([readPromise, writePromise]);
    expect(writeResult.kind).toBe('ok');
    const finalRead = await writer.read('user-1');
    expect(finalRead.kind).toBe('ok');
    if (finalRead.kind === 'ok') expect(finalRead.snapshot.revision).toBe(3);
  });

  it('user-mismatch cleanup race preserves newer valid snapshot', async () => {
    const store = createInMemoryRestTimerStorage();
    store.values.set(
      restTimerStorageKey('user-1'),
      JSON.stringify(baseSnapshot({ userId: 'other-user', revision: 1 })),
    );
    const gate = deferred<void>();
    let deleteCalls = 0;
    const racingStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        deleteCalls += 1;
        if (deleteCalls === 1) await gate.promise;
        return store.deleteItemAsync(key);
      },
    };
    const reader = createRestTimerStorage({ secureStore: racingStore });
    const writer = createRestTimerStorage({ secureStore: store });
    const readPromise = reader.read('user-1');
    await flushMicrotasks();
    const writePromise = writer.write(baseSnapshot({ revision: 4 }));
    let writeSettled = false;
    void writePromise.then(() => {
      writeSettled = true;
    });
    await flushMicrotasks();
    expect(writeSettled).toBe(false);
    gate.resolve();
    const [, writeResult] = await Promise.all([readPromise, writePromise]);
    expect(writeResult.kind).toBe('ok');
    const finalRead = await writer.read('user-1');
    expect(finalRead.kind).toBe('ok');
    if (finalRead.kind === 'ok') expect(finalRead.snapshot.revision).toBe(4);
  });

  it('does not delete a raw value changed to a newer valid snapshot before cleanup', async () => {
    const store = createInMemoryRestTimerStorage();
    const key = restTimerStorageKey('user-1');
    const initialRaw = '{bad json';
    const newerRaw = serializeRestTimerSnapshot(baseSnapshot({ revision: 2 }));
    store.values.set(key, initialRaw);
    let reads = 0;
    const changingStore: RestTimerStorageLike = {
      async getItemAsync(readKey) {
        reads += 1;
        if (reads === 2) await store.setItemAsync(key, newerRaw);
        return store.getItemAsync(readKey);
      },
      async setItemAsync(valueKey, value) {
        return store.setItemAsync(valueKey, value);
      },
      async deleteItemAsync(valueKey) {
        return store.deleteItemAsync(valueKey);
      },
    };
    const storage = createRestTimerStorage({ secureStore: changingStore });

    const result = await storage.read('user-1');
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') expect(result.snapshot.revision).toBe(2);
    expect(store.values.get(key)).toBe(newerRaw);
  });

  it('does not delete a raw value changed to another invalid snapshot before cleanup', async () => {
    const store = createInMemoryRestTimerStorage();
    const key = restTimerStorageKey('user-1');
    const initialRaw = '{bad json';
    const newerRaw = '{still bad json';
    store.values.set(key, initialRaw);
    let reads = 0;
    const changingStore: RestTimerStorageLike = {
      async getItemAsync(readKey) {
        reads += 1;
        if (reads === 2) await store.setItemAsync(key, newerRaw);
        return store.getItemAsync(readKey);
      },
      async setItemAsync(valueKey, value) {
        return store.setItemAsync(valueKey, value);
      },
      async deleteItemAsync(valueKey) {
        return store.deleteItemAsync(valueKey);
      },
    };
    const storage = createRestTimerStorage({ secureStore: changingStore });

    const result = await storage.read('user-1');
    expect(result.kind).toBe('invalid');
    if (result.kind === 'invalid') expect(result.reason).toBe('corrupted');
    expect(store.values.get(key)).toBe(newerRaw);
  });

  it('failed invalid-snapshot cleanup does not poison later queue operations', async () => {
    const store = createInMemoryRestTimerStorage();
    store.values.set(restTimerStorageKey('user-1'), '{bad json');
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
          throw new Error('delete fail');
        }
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: flakyStore });

    const failed = await storage.read('user-1');
    expect(failed.kind).toBe('storage-error');
    if (failed.kind === 'storage-error') expect(failed.operation).toBe('delete');

    const recovered = await storage.write(baseSnapshot({ revision: 1 }));
    expect(recovered.kind).toBe('ok');
    const after = await storage.read('user-1');
    expect(after.kind).toBe('ok');
    if (after.kind === 'ok') expect(after.snapshot.revision).toBe(1);
  });

  it('failed queued write does not block later write in same queue and requires new revision', async () => {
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
          throw new Error('write fail');
        }
        return store.setItemAsync(key, value);
      },
      async deleteItemAsync(key) {
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: flakyStore });
    expect((await storage.write(baseSnapshot({ revision: 1 }))).kind).toBe('ok');

    const failed = await storage.write(
      baseSnapshot({ revision: 2, timer: { status: 'paused', durationMs: 60_000, remainingMs: 5_000 } }),
    );
    expect(failed.kind).toBe('storage-error');
    if (failed.kind === 'storage-error') expect(failed.operation).toBe('write');

    // Revision 2 was accepted for ordering before durable write failed; retry must mint new revision.
    const retrySame = await storage.write(
      baseSnapshot({ revision: 2, timer: { status: 'paused', durationMs: 60_000, remainingMs: 5_000 } }),
    );
    expect(retrySame.kind).toBe('stale');

    const recovered = await storage.write(
      baseSnapshot({ revision: 3, timer: { status: 'paused', durationMs: 60_000, remainingMs: 5_000 } }),
    );
    expect(recovered.kind).toBe('ok');
    const r = await storage.read('user-1');
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.snapshot.revision).toBe(3);
  });

  it('failed queued clear does not block later clear in same queue and requires new revision', async () => {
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
          throw new Error('delete fail');
        }
        return store.deleteItemAsync(key);
      },
    };
    const storage = createRestTimerStorage({ secureStore: flakyStore });
    await storage.write(baseSnapshot({ revision: 1 }));

    const failed = await storage.clear('user-1', 2);
    expect(failed.kind).toBe('storage-error');
    if (failed.kind === 'storage-error') expect(failed.operation).toBe('delete');

    const retrySame = await storage.clear('user-1', 2);
    expect(retrySame.kind).toBe('stale');

    const recovered = await storage.clear('user-1', 3);
    expect(recovered.kind).toBe('ok');
    expect((await storage.read('user-1')).kind).toBe('missing');
  });

  it('operations for different users do not interfere', async () => {
    const storage = createRestTimerStorage({ secureStore: createInMemoryRestTimerStorage() });
    await Promise.all([
      storage.write(baseSnapshot({ revision: 1, userId: 'a' })),
      storage.write(
        baseSnapshot({
          revision: 1,
          userId: 'b',
          timer: { status: 'complete', durationMs: 30_000, completionFeedbackDelivered: false },
        }),
      ),
    ]);
    expect((await storage.read('a')).kind).toBe('ok');
    expect((await storage.read('b')).kind).toBe('ok');
  });
});
