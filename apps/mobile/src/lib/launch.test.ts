/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import { consumeLaunch, createLaunchCycle, resolveLaunchState } from './launch';

describe('process launch cycle', () => {
  it('starts the intro once per process', () => {
    const cycle = createLaunchCycle();
    expect(consumeLaunch(cycle)).toBe(true);
    // A remount or Fast Refresh reuses the same module cycle.
    expect(consumeLaunch(cycle)).toBe(false);
  });

  it('starts a fresh cycle for a new process', () => {
    const first = createLaunchCycle();
    const second = createLaunchCycle();
    expect(consumeLaunch(first)).toBe(true);
    expect(consumeLaunch(second)).toBe(true);
  });
});

describe('launch coordination', () => {
  it('keeps the intro until its animation completes', () => {
    expect(resolveLaunchState({ introDone: false, sessionReady: true })).toBe('intro');
    expect(resolveLaunchState({ introDone: false, sessionReady: false })).toBe('intro');
  });

  it('holds the finished intro while the session is still resolving', () => {
    expect(resolveLaunchState({ introDone: true, sessionReady: false })).toBe(
      'waiting-for-session',
    );
  });

  it('completes only after both animation and session are ready', () => {
    expect(resolveLaunchState({ introDone: true, sessionReady: true })).toBe('complete');
  });
});
