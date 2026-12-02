/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  REST_TIMER_DEFAULT_SECONDS,
  createRestTimerState,
  pauseRestTimer,
  startRestTimer,
} from './rest-timer';
import {
  formatRestTimerRemaining,
  restTimerProgress,
  shouldShowRestTimerPill,
} from './rest-timer-ui';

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
