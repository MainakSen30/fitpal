/**
 * Pure rest timer engine.
 *
 * The deadline is the source of truth for running timers. Remaining time is
 * derived as Math.max(0, deadline - now), never by decrementing a counter. This
 * keeps the timer correct across JS pauses and background/resume reconciliation.
 */

export const REST_TIMER_DEFAULT_SECONDS = 90;
export const REST_TIMER_MIN_SECONDS = 5;
export const REST_TIMER_MAX_SECONDS = 3600;
export const REST_TIMER_ADJUSTMENT_SECONDS = 15;

export type RestTimerStatus = 'idle' | 'running' | 'paused' | 'complete';

export type RestTimerContext = {
  exerciseName?: string;
  setNumber?: number;
};

type RestTimerActiveBase = {
  /** Configured rest duration for this timer, in milliseconds. */
  durationMs: number;
  context?: RestTimerContext;
};

export type RestTimerIdleState = {
  status: 'idle';
};

export type RestTimerRunningState = RestTimerActiveBase & {
  status: 'running';
  /** Absolute epoch deadline, milliseconds. */
  deadline: number;
};

export type RestTimerPausedState = RestTimerActiveBase & {
  status: 'paused';
  /** Remaining time when paused, milliseconds. */
  remainingMs: number;
};

export type RestTimerCompleteState = RestTimerActiveBase & {
  status: 'complete';
};

export type RestTimerState =
  | RestTimerIdleState
  | RestTimerRunningState
  | RestTimerPausedState
  | RestTimerCompleteState;

export const idleRestTimerState: RestTimerIdleState = { status: 'idle' };

export function createRestTimerState(): RestTimerIdleState {
  return idleRestTimerState;
}

function assertFiniteInteger(value: number, name: string): asserts value is number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`${name} must be a finite integer`);
  }
}

export function assertRestTimerDurationSeconds(seconds: number): number {
  assertFiniteInteger(seconds, 'Rest timer duration');
  if (seconds < REST_TIMER_MIN_SECONDS || seconds > REST_TIMER_MAX_SECONDS) {
    throw new Error(
      `Rest timer duration must be between ${REST_TIMER_MIN_SECONDS} and ${REST_TIMER_MAX_SECONDS} seconds`,
    );
  }
  return seconds;
}

function normalizeContext(context: RestTimerContext | undefined): RestTimerContext | undefined {
  if (!context) return undefined;
  const exerciseName = context.exerciseName?.trim();
  const normalized: RestTimerContext = {
    ...(exerciseName ? { exerciseName } : {}),
    ...(context.setNumber !== undefined ? { setNumber: context.setNumber } : {}),
  };
  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function assertTimestamp(now: number): number {
  if (!Number.isFinite(now)) {
    throw new Error('Timestamp must be a finite number');
  }
  return now;
}

function durationFromSeconds(seconds: number): number {
  return assertRestTimerDurationSeconds(seconds) * 1000;
}

export function restTimerRemainingMs(state: RestTimerState, now: number): number {
  assertTimestamp(now);
  switch (state.status) {
    case 'running':
      return Math.max(0, state.deadline - now);
    case 'paused':
      return Math.max(0, state.remainingMs);
    case 'complete':
    case 'idle':
      return 0;
  }
}

/**
 * Reconcile a timer against a wall-clock timestamp. Only running timers change.
 * A running timer whose deadline has passed becomes complete at zero.
 */
export function syncRestTimer(state: RestTimerState, now: number): RestTimerState {
  assertTimestamp(now);
  if (state.status !== 'running') return state;
  if (now < state.deadline) return state;
  return {
    status: 'complete',
    durationMs: state.durationMs,
    ...(state.context ? { context: state.context } : {}),
  };
}

export function startRestTimer(
  seconds: number | undefined,
  now: number,
  context?: RestTimerContext,
): RestTimerRunningState {
  const durationMs = durationFromSeconds(seconds ?? REST_TIMER_DEFAULT_SECONDS);
  const currentNow = assertTimestamp(now);
  const normalizedContext = normalizeContext(context);
  return {
    status: 'running',
    durationMs,
    deadline: currentNow + durationMs,
    ...(normalizedContext ? { context: normalizedContext } : {}),
  };
}

export function pauseRestTimer(state: RestTimerState, now: number): RestTimerState {
  if (state.status !== 'running') return state;
  return {
    status: 'paused',
    durationMs: state.durationMs,
    remainingMs: restTimerRemainingMs(state, now),
    ...(state.context ? { context: state.context } : {}),
  };
}

export function resumeRestTimer(state: RestTimerState, now: number): RestTimerState {
  if (state.status !== 'paused') return state;
  const currentNow = assertTimestamp(now);
  return {
    status: 'running',
    durationMs: state.durationMs,
    deadline: currentNow + Math.max(0, state.remainingMs),
    ...(state.context ? { context: state.context } : {}),
  };
}

export function skipRestTimer(_state: RestTimerState): RestTimerIdleState {
  return idleRestTimerState;
}

/**
 * Reset restores the configured duration and pauses. It preserves context but
 * never resumes, so the user explicitly chooses when to start counting again.
 */
export function resetRestTimer(state: RestTimerState): RestTimerState {
  if (state.status === 'idle') return state;
  return {
    status: 'paused',
    durationMs: state.durationMs,
    remainingMs: state.durationMs,
    ...(state.context ? { context: state.context } : {}),
  };
}

export function adjustRestTimerDuration(
  seconds: number,
  deltaSeconds: number = REST_TIMER_ADJUSTMENT_SECONDS,
): number {
  assertRestTimerDurationSeconds(seconds);
  assertFiniteInteger(deltaSeconds, 'Rest timer adjustment');
  const next = seconds + deltaSeconds;
  return Math.min(REST_TIMER_MAX_SECONDS, Math.max(REST_TIMER_MIN_SECONDS, next));
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formats remaining milliseconds as MM:SS, or HH:MM:SS when an hour is present.
 * Values are clamped at zero and rounded up to whole seconds so a running timer
 * does not display 00:00 before completion has been reconciled.
 */
export function formatRestTimerMs(ms: number): string {
  if (!Number.isFinite(ms)) {
    throw new Error('Rest timer milliseconds must be a finite number');
  }
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

export function formatRestTimerSeconds(seconds: number): string {
  assertFiniteInteger(seconds, 'Rest timer seconds');
  if (seconds < 0) {
    throw new Error('Rest timer seconds must be non-negative');
  }
  return formatRestTimerMs(seconds * 1000);
}

export function canAutoStartRestTimer(input: {
  setCompleted: boolean;
  hasActiveWorkout: boolean;
}): boolean {
  return input.setCompleted && input.hasActiveWorkout;
}
