/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  shouldNotifyRestTimerCompletion,
  shouldSyncRestTimerOnAppState,
} from './rest-timer-lifecycle';

describe('rest timer lifecycle helpers', () => {
  it('syncs only when app becomes active', () => {
    expect(shouldSyncRestTimerOnAppState('active')).toBe(true);
    expect(shouldSyncRestTimerOnAppState('background')).toBe(false);
    expect(shouldSyncRestTimerOnAppState('inactive')).toBe(false);
    expect(shouldSyncRestTimerOnAppState('extension')).toBe(false);
  });

  it('notifies once for active completion transition', () => {
    expect(shouldNotifyRestTimerCompletion('complete', 'active', false)).toBe(true);
    expect(shouldNotifyRestTimerCompletion('complete', 'active', true)).toBe(false);
  });

  it('does not notify while backgrounded or inactive', () => {
    expect(shouldNotifyRestTimerCompletion('complete', 'background', false)).toBe(false);
    expect(shouldNotifyRestTimerCompletion('complete', 'inactive', false)).toBe(false);
    expect(shouldNotifyRestTimerCompletion('complete', null, false)).toBe(false);
  });

  it('does not notify for non-complete states', () => {
    expect(shouldNotifyRestTimerCompletion('running', 'active', false)).toBe(false);
    expect(shouldNotifyRestTimerCompletion('paused', 'active', false)).toBe(false);
    expect(shouldNotifyRestTimerCompletion('idle', 'active', false)).toBe(false);
  });
});
