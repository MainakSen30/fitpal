/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import { loadRestTimerHydration } from './rest-timer-hydration';
import { shouldDeliverRestTimerCompletionFeedback } from './rest-timer-lifecycle';
import {
  createRestTimerPersistence,
  restTimerPersistenceError,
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
  adjustRestTimerDuration,
  createRestTimerState,
  pauseRestTimer,
  resetRestTimer,
  resumeRestTimer,
  skipRestTimer,
  startRestTimer,
  syncRestTimer,
} from './rest-timer';
import {
  formatRestTimerRemaining,
  restTimerProgress,
  shouldShowRestTimerPill,
} from './rest-timer-ui';

const NOW = 1_700_000_000_000;

function baseSnapshot(overrides: Partial<RestTimerSnapshot> = {}): RestTimerSnapshot {
  return {
    schemaVersion: REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
    revision: 1,
    userId: 'user-1',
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

describe('rest timer provider helpers', () => {
  it('resolves configured duration from active state or fallback', () => {
    expect(createRestTimerState().status).toBe('idle');
    const running = startRestTimer(120, 1_000);
    expect(Math.round(running.durationMs / 1000)).toBe(120);
  });

  it('shows pill only for running, paused, complete', () => {
    expect(shouldShowRestTimerPill('idle')).toBe(false);
    expect(shouldShowRestTimerPill('running')).toBe(true);
    expect(shouldShowRestTimerPill('paused')).toBe(true);
    expect(shouldShowRestTimerPill('complete')).toBe(true);
  });

  it('computes progress from actual timer state', () => {
    const running = startRestTimer(100, 0);
    expect(restTimerProgress(running, 100_000)).toBe(0);
    expect(restTimerProgress(running, 50_000)).toBe(0.5);
    expect(restTimerProgress(running, 0)).toBe(1);
    expect(restTimerProgress(createRestTimerState(), 0)).toBe(0);
  });

  it('formats remaining through engine formatter', () => {
    expect(formatRestTimerRemaining(90_000)).toBe('01:30');
    expect(formatRestTimerRemaining(1)).toBe('00:01');
  });
});

describe('rest timer card view model', () => {
  it('maps idle state', async () => {
    const { getRestTimerCardView } = await import('./rest-timer-ui');
    const view = getRestTimerCardView(createRestTimerState(), 0, 90);
    expect(view.badge).toBe('IDLE');
    expect(view.display).toBe('01:30');
    expect(view.showProgress).toBe(false);
  });

  it('maps running state', async () => {
    const { getRestTimerCardView } = await import('./rest-timer-ui');
    const running = startRestTimer(90, 0);
    const view = getRestTimerCardView(running, 45_000, 90);
    expect(view.badge).toBe('LIVE');
    expect(view.display).toBe('00:45');
    expect(view.showProgress).toBe(true);
    expect(view.progressPercent).toBe(50);
  });

  it('maps paused state', async () => {
    const { getRestTimerCardView } = await import('./rest-timer-ui');
    const paused = pauseRestTimer(startRestTimer(90, 0), 30_000);
    if (paused.status !== 'paused') throw new Error('expected paused');
    const view = getRestTimerCardView(paused, 60_000, 90);
    expect(view.badge).toBe('PAUSED');
    expect(view.display).toBe('01:00');
    expect(view.showProgress).toBe(true);
  });

  it('maps complete state', async () => {
    const { getRestTimerCardView } = await import('./rest-timer-ui');
    const complete = { status: 'complete', durationMs: 90_000 } as const;
    const view = getRestTimerCardView(complete, 0, 90);
    expect(view.badge).toBe('DONE');
    expect(view.display).toBe('00:00');
    expect(view.progressPercent).toBe(100);
  });

  it('uses default duration label in idle subtitle', async () => {
    const { getRestTimerCardView } = await import('./rest-timer-ui');
    const view = getRestTimerCardView(createRestTimerState(), 0, 75);
    expect(view.subtitle).toContain('01:30');
    expect(REST_TIMER_DEFAULT_SECONDS).toBe(90);
  });
});

describe('rest timer pill label', () => {
  it('returns null for idle', async () => {
    const { getRestTimerPillLabel } = await import('./rest-timer-ui');
    expect(getRestTimerPillLabel('idle', 0)).toBeNull();
  });

  it('describes running, paused, complete', async () => {
    const { getRestTimerPillLabel } = await import('./rest-timer-ui');
    expect(getRestTimerPillLabel('running', 65_000)).toContain('01:05');
    expect(getRestTimerPillLabel('paused', 65_000)?.toLowerCase()).toContain('paused');
    expect(getRestTimerPillLabel('complete', 0)).toContain('complete');
  });
});

describe('rest timer transition persistence', () => {
  it('never writes before a user is hydrated and seeded', async () => {
    const store = createInMemoryRestTimerStorage();
    const storage = createRestTimerStorage({ secureStore: store });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });

    const skipped = await persistence.persist({
      userId: 'user-1',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    expect(skipped.kind).toBe('skipped');
    expect(store.values.size).toBe(0);

    persistence.seed('user-1', null);
    persistence.reset();
    const afterReset = await persistence.persist({
      userId: 'user-1',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    expect(afterReset.kind).toBe('skipped');
    expect(store.values.size).toBe(0);
  });

  it('persists start, pause, resume, reset and skip with fresh revisions', async () => {
    const store = createInMemoryRestTimerStorage();
    const storage = createRestTimerStorage({ secureStore: store });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', null);

    const running = startRestTimer(90, NOW, { setNumber: 3 });
    expect(
      await persistence.persist({
        userId: 'user-1',
        state: running,
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 1 });
    let read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.snapshot.revision).toBe(1);
      expect(read.snapshot.timer.status).toBe('running');
      if (read.snapshot.timer.status === 'running') {
        expect(read.snapshot.timer.deadline).toBe(NOW + 90_000);
      }
    }

    const paused = pauseRestTimer(running, NOW + 30_000);
    expect(
      await persistence.persist({
        userId: 'user-1',
        state: paused,
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 2 });
    read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok' && read.snapshot.timer.status === 'paused') {
      expect(read.snapshot.timer.remainingMs).toBe(60_000);
    }

    const resumed = resumeRestTimer(paused, NOW + 40_000);
    expect(
      await persistence.persist({
        userId: 'user-1',
        state: resumed,
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 3 });

    const reset = resetRestTimer(resumed);
    expect(
      await persistence.persist({
        userId: 'user-1',
        state: reset,
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 4 });
    read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok' && read.snapshot.timer.status === 'paused') {
      expect(read.snapshot.timer.remainingMs).toBe(90_000);
    }

    expect(
      await persistence.persist({
        userId: 'user-1',
        state: skipRestTimer(reset),
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 5 });
    read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') expect(read.snapshot.timer).toEqual({ status: 'idle' });
  });

  it('persists configured duration independently from the active timer duration', async () => {
    const store = createInMemoryRestTimerStorage();
    const storage = createRestTimerStorage({ secureStore: store });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', null);

    const running = startRestTimer(120, NOW);
    await persistence.persist({
      userId: 'user-1',
      state: running,
      configuredDurationSeconds: 45,
    });
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.snapshot.configuredDurationSeconds).toBe(45);
      if (read.snapshot.timer.status === 'running') {
        expect(read.snapshot.timer.durationMs).toBe(120_000);
      }
    }

    const nextSeconds = adjustRestTimerDuration(45, 15);
    await persistence.persist({
      userId: 'user-1',
      state: createRestTimerState(),
      configuredDurationSeconds: nextSeconds,
    });
    const idle = await storage.read('user-1');
    expect(idle.kind).toBe('ok');
    if (idle.kind === 'ok') {
      expect(idle.snapshot.configuredDurationSeconds).toBe(60);
      expect(idle.snapshot.timer).toEqual({ status: 'idle' });
    }
  });

  it('marks completion feedback delivered in the same snapshot', async () => {
    const store = createInMemoryRestTimerStorage();
    const storage = createRestTimerStorage({ secureStore: store });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', 2);

    const complete = syncRestTimer(startRestTimer(5, NOW), NOW + 5_000);
    expect(
      await persistence.persist({
        userId: 'user-1',
        state: complete,
        configuredDurationSeconds: 90,
        completionFeedbackDelivered: true,
      }),
    ).toEqual({ kind: 'ok', revision: 3 });

    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok' && read.snapshot.timer.status === 'complete') {
      expect(read.snapshot.timer.completionFeedbackDelivered).toBe(true);
    }
  });

  it('a failed write consumes its revision and the retry must use a higher one', async () => {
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
    await storage.write(baseSnapshot({ revision: 1 }));
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', 1);

    const paused = pauseRestTimer(startRestTimer(90, NOW), NOW + 10_000);
    const failed = await persistence.persist({
      userId: 'user-1',
      state: paused,
      configuredDurationSeconds: 90,
    });
    expect(failed.kind).toBe('failed');
    if (failed.kind === 'failed') expect(failed.revision).toBe(2);
    expect(restTimerPersistenceError(failed)).toBe('storage');

    const durableAfterFailure = await storage.read('user-1');
    expect(durableAfterFailure.kind).toBe('ok');
    if (durableAfterFailure.kind === 'ok') {
      expect(durableAfterFailure.snapshot.revision).toBe(1);
      expect(durableAfterFailure.snapshot.timer).toEqual({ status: 'idle' });
    }

    const retry = await persistence.persist({
      userId: 'user-1',
      state: paused,
      configuredDurationSeconds: 90,
    });
    expect(retry).toEqual({ kind: 'ok', revision: 3 });
  });

  it('handles a stale revision as an explicit conflict and recovers higher', async () => {
    const store = createInMemoryRestTimerStorage();
    const storage = createRestTimerStorage({ secureStore: store });
    await storage.write(baseSnapshot({ revision: 5 }));

    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', null);

    const stale = await persistence.persist({
      userId: 'user-1',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    expect(stale.kind).toBe('stale');
    if (stale.kind === 'stale') {
      expect(stale.revision).toBe(1);
      expect(stale.latestKnownRevision).toBe(5);
    }
    expect(restTimerPersistenceError(stale)).toBe('conflict');

    const recovered = await persistence.persist({
      userId: 'user-1',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    expect(recovered).toEqual({ kind: 'ok', revision: 6 });
  });

  it('a later dismissal is not undone by a delayed earlier write', async () => {
    const store = createInMemoryRestTimerStorage();
    const gate = deferred();
    let gated = false;
    const gatedStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        const parsed = JSON.parse(value) as RestTimerSnapshot;
        if (!gated && parsed.revision === 8) {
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
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', 7);

    const startWrite = persistence.persist({
      userId: 'user-1',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    await flushMicrotasks();
    const skipWrite = persistence.persist({
      userId: 'user-1',
      state: skipRestTimer(startRestTimer(90, NOW)),
      configuredDurationSeconds: 90,
    });
    await flushMicrotasks();
    expect(gated).toBe(true);

    gate.resolve();
    expect(await startWrite).toEqual({ kind: 'ok', revision: 8 });
    expect(await skipWrite).toEqual({ kind: 'ok', revision: 9 });

    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.snapshot.revision).toBe(9);
      expect(read.snapshot.timer).toEqual({ status: 'idle' });
    }
  });

  it('isolates identity changes so an in-flight old-user write cannot advance the new user', async () => {
    const store = createInMemoryRestTimerStorage();
    const gate = deferred();
    let gated = false;
    const gatedStore: RestTimerStorageLike = {
      async getItemAsync(key) {
        return store.getItemAsync(key);
      },
      async setItemAsync(key, value) {
        const parsed = JSON.parse(value) as RestTimerSnapshot;
        if (!gated && parsed.userId === 'user-a' && parsed.revision === 11) {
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
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });

    persistence.seed('user-a', 10);
    const oldUserWrite = persistence.persist({
      userId: 'user-a',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    await flushMicrotasks();
    expect(gated).toBe(true);

    persistence.seed('user-b', null);
    const newUserFirst = await persistence.persist({
      userId: 'user-b',
      state: pauseRestTimer(startRestTimer(60, NOW), NOW + 10_000),
      configuredDurationSeconds: 60,
    });
    expect(newUserFirst).toEqual({ kind: 'ok', revision: 1 });

    gate.resolve();
    expect(await oldUserWrite).toEqual({ kind: 'ok', revision: 11 });

    // The old-user result must not move user-b's revision to 12.
    const newUserSecond = await persistence.persist({
      userId: 'user-b',
      state: skipRestTimer(createRestTimerState()),
      configuredDurationSeconds: 60,
    });
    expect(newUserSecond).toEqual({ kind: 'ok', revision: 2 });

    expect(store.values.has(restTimerStorageKey('user-a'))).toBe(true);
    expect(store.values.has(restTimerStorageKey('user-b'))).toBe(true);
  });

  it('never moves the revision hint backwards on a same-user re-hydration', async () => {
    const store = createInMemoryRestTimerStorage();
    const storage = createRestTimerStorage({ secureStore: store });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });

    persistence.seed('user-1', 5);
    expect(
      await persistence.persist({
        userId: 'user-1',
        state: startRestTimer(90, NOW),
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 6 });

    // A re-hydration that read a stale revision must not reuse 6.
    persistence.seed('user-1', 5);
    expect(
      await persistence.persist({
        userId: 'user-1',
        state: startRestTimer(90, NOW),
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 7 });

    // A different user starts from that user's own seeded revision.
    persistence.seed('user-2', null);
    expect(
      await persistence.persist({
        userId: 'user-2',
        state: createRestTimerState(),
        configuredDurationSeconds: 90,
      }),
    ).toEqual({ kind: 'ok', revision: 1 });
  });

  it('never overwrites an unsupported future schema', async () => {
    const store = createInMemoryRestTimerStorage();
    const raw = JSON.stringify({ ...baseSnapshot({ revision: 100 }), schemaVersion: 2 });
    store.values.set(restTimerStorageKey('user-1'), raw);

    const storage = createRestTimerStorage({ secureStore: store });
    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', null);

    const result = await persistence.persist({
      userId: 'user-1',
      state: startRestTimer(90, NOW),
      configuredDurationSeconds: 90,
    });
    expect(result.kind).toBe('invalid');
    if (result.kind === 'invalid') expect(result.reason).toBe('unsupported-schema');
    expect(restTimerPersistenceError(result)).toBe('unsupported-schema');
    expect(store.values.get(restTimerStorageKey('user-1'))).toBe(raw);
  });

  it('seeds from hydration and durably marks a restored pending completion silently', async () => {
    const store = createInMemoryRestTimerStorage();
    store.values.set(
      restTimerStorageKey('user-1'),
      serializeRestTimerSnapshot(
        baseSnapshot({
          revision: 4,
          configuredDurationSeconds: 75,
          timer: {
            status: 'complete',
            durationMs: 90_000,
            completionFeedbackDelivered: false,
            context: { exerciseName: 'Row' },
          },
        }),
      ),
    );
    const storage = createRestTimerStorage({ secureStore: store });
    const hydration = await loadRestTimerHydration({
      storage,
      userId: 'user-1',
      now: () => NOW,
    });
    expect(hydration?.kind).toBe('ready');
    if (!hydration || hydration.kind !== 'ready') throw new Error('expected ready');
    expect(hydration.state.status).toBe('complete');
    expect(hydration.feedbackPending).toBe(true);
    expect(hydration.revision).toBe(4);

    const persistence = createRestTimerPersistence({ storage, now: () => NOW });
    persistence.seed('user-1', hydration.revision);

    const persisted = await persistence.persist({
      userId: 'user-1',
      state: hydration.state,
      configuredDurationSeconds: hydration.configuredDurationSeconds,
      completionFeedbackDelivered: true,
    });
    expect(persisted).toEqual({ kind: 'ok', revision: 5 });

    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.snapshot.configuredDurationSeconds).toBe(75);
      expect(read.snapshot.timer.status).toBe('complete');
      if (read.snapshot.timer.status === 'complete') {
        expect(read.snapshot.timer.completionFeedbackDelivered).toBe(true);
      }
    }

    // Restored feedback is durably marked but never vibrates.
    expect(
      shouldDeliverRestTimerCompletionFeedback({
        persistOutcome: 'ok',
        restored: true,
        appState: 'active',
        alreadyDelivered: false,
        stateStatus: 'complete',
        persistedUserId: 'user-1',
        activeUserId: 'user-1',
        isCurrentGeneration: true,
      }),
    ).toBe(false);
  });
});

describe('rest timer completion feedback gate', () => {
  const base = {
    persistOutcome: 'ok' as const,
    restored: false,
    appState: 'active' as const,
    alreadyDelivered: false,
    stateStatus: 'complete' as const,
    persistedUserId: 'user-1',
    activeUserId: 'user-1' as string | null,
    isCurrentGeneration: true,
  };

  it('delivers once after a successful durable completion write', () => {
    expect(shouldDeliverRestTimerCompletionFeedback(base)).toBe(true);
  });

  it('never delivers on failure, stale, skipped or invalid writes', () => {
    for (const persistOutcome of ['failed', 'stale', 'skipped', 'invalid'] as const) {
      expect(
        shouldDeliverRestTimerCompletionFeedback({ ...base, persistOutcome }),
      ).toBe(false);
    }
  });

  it('stays silent for restored, backgrounded or already-delivered completions', () => {
    expect(
      shouldDeliverRestTimerCompletionFeedback({ ...base, restored: true }),
    ).toBe(false);
    expect(
      shouldDeliverRestTimerCompletionFeedback({ ...base, appState: 'background' }),
    ).toBe(false);
    expect(
      shouldDeliverRestTimerCompletionFeedback({ ...base, alreadyDelivered: true }),
    ).toBe(false);
  });

  it('will not vibrate after a skip, account switch or non-complete state', () => {
    expect(
      shouldDeliverRestTimerCompletionFeedback({ ...base, isCurrentGeneration: false }),
    ).toBe(false);
    expect(
      shouldDeliverRestTimerCompletionFeedback({ ...base, activeUserId: 'user-2' }),
    ).toBe(false);
    expect(
      shouldDeliverRestTimerCompletionFeedback({ ...base, stateStatus: 'idle' }),
    ).toBe(false);
  });
});
