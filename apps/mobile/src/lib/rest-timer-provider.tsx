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
  shouldDeliverRestTimerCompletionFeedback,
  shouldSyncRestTimerOnAppState,
} from './rest-timer-lifecycle';
import {
  loadRestTimerHydration,
  type RestTimerHydrationError,
  type RestTimerHydrationStatus,
} from './rest-timer-hydration';
import {
  createRestTimerPersistence,
  endRestTimerLogout,
  isRestTimerLogoutBlocked,
  restTimerPersistenceError,
  type RestTimerPersistenceError,
} from './rest-timer-persistence';
import { useSessionSnapshot } from './session';
import type { RestTimerStorage } from './rest-timer-storage';
import { restTimerStorage } from './rest-timer-storage-instance';
import {
  REST_TIMER_DEFAULT_SECONDS,
  adjustRestTimerDuration,
  createRestTimerState,
  formatRestTimerMs,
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
  isHydrated: boolean;
  hydrationStatus: RestTimerHydrationStatus;
  hydrationError: RestTimerHydrationError | null;
  retryHydration: () => void;
  start: (seconds?: number, context?: RestTimerContext) => void;
  pause: () => void;
  resume: () => void;
  skip: () => void;
  reset: () => void;
  adjustDuration: (deltaSeconds: number) => void;
  /** True while a completion is complete in memory but not durably marked. */
  feedbackPending: boolean;
  /** Last failed transition/completion write, for a deliberate retry. */
  persistenceError: RestTimerPersistenceError | null;
  /** Re-persists the current in-memory state with a fresh revision. */
  retryPersistence: () => void;
};

const RestTimerContextValue = createContext<RestTimerController | null>(null);

const TICK_MS_RUNNING = 250;

/**
 * Phase 5.2A: one storage controller for every production provider operation.
 * Phase 5.2B reuses this same instance for transition writes. Phase 5.4 shares
 * it with explicit-logout cleanup so clears are ordered after accepted writes.
 */
export { restTimerStorage };

type RestTimerHydrationState =
  | { status: 'loading'; userId: string | null }
  | { status: 'ready'; userId: string }
  | { status: 'error'; userId: string; error: RestTimerHydrationError };

export function resolveConfiguredDurationSeconds(
  _state: RestTimerState,
  configuredDurationSeconds: number,
): number {
  return configuredDurationSeconds;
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

export function RestTimerProvider({
  children,
  storage = restTimerStorage,
}: {
  children: React.ReactNode;
  storage?: RestTimerStorage;
}) {
  const sessionState = useSessionSnapshot();
  const authenticatedUserId =
    sessionState.status === 'authenticated' && sessionState.user?.id
      ? sessionState.user.id
      : null;
  // Revision allocation is a separate responsibility from storage serialization
  // and from the provider's hydration/identity guards. See rest-timer-persistence.
  const persistence = useMemo(
    () => createRestTimerPersistence({ storage, now: () => Date.now() }),
    [storage],
  );

  const [state, setState] = useState<RestTimerState>(() => createRestTimerState());
  const [configuredDurationSeconds, setConfiguredDurationSeconds] = useState(
    REST_TIMER_DEFAULT_SECONDS,
  );
  const [appIsActive, setAppIsActive] = useState(() => AppState.currentState === 'active');
  const [hydration, setHydration] = useState<RestTimerHydrationState>({
    status: 'loading',
    userId: null,
  });
  const [feedbackPending, setFeedbackPending] = useState(false);
  const [persistenceError, setPersistenceError] = useState<RestTimerPersistenceError | null>(null);

  const hydrationRunRef = useRef(0);
  // Timer/configured/app-state refs are written at the same moment as their
  // React state, so handlers and async results always see the committed value.
  const stateRef = useRef(state);
  const configuredDurationRef = useRef(configuredDurationSeconds);
  const activeUserIdRef = useRef<string | null>(null);
  activeUserIdRef.current = authenticatedUserId;
  /** Set only after hydration finishes for the active user; blocks all writes. */
  const readyUserIdRef = useRef<string | null>(null);
  const appIsActiveRef = useRef(appIsActive);

  /**
   * Incremented by every explicit transition and identity change. A completion
   * write may only deliver feedback while its captured generation is current.
   */
  const transitionGenerationRef = useRef(0);
  const completionRestoredRef = useRef(false);
  const feedbackDeliveredRef = useRef(false);
  const completionNotifiedRef = useRef(false);
  const feedbackPendingRef = useRef(feedbackPending);

  const updateFeedbackPending = useCallback((next: boolean) => {
    feedbackPendingRef.current = next;
    setFeedbackPending(next);
  }, []);

  const updatePersistenceError = useCallback((next: RestTimerPersistenceError | null) => {
    setPersistenceError(next);
  }, []);

  const resetCompletionState = useCallback(() => {
    completionRestoredRef.current = false;
    feedbackDeliveredRef.current = false;
    completionNotifiedRef.current = false;
    if (feedbackPendingRef.current) updateFeedbackPending(false);
  }, [updateFeedbackPending]);

  const persistTransition = useCallback(
    (next: RestTimerState) => {
      const userId = activeUserIdRef.current;
      if (!userId || readyUserIdRef.current !== userId) return;
      void persistence
        .persist({
          userId,
          state: next,
          configuredDurationSeconds: configuredDurationRef.current,
        })
        .then((result) => {
          if (isRestTimerLogoutBlocked(userId)) return;
          if (activeUserIdRef.current !== userId) return;
          updatePersistenceError(restTimerPersistenceError(result));
        });
    },
    [persistence, updatePersistenceError],
  );

  const persistCompletion = useCallback(
    (completeState: RestTimerState, options: { restored: boolean }) => {
      const userId = activeUserIdRef.current;
      if (!userId || readyUserIdRef.current !== userId) return;
      if (completeState.status !== 'complete') return;

      const generation = transitionGenerationRef.current;
      completionRestoredRef.current = options.restored;
      updateFeedbackPending(true);

      void persistence
        .persist({
          userId,
          state: completeState,
          configuredDurationSeconds: configuredDurationRef.current,
          // Mark-before-vibrate: the durable snapshot always says delivered. If
          // the write fails, nothing vibrates and feedback stays retryable.
          completionFeedbackDelivered: true,
        })
        .then((result) => {
          // A completion that resolves once logout cleanup has begun must not
          // vibrate or feedback for the outgoing session.
          if (isRestTimerLogoutBlocked(userId)) return;
          if (generation !== transitionGenerationRef.current) return;
          if (activeUserIdRef.current !== userId) return;
          if (stateRef.current.status !== 'complete') return;

          const shouldVibrate = shouldDeliverRestTimerCompletionFeedback({
            persistOutcome: result.kind,
            restored: options.restored,
            appState: appIsActiveRef.current ? 'active' : 'background',
            alreadyDelivered:
              feedbackDeliveredRef.current || completionNotifiedRef.current,
            stateStatus: stateRef.current.status,
            persistedUserId: userId,
            activeUserId: activeUserIdRef.current,
            isCurrentGeneration: generation === transitionGenerationRef.current,
          });

          if (result.kind === 'ok') {
            feedbackDeliveredRef.current = true;
            updateFeedbackPending(false);
            updatePersistenceError(null);
            if (shouldVibrate) {
              completionNotifiedRef.current = true;
              try {
                Vibration.vibrate(120);
              } catch {
                // Visual completion remains the fallback when vibration is unavailable.
              }
            }
            return;
          }

          // Keep the completion + notice eligibility recoverable in memory. No
          // tight auto-retry: only a deliberate retryPersistence() or a genuine
          // new transition may try again, with a fresh revision.
          updateFeedbackPending(true);
          const error = restTimerPersistenceError(result);
          if (error) updatePersistenceError(error);
        });
    },
    [persistence, updateFeedbackPending, updatePersistenceError],
  );

  /**
   * Commits an engine transition and persists exactly the transitions that
   * change durable state. Ticks that return the same state object are ignored.
   */
  const commitTransition = useCallback(
    (next: RestTimerState) => {
      const prev = stateRef.current;
      if (next === prev) return;
      stateRef.current = next;
      setState(next);

      if (next.status === 'complete') {
        if (prev.status !== 'complete') {
          persistCompletion(next, { restored: false });
        }
        return;
      }

      resetCompletionState();
      persistTransition(next);
    },
    [persistCompletion, persistTransition, resetCompletionState],
  );

  const runHydration = useCallback(
    (userId: string) => {
      const run = ++hydrationRunRef.current;
      // Invalidate any completion feedback from before a re-hydration/identity
      // change so a late write cannot vibrate for the new session.
      transitionGenerationRef.current += 1;
      readyUserIdRef.current = null;
      setHydration({ status: 'loading', userId });
      void loadRestTimerHydration({
        storage,
        userId,
        now: () => Date.now(),
        isCurrent: () => run === hydrationRunRef.current,
      }).then((outcome) => {
        if (!outcome || run !== hydrationRunRef.current) return;
        if (outcome.kind === 'error') {
          persistence.reset();
          readyUserIdRef.current = null;
          const idle = createRestTimerState();
          stateRef.current = idle;
          setState(idle);
          configuredDurationRef.current = REST_TIMER_DEFAULT_SECONDS;
          setConfiguredDurationSeconds(REST_TIMER_DEFAULT_SECONDS);
          resetCompletionState();
          updatePersistenceError(null);
          setHydration({ status: 'error', userId, error: outcome.reason });
          return;
        }

        // Seed before exposing "ready" so every later transition revision is
        // strictly greater than the restored snapshot's revision.
        persistence.seed(userId, outcome.revision);
        readyUserIdRef.current = userId;
        stateRef.current = outcome.state;
        setState(outcome.state);
        configuredDurationRef.current = outcome.configuredDurationSeconds;
        setConfiguredDurationSeconds(outcome.configuredDurationSeconds);
        resetCompletionState();
        updatePersistenceError(null);
        setHydration({ status: 'ready', userId });

        if (outcome.state.status === 'complete') {
          // A restored pending completion is durably marked but stays silent
          // (Phase 5.2A); it is never allowed to vibrate on restore.
          persistCompletion(outcome.state, { restored: true });
        }
      });
    },
    [
      storage,
      persistence,
      persistCompletion,
      resetCompletionState,
      updatePersistenceError,
    ],
  );

  useEffect(() => {
    hydrationRunRef.current += 1;
    persistence.reset();
    readyUserIdRef.current = null;
    const idle = createRestTimerState();
    stateRef.current = idle;
    setState(idle);
    configuredDurationRef.current = REST_TIMER_DEFAULT_SECONDS;
    setConfiguredDurationSeconds(REST_TIMER_DEFAULT_SECONDS);
    resetCompletionState();
    updatePersistenceError(null);
    if (!authenticatedUserId) {
      // No user-scoped key may be read or written. Stay safely unhydrated until
      // a real ID exists; never fall back to a global or another user's key.
      setHydration({ status: 'loading', userId: null });
      return;
    }
    runHydration(authenticatedUserId);
    // A fresh authenticated session for this user may persist again. This is
    // deliberately here (identity effect) rather than in seed() so a
    // retryHydration during logout cannot re-open writes.
    endRestTimerLogout(authenticatedUserId);
    return () => {
      hydrationRunRef.current += 1;
      transitionGenerationRef.current += 1;
    };
  }, [
    authenticatedUserId,
    runHydration,
    persistence,
    resetCompletionState,
    updatePersistenceError,
  ]);

  const retryHydration = useCallback(() => {
    if (!authenticatedUserId) return;
    runHydration(authenticatedUserId);
  }, [authenticatedUserId, runHydration]);

  const syncNow = useCallback(() => {
    const prev = stateRef.current;
    const next = syncRestTimer(prev, Date.now());
    if (next === prev) return;
    commitTransition(next);
  }, [commitTransition]);

  useEffect(() => {
    const handleAppStateChange = (next: AppStateStatus) => {
      const isActive = shouldSyncRestTimerOnAppState(next);
      appIsActiveRef.current = isActive;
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

  const start = useCallback(
    (seconds?: number, context?: RestTimerContext) => {
      const duration = seconds ?? configuredDurationRef.current;
      configuredDurationRef.current = duration;
      setConfiguredDurationSeconds(duration);
      transitionGenerationRef.current += 1;
      commitTransition(startRestTimer(duration, Date.now(), context));
    },
    [commitTransition],
  );

  const pause = useCallback(() => {
    const prev = stateRef.current;
    const next = pauseRestTimer(prev, Date.now());
    if (next === prev) return;
    transitionGenerationRef.current += 1;
    commitTransition(next);
  }, [commitTransition]);

  const resume = useCallback(() => {
    const prev = stateRef.current;
    const next = resumeRestTimer(prev, Date.now());
    if (next === prev) return;
    transitionGenerationRef.current += 1;
    commitTransition(next);
  }, [commitTransition]);

  const skip = useCallback(() => {
    transitionGenerationRef.current += 1;
    commitTransition(skipRestTimer(stateRef.current));
  }, [commitTransition]);

  const reset = useCallback(() => {
    const prev = stateRef.current;
    const next = resetRestTimer(prev);
    if (next === prev) return;
    transitionGenerationRef.current += 1;
    commitTransition(next);
  }, [commitTransition]);

  const adjustDuration = useCallback(
    (deltaSeconds: number) => {
      const prev = stateRef.current;
      if (prev.status === 'idle') {
        const nextSeconds = adjustRestTimerDuration(
          configuredDurationRef.current,
          deltaSeconds,
        );
        if (nextSeconds === configuredDurationRef.current) return;
        configuredDurationRef.current = nextSeconds;
        setConfiguredDurationSeconds(nextSeconds);
        // The timer stays idle, so persist the idle representation with the new
        // configured duration rather than skipping the write.
        persistTransition(prev);
        return;
      }
      if (prev.status === 'complete') return;

      const currentSeconds = Math.max(1, Math.round(prev.durationMs / 1000));
      const nextSeconds = adjustRestTimerDuration(currentSeconds, deltaSeconds);
      if (nextSeconds === currentSeconds) return;
      const nextDurationMs = nextSeconds * 1000;
      configuredDurationRef.current = nextSeconds;
      setConfiguredDurationSeconds(nextSeconds);
      transitionGenerationRef.current += 1;

      let next: RestTimerState;
      if (prev.status === 'paused') {
        next = {
          ...prev,
          durationMs: nextDurationMs,
          remainingMs: Math.min(prev.remainingMs, nextDurationMs),
        };
      } else {
        const now = Date.now();
        const deltaMs = (nextSeconds - currentSeconds) * 1000;
        const nextDeadline = Math.min(now + nextDurationMs, Math.max(now, prev.deadline + deltaMs));
        next = syncRestTimer(
          { ...prev, durationMs: nextDurationMs, deadline: nextDeadline },
          now,
        );
      }
      commitTransition(next);
    },
    [commitTransition, persistTransition],
  );

  const retryPersistence = useCallback(() => {
    const userId = activeUserIdRef.current;
    if (!userId || readyUserIdRef.current !== userId) return;
    const current = stateRef.current;
    if (current.status === 'complete') {
      persistCompletion(current, { restored: completionRestoredRef.current });
      return;
    }
    persistTransition(current);
  }, [persistCompletion, persistTransition]);

  const remainingMs = useMemo(() => restTimerRemainingMs(state, Date.now()), [state]);
  // For running state, remainingMs from memo can be stale between ticks; compute live-ish value
  // by depending on state (which updates on tick). The memo is keyed on state so it updates each tick.
  const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));

  // A different user is never considered hydrated, even before the reset effect runs.
  const hydrationStatus: RestTimerHydrationStatus =
    hydration.userId === authenticatedUserId ? hydration.status : 'loading';
  const isHydrated = hydrationStatus === 'ready';
  const hydrationError =
    hydration.status === 'error' && hydration.userId === authenticatedUserId
      ? hydration.error
      : null;

  const value = useMemo<RestTimerController>(
    () => ({
      state,
      status: state.status,
      remainingMs,
      remainingSeconds,
      configuredDurationSeconds: resolveConfiguredDurationSeconds(state, configuredDurationSeconds),
      isHydrated,
      hydrationStatus,
      hydrationError,
      retryHydration,
      start,
      pause,
      resume,
      skip,
      reset,
      adjustDuration,
      feedbackPending,
      persistenceError,
      retryPersistence,
    }),
    [
      state,
      remainingMs,
      remainingSeconds,
      configuredDurationSeconds,
      isHydrated,
      hydrationStatus,
      hydrationError,
      retryHydration,
      start,
      pause,
      resume,
      skip,
      reset,
      adjustDuration,
      feedbackPending,
      persistenceError,
      retryPersistence,
    ],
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
