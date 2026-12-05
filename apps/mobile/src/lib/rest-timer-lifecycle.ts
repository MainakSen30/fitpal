import type { AppStateStatus } from 'react-native';
import type { RestTimerStatus } from './rest-timer';

export function shouldNotifyRestTimerCompletion(
  status: RestTimerStatus,
  appState: AppStateStatus | string | null | undefined,
  alreadyNotified: boolean,
): boolean {
  return status === 'complete' && appState === 'active' && !alreadyNotified;
}

export function shouldSyncRestTimerOnAppState(next: AppStateStatus | string): boolean {
  return next === 'active';
}

export type RestTimerCompletionFeedbackInput = {
  persistOutcome: 'ok' | 'skipped' | 'stale' | 'failed' | 'invalid';
  /** Restored completions are marked durably but stay silent (Phase 5.2A). */
  restored: boolean;
  appState: AppStateStatus | string | null | undefined;
  alreadyDelivered: boolean;
  stateStatus: RestTimerStatus;
  persistedUserId: string;
  activeUserId: string | null;
  isCurrentGeneration: boolean;
};

/**
 * Mark-before-vibrate gate: feedback may only fire after the complete snapshot
 * was durably written for the still-active completion of the still-active user.
 * Repeated effects/foreground events are expected to call this again; the
 * delivered flag keeps them quiet.
 */
export function shouldDeliverRestTimerCompletionFeedback(
  input: RestTimerCompletionFeedbackInput,
): boolean {
  return (
    input.persistOutcome === 'ok' &&
    !input.restored &&
    !input.alreadyDelivered &&
    input.stateStatus === 'complete' &&
    input.persistedUserId === input.activeUserId &&
    input.isCurrentGeneration &&
    input.appState === 'active'
  );
}

export function getRestTimerCompletionNotificationAction(input: {
  status: RestTimerStatus;
  appState: AppStateStatus | string | null | undefined;
  alreadyNotified: boolean;
}): 'notify' | 'none' {
  return shouldNotifyRestTimerCompletion(input.status, input.appState, input.alreadyNotified)
    ? 'notify'
    : 'none';
}
