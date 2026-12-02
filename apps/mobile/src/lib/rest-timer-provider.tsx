import type React from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Vibration, type AppStateStatus } from 'react-native';
import {
  shouldNotifyRestTimerCompletion,
  shouldSyncRestTimerOnAppState,
} from './rest-timer-lifecycle';
import {
  REST_TIMER_DEFAULT_SECONDS,
  adjustRestTimerDuration,
  createRestTimerState,
  formatRestTimerMs,
  idleRestTimerState,
  pauseRestTimer,
  resetRestTimer,
  restTimerRemainingMs,
  resumeRestTimer,
  skipRestTimer,
  startRestTimer,
  syncRestTimer,
  type RestTimerContext,
  type RestTimerState,
  type RestTimerStatus,
} from './rest-timer';

export type RestTimerController = {
  state: RestTimerState;
  status: RestTimerStatus;
  remainingMs: number;
  remainingSeconds: number;
  configuredDurationSeconds: number;
  start: (seconds?: number, context?: RestTimerContext) => void;
  pause: () => void;
  resume: () => void;
  skip: () => void;
  reset: () => void;
  adjustDuration: (deltaSeconds: number) => void;
};

const RestTimerContextValue = createContext<RestTimerController | null>(null);

const TICK_MS_RUNNING = 250;

function configuredSecondsFromState(state: RestTimerState, fallback: number): number {
  if (state.status === 'idle') return fallback;
  return Math.max(1, Math.round(state.durationMs / 1000));
}

export function resolveConfiguredDurationSeconds(
  state: RestTimerState,
  configuredDurationSeconds: number,
): number {
  return configuredSecondsFromState(state, configuredDurationSeconds);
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

export function RestTimerProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<RestTimerState>(() => createRestTimerState());
  const [configuredDurationSeconds, setConfiguredDurationSeconds] = useState(
    REST_TIMER_DEFAULT_SECONDS,
  );
  const [appIsActive, setAppIsActive] = useState(() => AppState.currentState === 'active');
  const completionNotifiedRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const syncNow = useCallback(() => {
    const now = Date.now();
    setState((prev) => {
      const next = syncRestTimer(prev, now);
      return next === prev ? prev : next;
    });
  }, []);

  useEffect(() => {
    const handleAppStateChange = (next: AppStateStatus) => {
      const isActive = shouldSyncRestTimerOnAppState(next);
      setAppIsActive(isActive);
      if (isActive) {
        syncNow();
      }
    };
    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      subscription.remove();
    };
  }, [syncNow]);

  useEffect(() => {
    if (state.status !== 'running') return;
    syncNow();
    const id = setInterval(syncNow, TICK_MS_RUNNING);
    return () => clearInterval(id);
  }, [state.status, syncNow]);

  useEffect(() => {
    if (state.status === 'complete') {
      if (shouldNotifyRestTimerCompletion(state.status, appIsActive ? 'active' : 'background', completionNotifiedRef.current)) {
        completionNotifiedRef.current = true;
        try {
          Vibration.vibrate(120);
        } catch {
          // Visual completion remains the fallback when vibration is unavailable.
        }
      }
      return;
    }
    completionNotifiedRef.current = false;
  }, [state.status, appIsActive]);

  const start = useCallback((seconds?: number, context?: RestTimerContext) => {
    const duration = seconds ?? configuredDurationSeconds;
    setConfiguredDurationSeconds(duration);
    completionNotifiedRef.current = false;
    setState(startRestTimer(duration, Date.now(), context));
  }, [configuredDurationSeconds]);

  const pause = useCallback(() => {
    setState((prev) => pauseRestTimer(prev, Date.now()));
  }, []);

  const resume = useCallback(() => {
    completionNotifiedRef.current = false;
    setState((prev) => resumeRestTimer(prev, Date.now()));
  }, []);

  const skip = useCallback(() => {
    completionNotifiedRef.current = false;
    setState(skipRestTimer(createRestTimerState()));
  }, []);

  const reset = useCallback(() => {
    completionNotifiedRef.current = false;
    setState((prev) => resetRestTimer(prev));
  }, []);

  const adjustDuration = useCallback((deltaSeconds: number) => {
    const prev = stateRef.current;
    if (prev.status === 'idle') {
      setConfiguredDurationSeconds((current) => adjustRestTimerDuration(current, deltaSeconds));
      return;
    }
    if (prev.status === 'complete') return;
    const currentSeconds = Math.max(1, Math.round(prev.durationMs / 1000));
    const nextSeconds = adjustRestTimerDuration(currentSeconds, deltaSeconds);
    if (nextSeconds === currentSeconds) return;
    const nextDurationMs = nextSeconds * 1000;
    setConfiguredDurationSeconds(nextSeconds);
    setState((current) => {
      if (current.status === 'idle' || current.status === 'complete') return current;
      const currentSecs = Math.max(1, Math.round(current.durationMs / 1000));
      const nextSecs = adjustRestTimerDuration(currentSecs, deltaSeconds);
      if (nextSecs === currentSecs) return current;
      const nextDurMs = nextSecs * 1000;
      if (current.status === 'paused') {
        return {
          ...current,
          durationMs: nextDurMs,
          remainingMs: Math.min(current.remainingMs, nextDurMs),
        };
      }
      const now = Date.now();
      const deltaMs = (nextSecs - currentSecs) * 1000;
      const nextDeadline = Math.min(now + nextDurMs, Math.max(now, current.deadline + deltaMs));
      return syncRestTimer({ ...current, durationMs: nextDurMs, deadline: nextDeadline }, now);
    });
  }, []);

  const remainingMs = useMemo(() => restTimerRemainingMs(state, Date.now()), [state]);
  // For running state, remainingMs from memo can be stale between ticks; compute live-ish value
  // by depending on state (which updates on tick). The memo is keyed on state so it updates each tick.
  const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));

  const value = useMemo<RestTimerController>(
    () => ({
      state,
      status: state.status,
      remainingMs,
      remainingSeconds,
      configuredDurationSeconds: resolveConfiguredDurationSeconds(state, configuredDurationSeconds),
      start,
      pause,
      resume,
      skip,
      reset,
      adjustDuration,
    }),
    [state, remainingMs, remainingSeconds, configuredDurationSeconds, start, pause, resume, skip, reset, adjustDuration],
  );

  return <RestTimerContextValue.Provider value={value}>{children}</RestTimerContextValue.Provider>;
}

export function useRestTimer(): RestTimerController {
  const value = useContext(RestTimerContextValue);
  if (!value) {
    throw new Error('useRestTimer must be used within RestTimerProvider');
  }
  return value;
}

export function useRestTimerOptional(): RestTimerController | null {
  return useContext(RestTimerContextValue);
}

export function formatRestTimerRemaining(remainingMs: number): string {
  return formatRestTimerMs(remainingMs);
}
