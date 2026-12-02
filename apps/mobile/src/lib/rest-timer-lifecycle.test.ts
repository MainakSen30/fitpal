/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  getRestTimerCompletionNotificationAction,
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

  it('handles background-expired completion foreground recovery sequence', () => {
    // Timer running in background, not notified.
    let notified = false;
    expect(
      getRestTimerCompletionNotificationAction({ status: 'running', appState: 'background', alreadyNotified: notified }),
    ).toBe('none');

    // Deadline passes while backgrounded; completion feedback suppressed.
    expect(
      getRestTimerCompletionNotificationAction({ status: 'complete', appState: 'background', alreadyNotified: notified }),
    ).toBe('none');

    // App returns active; timer already complete, eligible once.
    expect(
      getRestTimerCompletionNotificationAction({ status: 'complete', appState: 'active', alreadyNotified: notified }),
    ).toBe('notify');
    notified = true;

    // Rerender/repeated foreground event after notification.
    expect(
      getRestTimerCompletionNotificationAction({ status: 'complete', appState: 'active', alreadyNotified: notified }),
    ).toBe('none');
    expect(
      getRestTimerCompletionNotificationAction({ status: 'complete', appState: 'active', alreadyNotified: notified }),
    ).toBe('none');
  });

  it('allows a new completion lifecycle to notify again after reset/start', () => {
    let notified = true;
    // old completion already notified
    expect(
      getRestTimerCompletionNotificationAction({ status: 'complete', appState: 'active', alreadyNotified: notified }),
    ).toBe('none');

    // new timer starts/resets lifecycle -> guard cleared by provider
    notified = false;
    expect(
      getRestTimerCompletionNotificationAction({ status: 'running', appState: 'active', alreadyNotified: notified }),
    ).toBe('none');

    // new completion while active
    expect(
      getRestTimerCompletionNotificationAction({ status: 'complete', appState: 'active', alreadyNotified: notified }),
    ).toBe('notify');
  });
