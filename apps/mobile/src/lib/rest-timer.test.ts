/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  REST_TIMER_ADJUSTMENT_SECONDS,
  REST_TIMER_DEFAULT_SECONDS,
  REST_TIMER_MAX_SECONDS,
  REST_TIMER_MIN_SECONDS,
  adjustRestTimerDuration,
  assertRestTimerDurationSeconds,
  canAutoStartRestTimer,
  createRestTimerState,
  formatRestTimerMs,
  formatRestTimerSeconds,
  idleRestTimerState,
  pauseRestTimer,
  resetRestTimer,
  resumeRestTimer,
  restTimerRemainingMs,
  skipRestTimer,
  startRestTimer,
  syncRestTimer,
  type RestTimerState,
} from './rest-timer';

describe('rest timer defaults', () => {
  it('uses the documented default configuration', () => {
    expect(REST_TIMER_DEFAULT_SECONDS).toBe(90);
    expect(REST_TIMER_MIN_SECONDS).toBe(5);
    expect(REST_TIMER_MAX_SECONDS).toBe(3600);
    expect(REST_TIMER_ADJUSTMENT_SECONDS).toBe(15);
  });
});

describe('initial state', () => {
  it('starts idle', () => {
    expect(createRestTimerState()).toEqual({ status: 'idle' });
    expect(idleRestTimerState).toEqual({ status: 'idle' });
  });
});

describe('duration validation', () => {
  it('accepts valid durations', () => {
    expect(assertRestTimerDurationSeconds(5)).toBe(5);
    expect(assertRestTimerDurationSeconds(90)).toBe(90);
    expect(assertRestTimerDurationSeconds(3600)).toBe(3600);
  });

  it('rejects invalid durations', () => {
    expect(() => assertRestTimerDurationSeconds(4)).toThrow();
    expect(() => assertRestTimerDurationSeconds(3601)).toThrow();
    expect(() => assertRestTimerDurationSeconds(0)).toThrow();
    expect(() => assertRestTimerDurationSeconds(-1)).toThrow();
    expect(() => assertRestTimerDurationSeconds(1.5)).toThrow();
    expect(() => assertRestTimerDurationSeconds(Number.NaN)).toThrow();
    expect(() => assertRestTimerDurationSeconds(Number.POSITIVE_INFINITY)).toThrow();
  });
});

describe('start', () => {
  it('starts with the default duration', () => {
    const state = startRestTimer(undefined, 1000);
    expect(state.status).toBe('running');
    if (state.status !== 'running') return;
    expect(state.durationMs).toBe(REST_TIMER_DEFAULT_SECONDS * 1000);
    expect(state.deadline).toBe(1000 + REST_TIMER_DEFAULT_SECONDS * 1000);
    expect(state.context).toBeUndefined();
  });

  it('starts with a custom duration', () => {
    const state = startRestTimer(120, 500);
    expect(state).toEqual({
      status: 'running',
      durationMs: 120_000,
      deadline: 500 + 120_000,
    });
  });

  it('calculates deadline from the injected current time', () => {
    const state = startRestTimer(30, 12_345);
    expect(state.status).toBe('running');
    if (state.status !== 'running') return;
    expect(state.deadline).toBe(12_345 + 30_000);
  });

  it('replaces an existing timer', () => {
    const first = startRestTimer(90, 1_000);
    const second = startRestTimer(60, 2_000, { exerciseName: 'Squat', setNumber: 2 });
    expect(second.status).toBe('running');
    if (second.status !== 'running') return;
    expect(second.durationMs).toBe(60_000);
    expect(second.deadline).toBe(2_000 + 60_000);
    expect(second.context).toEqual({ exerciseName: 'Squat', setNumber: 2 });
    // original object unchanged
    expect(first.status).toBe('running');
    if (first.status !== 'running') return;
    expect(first.durationMs).toBe(90_000);
  });

  it('preserves optional context', () => {
    const state = startRestTimer(90, 0, { exerciseName: 'Bench Press', setNumber: 3 });
    expect(state.status).toBe('running');
    if (state.status !== 'running') return;
    expect(state.context).toEqual({ exerciseName: 'Bench Press', setNumber: 3 });
  });

  it('trims context and drops empty context', () => {
    const trimmed = startRestTimer(90, 0, { exerciseName: '  Deadlift  ' });
    expect(trimmed.context).toEqual({ exerciseName: 'Deadlift' });

    const empty = startRestTimer(90, 0, { exerciseName: '   ' });
    expect(empty.context).toBeUndefined();
  });

  it('rejects invalid start durations', () => {
    expect(() => startRestTimer(4, 0)).toThrow();
    expect(() => startRestTimer(3601, 0)).toThrow();
    expect(() => startRestTimer(0, 0)).toThrow();
  });
});

describe('remaining time and synchronization', () => {
  it('reports correct remaining time for a running timer', () => {
    const state = startRestTimer(90, 1_000);
    expect(restTimerRemainingMs(state, 1_000)).toBe(90_000);
    expect(restTimerRemainingMs(state, 30_000)).toBe(61_000);
  });

  it('time decreases according to the absolute deadline', () => {
    const state = startRestTimer(60, 0);
    const samples = [0, 10_000, 30_000, 59_000].map((now) => restTimerRemainingMs(state, now));
    expect(samples).toEqual([60_000, 50_000, 30_000, 1_000]);
  });

  it('syncs before deadline without changing state', () => {
    const state = startRestTimer(60, 0);
    const synced = syncRestTimer(state, 30_000);
    expect(synced).toEqual(state);
  });

  it('syncs exactly at deadline to complete', () => {
    const state = startRestTimer(60, 0);
    const synced = syncRestTimer(state, 60_000);
    expect(synced.status).toBe('complete');
    expect(restTimerRemainingMs(synced, 60_000)).toBe(0);
  });

  it('syncs after deadline to complete and never negative', () => {
    const state = startRestTimer(60, 0);
    const synced = syncRestTimer(state, 120_000);
    expect(synced.status).toBe('complete');
    expect(restTimerRemainingMs(synced, 120_000)).toBe(0);
  });

  it('handles a large clock jump to complete', () => {
    const state = startRestTimer(90, 1_000);
    const synced = syncRestTimer(state, 1_000_000);
    expect(synced.status).toBe('complete');
    expect(restTimerRemainingMs(synced, 1_000_000)).toBe(0);
  });

  it('does not change idle, paused, or complete states', () => {
    const idle = createRestTimerState();
    const paused: RestTimerState = { status: 'paused', durationMs: 90_000, remainingMs: 45_000 };
    const complete: RestTimerState = { status: 'complete', durationMs: 90_000 };

    expect(syncRestTimer(idle, 10_000)).toEqual(idle);
    expect(syncRestTimer(paused, 10_000)).toEqual(paused);
    expect(syncRestTimer(complete, 10_000)).toEqual(complete);
  });
});

describe('pause and resume', () => {
  it('pause captures accurate remaining time from the deadline', () => {
    const state = startRestTimer(90, 0);
    const paused = pauseRestTimer(state, 30_000);
    expect(paused.status).toBe('paused');
    if (paused.status !== 'paused') return;
    expect(paused.durationMs).toBe(90_000);
    expect(paused.remainingMs).toBe(60_000);
  });

  it('pause does not alter an idle timer', () => {
    const idle = createRestTimerState();
    expect(pauseRestTimer(idle, 10_000)).toEqual(idle);
  });

  it('pause does not alter a paused timer', () => {
    const paused: RestTimerState = { status: 'paused', durationMs: 90_000, remainingMs: 20_000 };
    expect(pauseRestTimer(paused, 10_000)).toEqual(paused);
  });

  it('pause does not alter a complete timer', () => {
    const complete: RestTimerState = { status: 'complete', durationMs: 90_000 };
    expect(pauseRestTimer(complete, 10_000)).toEqual(complete);
  });

  it('resume creates a new deadline from now plus remaining', () => {
    const paused: RestTimerState = { status: 'paused', durationMs: 90_000, remainingMs: 45_000 };
    const resumed = resumeRestTimer(paused, 5_000);
    expect(resumed.status).toBe('running');
    if (resumed.status !== 'running') return;
    expect(resumed.deadline).toBe(5_000 + 45_000);
    expect(resumed.durationMs).toBe(90_000);
  });

  it('resume preserves context', () => {
    const paused: RestTimerState = {
      status: 'paused',
      durationMs: 90_000,
      remainingMs: 30_000,
      context: { exerciseName: 'Squat', setNumber: 1 },
    };
    const resumed = resumeRestTimer(paused, 100);
    expect(resumed.status).toBe('running');
    if (resumed.status !== 'running') return;
    expect(resumed.context).toEqual({ exerciseName: 'Squat', setNumber: 1 });
  });

  it('resume does not affect non-paused states', () => {
    const idle = createRestTimerState();
    const running = startRestTimer(60, 0);
    const complete: RestTimerState = { status: 'complete', durationMs: 60_000 };
    expect(resumeRestTimer(idle, 10_000)).toEqual(idle);
    expect(resumeRestTimer(running, 10_000)).toEqual(running);
    expect(resumeRestTimer(complete, 10_000)).toEqual(complete);
  });

  it('pause then resume keeps remaining time accurate after sync', () => {
    const running = startRestTimer(60, 0);
    const paused = pauseRestTimer(running, 20_000);
    if (paused.status !== 'paused') return;
    expect(paused.remainingMs).toBe(40_000);
    const resumed = resumeRestTimer(paused, 1_000_000);
    if (resumed.status !== 'running') return;
    expect(resumed.deadline).toBe(1_000_000 + 40_000);
    expect(restTimerRemainingMs(resumed, 1_020_000)).toBe(20_000);
  });
});

describe('skip and reset', () => {
  it('skip returns running timer to idle', () => {
    const running = startRestTimer(90, 0);
    expect(skipRestTimer(running)).toEqual({ status: 'idle' });
  });

  it('skip returns paused timer to idle', () => {
    const paused: RestTimerState = { status: 'paused', durationMs: 90_000, remainingMs: 10_000 };
    expect(skipRestTimer(paused)).toEqual({ status: 'idle' });
  });

  it('reset restores the original configured duration in a paused state', () => {
    const running = startRestTimer(120, 0, { exerciseName: 'Row' });
    const pausedMidway = pauseRestTimer(running, 30_000);
    const reset = resetRestTimer(pausedMidway);
    expect(reset.status).toBe('paused');
    if (reset.status !== 'paused') return;
    expect(reset.durationMs).toBe(120_000);
    expect(reset.remainingMs).toBe(120_000);
    expect(reset.context).toEqual({ exerciseName: 'Row' });
  });

  it('reset from running pauses with full duration', () => {
    const running = startRestTimer(60, 0);
    const reset = resetRestTimer(running);
    expect(reset).toEqual({ status: 'paused', durationMs: 60_000, remainingMs: 60_000 });
  });

  it('reset does not automatically resume', () => {
    const running = startRestTimer(60, 0);
    const reset = resetRestTimer(running);
    expect(reset.status).toBe('paused');
  });

  it('reset does not change idle state', () => {
    expect(resetRestTimer(createRestTimerState())).toEqual({ status: 'idle' });
  });
});

describe('completion', () => {
  it('becomes complete at zero after sync', () => {
    const running = startRestTimer(30, 0);
    const synced = syncRestTimer(running, 30_000);
    expect(synced.status).toBe('complete');
    expect(restTimerRemainingMs(synced, 30_000)).toBe(0);
  });

  it('stays complete after repeated syncs', () => {
    const running = startRestTimer(30, 0);
    const complete = syncRestTimer(running, 30_000);
    const again = syncRestTimer(complete, 40_000);
    expect(again).toEqual(complete);
  });

  it('can start a new timer after completion', () => {
    const complete: RestTimerState = { status: 'complete', durationMs: 30_000 };
    const next = startRestTimer(90, 10_000);
    expect(next.status).toBe('running');
    if (next.status !== 'running') return;
    expect(next.durationMs).toBe(90_000);
    expect(next.deadline).toBe(10_000 + 90_000);
    void complete;
  });
});

describe('formatting', () => {
  it('formats key values', () => {
    expect(formatRestTimerSeconds(90)).toBe('01:30');
    expect(formatRestTimerSeconds(9)).toBe('00:09');
    expect(formatRestTimerSeconds(3600)).toBe('01:00:00');
  });

  it('formats around minute and hour boundaries', () => {
    expect(formatRestTimerSeconds(59)).toBe('00:59');
    expect(formatRestTimerSeconds(60)).toBe('01:00');
    expect(formatRestTimerSeconds(61)).toBe('01:01');
    expect(formatRestTimerSeconds(3599)).toBe('59:59');
    expect(formatRestTimerSeconds(3601)).toBe('01:00:01');
  });

  it('formats from milliseconds and clamps/rounds up display seconds', () => {
    expect(formatRestTimerMs(90_000)).toBe('01:30');
    expect(formatRestTimerMs(90_500)).toBe('01:31');
    expect(formatRestTimerMs(0)).toBe('00:00');
    expect(formatRestTimerMs(-1)).toBe('00:00');
  });

  it('rejects non-finite formatting inputs', () => {
    expect(() => formatRestTimerMs(Number.NaN)).toThrow();
    expect(() => formatRestTimerSeconds(-1)).toThrow();
    expect(() => formatRestTimerSeconds(1.2)).toThrow();
  });
});

describe('duration adjustment', () => {
  it('increases and decreases by 15 seconds', () => {
    expect(adjustRestTimerDuration(90, 15)).toBe(105);
    expect(adjustRestTimerDuration(90, -15)).toBe(75);
  });

  it('clamps to minimum and maximum boundaries', () => {
    expect(adjustRestTimerDuration(10, -15)).toBe(5);
    expect(adjustRestTimerDuration(5, -15)).toBe(5);
    expect(adjustRestTimerDuration(3595, 15)).toBe(3600);
    expect(adjustRestTimerDuration(3600, 15)).toBe(3600);
  });

  it('uses the configured adjustment by default', () => {
    expect(adjustRestTimerDuration(90)).toBe(105);
  });

  it('rejects invalid inputs', () => {
    expect(() => adjustRestTimerDuration(4, 15)).toThrow();
    expect(() => adjustRestTimerDuration(90, 1.2)).toThrow();
  });
});

describe('auto-start eligibility', () => {
  it('is eligible when a set is completed and a workout is active', () => {
    expect(canAutoStartRestTimer({ setCompleted: true, hasActiveWorkout: true })).toBe(true);
  });

  it('is not eligible when the set is incomplete', () => {
    expect(canAutoStartRestTimer({ setCompleted: false, hasActiveWorkout: true })).toBe(false);
  });

  it('is not eligible when there is no active workout', () => {
    expect(canAutoStartRestTimer({ setCompleted: true, hasActiveWorkout: false })).toBe(false);
  });
});

describe('long elapsed reconciliation', () => {
  it('keeps running timer accurate before deadline after long period', () => {
    const running = startRestTimer(90, 1_000);
    const synced = syncRestTimer(running, 61_000);
    expect(synced.status).toBe('running');
    expect(restTimerRemainingMs(synced, 61_000)).toBe(30_000);
  });

  it('completes running timer exactly at deadline', () => {
    const running = startRestTimer(90, 1_000);
    const synced = syncRestTimer(running, 91_000);
    expect(synced).toEqual({ status: 'complete', durationMs: 90_000 });
  });

  it('completes running timer after long elapsed period past deadline', () => {
    const running = startRestTimer(30, 1_000, { exerciseName: 'Squat', setNumber: 2 });
    const synced = syncRestTimer(running, 1_000_000);
    expect(synced).toEqual({
      status: 'complete',
      durationMs: 30_000,
      context: { exerciseName: 'Squat', setNumber: 2 },
    });
  });

  it('preserves paused remaining duration after long elapsed period', () => {
    const paused = pauseRestTimer(startRestTimer(90, 0), 30_000);
    expect(paused.status).toBe('paused');
    const synced = syncRestTimer(paused, 9_999_999);
    expect(synced).toEqual(paused);
    expect(restTimerRemainingMs(synced, 9_999_999)).toBe(60_000);
  });

  it('keeps idle timer idle after long elapsed period', () => {
    const idle = createRestTimerState();
    const synced = syncRestTimer(idle, 9_999_999);
    expect(synced).toEqual(idle);
    expect(restTimerRemainingMs(synced, 9_999_999)).toBe(0);
  });
});
