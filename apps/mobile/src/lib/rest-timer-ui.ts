import {
  REST_TIMER_DEFAULT_SECONDS,
  formatRestTimerMs,
  formatRestTimerSeconds,
  type RestTimerState,
  type RestTimerStatus,
} from './rest-timer';
import type { RestTimerHydrationStatus } from './rest-timer-hydration';

export type RestTimerHydrationUi = {
  pillVisible: boolean;
  cardReady: boolean;
  showRetry: boolean;
};

export function getRestTimerHydrationUi(status: RestTimerHydrationStatus): RestTimerHydrationUi {
  return {
    pillVisible: status === 'ready',
    cardReady: status === 'ready',
    showRetry: status === 'error',
  };
}


export function shouldShowRestTimerPill(status: RestTimerStatus): boolean {
  return status === 'running' || status === 'paused' || status === 'complete';
}

export function restTimerProgress(state: RestTimerState, remainingMs: number): number {
  if (state.status === 'idle') return 0;
  if (state.durationMs <= 0) return 0;
  const elapsed = state.durationMs - Math.max(0, remainingMs);
  return Math.min(1, Math.max(0, elapsed / state.durationMs));
}

export function formatRestTimerRemaining(remainingMs: number): string {
  return formatRestTimerMs(remainingMs);
}
export type RestTimerCardView = {
  badge: 'IDLE' | 'LIVE' | 'PAUSED' | 'DONE';
  title: string;
  subtitle: string;
  display: string;
  showProgress: boolean;
  progressPercent: number;
};

export function getRestTimerCardView(
  state: RestTimerState,
  remainingMs: number,
  configuredSeconds: number,
): RestTimerCardView {
  const status = state.status;
  const progressPercent = Math.round(restTimerProgress(state, remainingMs) * 100);
  if (status === 'idle') {
    return {
      badge: 'IDLE',
      title: 'Ready for rest',
      subtitle: `Default ${formatRestTimerSeconds(REST_TIMER_DEFAULT_SECONDS)} · adjust before starting`,
      display: formatRestTimerSeconds(configuredSeconds),
      showProgress: false,
      progressPercent: 0,
    };
  }
  if (status === 'running') {
    return {
      badge: 'LIVE',
      title: 'Resting',
      subtitle: 'Stay off the next set until the timer ends.',
      display: formatRestTimerRemaining(remainingMs),
      showProgress: true,
      progressPercent,
    };
  }
  if (status === 'paused') {
    return {
      badge: 'PAUSED',
      title: 'Rest paused',
      subtitle: 'Paused — resume when you are ready.',
      display: formatRestTimerRemaining(remainingMs),
      showProgress: true,
      progressPercent,
    };
  }
  return {
    badge: 'DONE',
    title: 'Rest complete',
    subtitle: 'Rest complete. Start another when ready.',
    display: '00:00',
    showProgress: true,
    progressPercent: 100,
  };
}

export function getRestTimerPillLabel(status: RestTimerStatus, remainingMs: number): string | null {
  if (status === 'idle') return null;
  if (status === 'complete') return 'Rest complete. Open workout timer';
  const remaining = formatRestTimerRemaining(remainingMs);
  if (status === 'paused') return `Rest paused ${remaining}. Open workout timer`;
  return `Rest timer ${remaining}. Open workout timer`;
}
