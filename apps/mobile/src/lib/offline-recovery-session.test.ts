/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  createOfflineWorkoutAuthorizationRecord,
  type OfflineWorkoutAuthorizationCapability,
  type OfflineWorkoutAuthorizationRecord,
} from './offline-workout-authorization';
import type {
  OfflineWorkoutAuthErrorCategory,
  OfflineWorkoutAuthResult,
} from './offline-workout-authorization-storage';
import { canEnterOfflineRecovery, createOfflineRecoverySession } from './offline-recovery-session';

const NOW = 1_700_000_000_000;
const TTL = OFFLINE_WORKOUT_AUTH_TTL_MS;
const USER = 'user-1';
const WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function fixture(): {
  record: OfflineWorkoutAuthorizationRecord;
  capability: OfflineWorkoutAuthorizationCapability;
} {
  const created = createOfflineWorkoutAuthorizationRecord({
    userId: USER,
    workoutId: WORKOUT_ID,
    now: NOW,
    ttlMs: TTL,
    authorizationEpoch: 1,
    authorizationGeneration: '11111111-1111-4111-8111-111111111111',
  });
  if (!created.ok) throw new Error('fixture');
  return {
    record: created.record,
    capability: {
      userId: USER,
      workoutId: WORKOUT_ID,
      issuedAt: NOW,
      expiresAt: NOW + TTL,
      generation: 1,
      readOnly: false,
    },
  };
}

function success(capability: OfflineWorkoutAuthorizationCapability): OfflineWorkoutAuthResult {
  return {
    ok: true,
    capability,
    record: fixture().record,
    workoutId: WORKOUT_ID,
    readOnly: false,
  };
}

type HarnessOptions = {
  result?: OfflineWorkoutAuthResult | Promise<OfflineWorkoutAuthResult>;
  validate?: () => boolean;
};

function harness(options: HarnessOptions = {}) {
  const { capability } = fixture();
  const calls = {
    unlock: 0,
    invalidate: 0,
    validate: [] as Array<{ now: number; userId: string; workoutId: string }>,
  };
  const session = createOfflineRecoverySession({
    unlock: () => {
      calls.unlock += 1;
      return Promise.resolve(options.result ?? success(capability));
    },
    now: () => NOW,
    validate: (_value, input) => {
      calls.validate.push(input);
      return options.validate ? options.validate() : true;
    },
    invalidate: () => {
      calls.invalidate += 1;
      return { status: 'invalidated', generation: calls.invalidate };
    },
  });
  return { session, calls, capability };
}

describe('canEnterOfflineRecovery', () => {
  it('offers restricted offline entry only for a genuine network failure', () => {
    expect(canEnterOfflineRecovery({ status: 'error', errorReason: 'network' })).toBe(true);
    expect(canEnterOfflineRecovery({ status: 'error', errorReason: 'server' })).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'error', errorReason: 'storage-read' })).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'error', errorReason: 'cleanup' })).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'error' })).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'loading' })).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'unauthenticated' })).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'authenticated' })).toBe(false);
    expect(
      canEnterOfflineRecovery({ status: 'authenticated', errorReason: 'network' }),
    ).toBe(false);
  });
});

describe('createOfflineRecoverySession authorization', () => {
  it('starts locked and never exposes a capability while unlocking', async () => {
    const pending = deferred<OfflineWorkoutAuthResult>();
    const { session, capability } = harness({ result: pending.promise });

    expect(session.getState()).toEqual({ status: 'locked' });
    const unlocking = session.unlock();
    expect(session.getState()).toEqual({ status: 'unlocking' });
    expect('capability' in session.getState()).toBe(false);

    pending.resolve(success(capability));
    await unlocking;

    const state = session.getState();
    expect(state.status).toBe('unlocked');
    if (state.status !== 'unlocked') throw new Error('unreachable');
    expect(state.capability).toBe(capability);
    expect(state.workoutId).toBe(WORKOUT_ID);
    expect(state.readOnly).toBe(false);
  });

  it('validates the issued capability against the record owner, workout and current time', async () => {
    const { session, calls } = harness();

    await session.unlock();

    expect(calls.validate).toEqual([{ now: NOW, userId: USER, workoutId: WORKOUT_ID }]);
    expect(session.getState().status).toBe('unlocked');
  });

  it('fails closed for every unlock denial without validating a capability', async () => {
    const reasons: OfflineWorkoutAuthErrorCategory[] = [
      'missing-record',
      'malformed-record',
      'expired-record',
      'clock-rollback',
      'auth-cancelled-or-rejected',
      'biometric-unavailable',
      'protected-key-invalidated',
      'secure-store-failure',
      'owner-missing',
      'owner-storage-error',
      'draft-missing',
      'draft-corrupt',
      'draft-storage-error',
      'identity-mismatch',
      'workout-mismatch',
      'completed-finalized',
      'ambiguous-draft-workout',
      'invalid-draft',
      'invalid-clock',
      'superseded',
    ];

    for (const reason of reasons) {
      const { session, calls } = harness({ result: { ok: false, reason } });
      await session.unlock();
      expect(session.getState()).toEqual({ status: 'denied', reason });
      expect(calls.validate).toHaveLength(0);
    }
  });

  it('treats a throwing unlock as a secure-store failure and stays closed', async () => {
    const session = createOfflineRecoverySession({
      unlock: () => Promise.reject(new Error('boom')),
      now: () => NOW,
    });

    await session.unlock();

    expect(session.getState()).toEqual({ status: 'denied', reason: 'secure-store-failure' });
  });

  it('invalidates and denies when the capability fails validation', async () => {
    const { session, calls } = harness({ validate: () => false });

    await session.unlock();

    expect(calls.invalidate).toBe(1);
    expect(session.getState()).toEqual({ status: 'denied', reason: 'capability-invalid' });
  });

  it('denies when capability validation throws', async () => {
    const { session, calls } = harness({
      validate: () => {
        throw new Error('tampered');
      },
    });

    await session.unlock();

    expect(calls.invalidate).toBe(1);
    expect(session.getState()).toEqual({ status: 'denied', reason: 'capability-invalid' });
  });

  it('does not start a second unlock while one is already running', async () => {
    const pending = deferred<OfflineWorkoutAuthResult>();
    const { session, calls, capability } = harness({ result: pending.promise });

    const first = session.unlock();
    const second = session.unlock();
    pending.resolve(success(capability));
    await Promise.all([first, second]);

    expect(calls.unlock).toBe(1);
    expect(session.getState().status).toBe('unlocked');
  });

  it('allows a fresh attempt after a denial', async () => {
    let next: OfflineWorkoutAuthResult = { ok: false, reason: 'auth-cancelled-or-rejected' };
    const { capability } = fixture();
    const session = createOfflineRecoverySession({
      unlock: () => Promise.resolve(next),
      now: () => NOW,
      validate: () => true,
    });

    await session.unlock();
    expect(session.getState()).toEqual({
      status: 'denied',
      reason: 'auth-cancelled-or-rejected',
    });

    next = success(capability);
    await session.unlock();
    expect(session.getState().status).toBe('unlocked');
  });

  it('notifies subscribers of every state transition', async () => {
    const { session, capability } = harness();
    const seen: string[] = [];
    const unsubscribe = session.subscribe(() => seen.push(session.getState().status));

    await session.unlock();
    session.lock();
    unsubscribe();
    await session.unlock();

    expect(seen).toEqual(['unlocking', 'unlocked', 'locked']);
    expect(session.getState().status).toBe('unlocked');
  });
});

describe('createOfflineRecoverySession background re-lock', () => {
  it('locks immediately and invalidates the capability on inactive and background', async () => {
    const { session, calls } = harness();
    await session.unlock();
    expect(session.getState().status).toBe('unlocked');

    session.handleAppStateChange('inactive');
    expect(session.getState()).toEqual({ status: 'locked' });
    expect(calls.invalidate).toBe(1);

    session.handleAppStateChange('background');
    expect(session.getState()).toEqual({ status: 'locked' });
    expect(calls.invalidate).toBe(1);

    session.handleAppStateChange('active');
    expect(session.getState()).toEqual({ status: 'locked' });
    expect(calls.invalidate).toBe(1);
  });

  it('drops a late successful unlock after backgrounding during the prompt', async () => {
    const pending = deferred<OfflineWorkoutAuthResult>();
    const { session, calls, capability } = harness({ result: pending.promise });

    const attempt = session.unlock();
    expect(session.getState()).toEqual({ status: 'unlocking' });

    session.handleAppStateChange('background');
    expect(calls.invalidate).toBe(1);

    pending.resolve(success(capability));
    await attempt;

    // The late biometric result cannot reopen the restricted route.
    expect(session.getState()).toEqual({ status: 'locked' });
    expect(calls.validate).toHaveLength(0);

    // Only a fresh unlock attempt can authorize again.
    await session.unlock();
    expect(session.getState().status).toBe('unlocked');
  });

  it('does not let an older in-flight unlock overwrite a newer authorized attempt', async () => {
    const first = deferred<OfflineWorkoutAuthResult>();
    const second = deferred<OfflineWorkoutAuthResult>();
    const { capability } = fixture();
    let call = 0;
    const session = createOfflineRecoverySession({
      unlock: () => {
        call += 1;
        return call === 1 ? first.promise : second.promise;
      },
      now: () => NOW,
      validate: () => true,
      invalidate: () => ({ status: 'invalidated', generation: call }),
    });

    const oldAttempt = session.unlock();
    session.lock();
    expect(session.getState()).toEqual({ status: 'locked' });

    const newAttempt = session.unlock();
    second.resolve(success(capability));
    await newAttempt;
    expect(session.getState().status).toBe('unlocked');

    first.resolve(success(capability));
    await oldAttempt;
    const state = session.getState();
    expect(state.status).toBe('unlocked');
    if (state.status !== 'unlocked') throw new Error('unreachable');
    expect(state.capability).toBe(capability);
  });

  it('locks on unmount-equivalent lock while a prompt is pending and ignores the result', async () => {
    const pending = deferred<OfflineWorkoutAuthResult>();
    const { session, calls, capability } = harness({ result: pending.promise });

    const attempt = session.unlock();
    session.lock();
    expect(calls.invalidate).toBe(1);

    pending.resolve(success(capability));
    await attempt;

    expect(session.getState()).toEqual({ status: 'locked' });
  });
});

describe('offline route isolation from the server session', () => {
  it('never imports or mutates the server session controller or token storage', async () => {
    const files = [
      `${import.meta.dir}/offline-recovery-session.ts`,
      `${import.meta.dir}/../components/offline/OfflineWorkoutScreen.tsx`,
    ];
    for (const file of files) {
      const source = await Bun.file(file).text();
      expect(source).not.toContain("from './session'");
      expect(source).not.toContain("from '../../lib/session'");
      expect(source).not.toContain('establish');
      expect(source).not.toContain('AsyncStorage');
    }
  });

  it('never lets a failed or superseded provisioning attempt imply that no record exists', async () => {
    const source = await Bun.file(
      `${import.meta.dir}/../components/workout/OfflineRecoveryCard.tsx`,
    ).text();
    // M1: an older write may have landed before a newer attempt failed.
    expect(source).not.toContain('Nothing was saved');
    expect(source).toContain('superseded:');
  });

  it('keeps offline recovery as a direct SessionGate render, not an Expo Router route', async () => {
    const gate = await Bun.file(
      `${import.meta.dir}/../components/SessionGate.tsx`,
    ).text();
    const layout = await Bun.file(`${import.meta.dir}/../../app/_layout.tsx`).text();
    const route = Bun.file(`${import.meta.dir}/../../app/offline-workout.tsx`);

    // Direct render behind the network-only gate; no navigator route.
    expect(gate).toMatch(/import \{ OfflineWorkoutScreen \} from ['"]\.\/offline\/OfflineWorkoutScreen['"]/);
    expect(gate).toContain('if (canEnterOfflineRecovery(state)) {');
    expect(gate).toContain('return <OfflineWorkoutScreen onRetry={retry} />;');
    expect(gate).not.toContain("router.push('/offline-workout')");
    expect(gate).not.toContain("router.replace('/offline-workout')");
    expect(gate).not.toContain("Redirect href=\"/offline-workout\"");

    // Not registered as an Expo Router screen and no route file exists.
    expect(layout).not.toContain('name="offline-workout"');
    expect(layout).not.toContain('offline-workout');
    expect(await route.exists()).toBe(false);

    // The predicate stays network-only (exhaustive non-network states).
    const denied = [
      { status: 'error', errorReason: 'server' },
      { status: 'error', errorReason: 'storage-read' },
      { status: 'error', errorReason: 'cleanup' },
      { status: 'error' },
      { status: 'loading' },
      { status: 'unauthenticated' },
      { status: 'authenticated' },
      { status: 'authenticated', errorReason: 'network' },
    ] as const;
    for (const state of denied) expect(canEnterOfflineRecovery(state)).toBe(false);
    expect(canEnterOfflineRecovery({ status: 'error', errorReason: 'network' })).toBe(true);
  });

  it('exposes no way to seed an authenticated state or capability from outside', () => {
    const { session } = harness();
    expect(Object.keys(session).sort()).toEqual([
      'getState',
      'handleAppStateChange',
      'lock',
      'subscribe',
      'unlock',
    ]);
    expect(session.getState()).toEqual({ status: 'locked' });
  });
});

