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
