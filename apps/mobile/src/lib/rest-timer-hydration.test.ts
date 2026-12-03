/// <reference types="bun-types" />
import { describe, expect, it, mock } from 'bun:test';
import { REST_TIMER_DEFAULT_SECONDS } from './rest-timer';
import {
  loadRestTimerHydration,
  resolveRestTimerHydration,
  type RestTimerHydrationOutcome,
} from './rest-timer-hydration';
import {
  REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
  createInMemoryRestTimerStorage,
  restTimerStorageKey,
  serializeRestTimerSnapshot,
  type RestTimerSnapshot,
  type RestTimerSnapshotReadResult,
  type RestTimerStorage,
} from './rest-timer-storage';
import { getRestTimerHydrationUi } from './rest-timer-ui';

const NOW = 1_700_000_000_000;

function baseSnapshot(overrides: Partial<RestTimerSnapshot> = {}): RestTimerSnapshot {
  return {
    schemaVersion: REST_TIMER_SNAPSHOT_SCHEMA_VERSION,
    revision: 7,
    userId: 'user-1',
    configuredDurationSeconds: REST_TIMER_DEFAULT_SECONDS,
    timer: { status: 'idle' },
    savedAt: NOW,
    ...overrides,
  };
}

function okResult(overrides: Partial<RestTimerSnapshot> = {}): RestTimerSnapshotReadResult {
  return { kind: 'ok', snapshot: baseSnapshot(overrides) };
}

function expectReady(outcome: RestTimerHydrationOutcome | null) {
  expect(outcome?.kind).toBe('ready');
  if (!outcome || outcome.kind !== 'ready') throw new Error('expected ready hydration');
  return outcome;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('rest timer hydration restoration', () => {
  it('starts idle with the default duration when no snapshot exists', () => {
    const outcome = expectReady(resolveRestTimerHydration({ kind: 'missing' }, NOW));
    expect(outcome.source).toBe('missing');
    expect(outcome.state).toEqual({ status: 'idle' });
    expect(outcome.configuredDurationSeconds).toBe(REST_TIMER_DEFAULT_SECONDS);
    expect(outcome.revision).toBeNull();
    expect(outcome.feedbackPending).toBe(false);
    expect(outcome.feedbackDeliveryBlocked).toBe(false);
  });

  it('restores an idle snapshot and its configured duration', () => {
    const outcome = expectReady(
      resolveRestTimerHydration(okResult({ configuredDurationSeconds: 120 }), NOW),
    );
    expect(outcome.state).toEqual({ status: 'idle' });
    expect(outcome.configuredDurationSeconds).toBe(120);
    expect(outcome.revision).toBe(7);
  });

  it('restores a running timer with the original absolute deadline', () => {
    const deadline = NOW + 45_000;
    const outcome = expectReady(
      resolveRestTimerHydration(
        okResult({
          configuredDurationSeconds: 60,
          timer: {
            status: 'running',
            durationMs: 90_000,
            deadline,
            context: { exerciseName: 'Squat', setNumber: 3 },
          },
        }),
        NOW,
      ),
    );
    expect(outcome.state).toEqual({
      status: 'running',
      durationMs: 90_000,
      deadline,
      context: { exerciseName: 'Squat', setNumber: 3 },
    });
    expect(outcome.configuredDurationSeconds).toBe(60);
    expect(outcome.feedbackPending).toBe(false);
    expect(outcome.feedbackDeliveryBlocked).toBe(true);
  });

  it('completes a running timer whose deadline already passed', () => {
    const outcome = expectReady(
      resolveRestTimerHydration(
        okResult({
          timer: {
            status: 'running',
            durationMs: 90_000,
            deadline: NOW - 1,
            context: { exerciseName: 'Bench Press' },
          },
        }),
        NOW,
      ),
    );
    expect(outcome.state).toEqual({
      status: 'complete',
      durationMs: 90_000,
      context: { exerciseName: 'Bench Press' },
    });
    expect(outcome.feedbackPending).toBe(true);
    expect(outcome.feedbackDeliveryBlocked).toBe(true);
  });

  it('restores a paused timer without resuming it', () => {
    const outcome = expectReady(
      resolveRestTimerHydration(
        okResult({
          timer: {
            status: 'paused',
            durationMs: 90_000,
            remainingMs: 12_345,
            context: { setNumber: 2 },
          },
        }),
        NOW,
      ),
    );
    expect(outcome.state).toEqual({
      status: 'paused',
      durationMs: 90_000,
      remainingMs: 12_345,
      context: { setNumber: 2 },
    });
    expect(outcome.feedbackPending).toBe(false);
    expect(outcome.feedbackDeliveryBlocked).toBe(true);
  });

  it('turns a delivered complete snapshot into idle with its configured duration', () => {
    const outcome = expectReady(
      resolveRestTimerHydration(
        okResult({
          configuredDurationSeconds: 75,
          timer: {
            status: 'complete',
            durationMs: 90_000,
            completionFeedbackDelivered: true,
            context: { exerciseName: 'Deadlift' },
          },
        }),
        NOW,
      ),
    );
    expect(outcome.state).toEqual({ status: 'idle' });
    expect(outcome.configuredDurationSeconds).toBe(75);
    expect(outcome.feedbackPending).toBe(false);
    expect(outcome.feedbackDeliveryBlocked).toBe(false);
  });

  it('restores a pending complete snapshot and blocks premature feedback', () => {
    const outcome = expectReady(
      resolveRestTimerHydration(
        okResult({
          timer: {
            status: 'complete',
            durationMs: 90_000,
            completionFeedbackDelivered: false,
            context: { exerciseName: 'Row', setNumber: 4 },
          },
        }),
        NOW,
      ),
    );
    expect(outcome.state).toEqual({
      status: 'complete',
      durationMs: 90_000,
      context: { exerciseName: 'Row', setNumber: 4 },
    });
    expect(outcome.feedbackPending).toBe(true);
    expect(outcome.feedbackDeliveryBlocked).toBe(true);
  });

  it('preserves configured duration independently of active timer duration', () => {
    const outcome = expectReady(
      resolveRestTimerHydration(
        okResult({
          configuredDurationSeconds: 45,
          timer: {
            status: 'running',
            durationMs: 120_000,
            deadline: NOW + 120_000,
          },
        }),
        NOW,
      ),
    );
    expect(outcome.configuredDurationSeconds).toBe(45);
    expect(outcome.state.status).toBe('running');
    if (outcome.state.status === 'running') expect(outcome.state.durationMs).toBe(120_000);
  });

  it('falls back to idle for a cleaned-up corrupt snapshot', () => {
    const outcome = expectReady(
      resolveRestTimerHydration({ kind: 'invalid', reason: 'corrupted' }, NOW),
    );
    expect(outcome.source).toBe('invalid');
    expect(outcome.invalidReason).toBe('corrupted');
    expect(outcome.state).toEqual({ status: 'idle' });
    expect(outcome.configuredDurationSeconds).toBe(REST_TIMER_DEFAULT_SECONDS);
    expect(outcome.revision).toBeNull();
  });

  it('reports an unsupported future schema without restoring or overwriting it', () => {
    expect(resolveRestTimerHydration({ kind: 'invalid', reason: 'unsupported-schema' }, NOW)).toEqual({
      kind: 'error',
      reason: 'unsupported-schema',
    });
  });

  it('distinguishes storage read and delete failures', () => {
    const readError = new Error('read failed');
    expect(
      resolveRestTimerHydration(
        { kind: 'storage-error', operation: 'read', error: readError },
        NOW,
      ),
    ).toEqual({ kind: 'error', reason: 'storage-read', error: readError });
    expect(
      resolveRestTimerHydration(
        { kind: 'storage-error', operation: 'delete', error: readError },
        NOW,
      ),
    ).toEqual({ kind: 'error', reason: 'storage-delete', error: readError });
  });
});

describe('rest timer hydration loading', () => {
  it('reads once and never writes or clears during hydration', async () => {
    const store = createInMemoryRestTimerStorage();
    store.values.set(
      restTimerStorageKey('user-1'),
      serializeRestTimerSnapshot(baseSnapshot({ configuredDurationSeconds: 120 })),
    );
    const read = mock((userId: string) =>
      Promise.resolve({
        kind: 'ok' as const,
        snapshot: baseSnapshot({ userId, configuredDurationSeconds: 120 }),
      }),
    );
    const write = mock(() => Promise.resolve({ kind: 'ok' as const }));
    const clear = mock(() => Promise.resolve({ kind: 'ok' as const }));
    const storage: RestTimerStorage = { read, write, clear };

    const outcome = expectReady(
      await loadRestTimerHydration({ storage, userId: 'user-1', now: () => NOW }),
    );
    expect(outcome.configuredDurationSeconds).toBe(120);
    expect(read).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(store.values.size).toBe(1);
  });

  it('ignores a previous user result after the authenticated identity changes', async () => {
    const reads = new Map<string, ReturnType<typeof deferred<RestTimerSnapshotReadResult>>>();
    const storage: Pick<RestTimerStorage, 'read'> = {
      read(userId) {
        const gate = deferred<RestTimerSnapshotReadResult>();
        reads.set(userId, gate);
        return gate.promise;
      },
    };
    let generation = 1;
    const first = loadRestTimerHydration({
      storage,
      userId: 'user-a',
      now: () => NOW,
      isCurrent: () => generation === 1,
    });
    generation = 2;
    const second = loadRestTimerHydration({
      storage,
      userId: 'user-b',
      now: () => NOW,
      isCurrent: () => generation === 2,
    });

    reads.get('user-a')?.resolve(
      okResult({
        userId: 'user-a',
        revision: 1,
        configuredDurationSeconds: 120,
        timer: { status: 'running', durationMs: 90_000, deadline: NOW + 90_000 },
      }),
    );
    expect(await first).toBeNull();

    reads.get('user-b')?.resolve(
      okResult({ userId: 'user-b', revision: 2, configuredDurationSeconds: 60 }),
    );
    const outcome = expectReady(await second);
    expect(outcome.configuredDurationSeconds).toBe(60);
    expect(outcome.revision).toBe(2);
  });

  it('drops a read that resolves after unmount', async () => {
    const read = deferred<RestTimerSnapshotReadResult>();
    let current = true;
    const promise = loadRestTimerHydration({
      storage: { read: () => read.promise },
      userId: 'user-1',
      now: () => NOW,
      isCurrent: () => current,
    });
    current = false;
    read.resolve(okResult());
    expect(await promise).toBeNull();
  });

  it('can retry after a transient storage read failure', async () => {
    const read = mock(async (): Promise<RestTimerSnapshotReadResult> => {
      if (read.mock.calls.length === 1) {
        return { kind: 'storage-error', operation: 'read', error: new Error('offline') };
      }
      return okResult({ configuredDurationSeconds: 120 });
    });
    const storage: Pick<RestTimerStorage, 'read'> = { read };

    const failed = await loadRestTimerHydration({ storage, userId: 'user-1', now: () => NOW });
    expect(failed).toEqual({
      kind: 'error',
      reason: 'storage-read',
      error: new Error('offline'),
    });

    const recovered = expectReady(
      await loadRestTimerHydration({ storage, userId: 'user-1', now: () => NOW }),
    );
    expect(recovered.configuredDurationSeconds).toBe(120);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('completes a running timer that expires while the read is in flight', async () => {
    const read = deferred<RestTimerSnapshotReadResult>();
    let now = NOW;
    const promise = loadRestTimerHydration({
      storage: { read: () => read.promise },
      userId: 'user-1',
      now: () => now,
    });

    now = NOW + 60_000;
    read.resolve(
      okResult({
        timer: {
          status: 'running',
          durationMs: 90_000,
          deadline: NOW + 30_000,
          context: { exerciseName: 'Lunge' },
        },
      }),
    );

    const outcome = expectReady(await promise);
    expect(outcome.state).toEqual({
      status: 'complete',
      durationMs: 90_000,
      context: { exerciseName: 'Lunge' },
    });
    expect(outcome.feedbackPending).toBe(true);
    expect(outcome.feedbackDeliveryBlocked).toBe(true);
  });
});

describe('rest timer hydration UI gating', () => {
  it('hides the pill and disables the card while loading', () => {
    expect(getRestTimerHydrationUi('loading')).toEqual({
      pillVisible: false,
      cardReady: false,
      showRetry: false,
    });
  });

  it('shows the normal UI only after hydration is ready', () => {
    expect(getRestTimerHydrationUi('ready')).toEqual({
      pillVisible: true,
      cardReady: true,
      showRetry: false,
    });
  });

  it('keeps the safe loading shell and exposes retry on failure', () => {
    expect(getRestTimerHydrationUi('error')).toEqual({
      pillVisible: false,
      cardReady: false,
      showRetry: true,
    });
  });
});
