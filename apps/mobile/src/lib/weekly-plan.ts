import { api } from './api';
import {
  exerciseNameError,
  hasDuplicateExercise,
  normalizeRoutineName,
  parseTargets,
  type ExerciseDraft,
} from './routines';

export type WeeklyPlanExercise = {
  id: string;
  exerciseId: string;
  name: string;
  position: number;
  targetSets: number | null;
  targetReps: string | null;
  targetWeightKg: string | null;
};

export type WeeklyPlanRoutine = {
  id: string;
  name: string;
  exercises: WeeklyPlanExercise[];
};

export type WeeklyPlanDay = {
  weekday: number;
  routine: WeeklyPlanRoutine | null;
};

export type WeeklyPlan = {
  id: string;
  trainingDays: number;
  updatedAt: string;
  days: WeeklyPlanDay[];
};

export type WeeklyPlanResponse = {
  timezone: string;
  todayDate: string;
  todayWeekday: number;
  plan: WeeklyPlan | null;
};

export type WeeklyPlanPayload = {
  days: {
    weekday: number;
    routine: null | {
      id?: string;
      name: string;
      exercises: {
        exerciseName: string;
        targetSets?: number;
        targetReps?: string;
        targetWeightKg?: number;
      }[];
    };
  }[];
};

/** Editable state keeps rest days' data so toggling a day off never loses a draft. */
export type PlanDayDraft = {
  weekday: number;
  workout: boolean;
  routineId?: string;
  name: string;
  exercises: ExerciseDraft[];
};

export type WeeklyPlanDraft = {
  trainingDays: number;
  days: PlanDayDraft[];
};

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const WEEKDAY_LONG = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export function weekdayLabel(weekday: number, long = false): string {
  const index = Math.min(Math.max(Math.trunc(weekday), 1), 7) - 1;
  return long ? WEEKDAY_LONG[index] : WEEKDAY_LABELS[index];
}

export const weeklyPlanKeys = {
  all: (userId: string) => ['weekly-plan', userId] as const,
  current: (userId: string, timezone: string) => [...weeklyPlanKeys.all(userId), timezone] as const,
};

export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export async function fetchWeeklyPlan(timezone: string): Promise<WeeklyPlanResponse> {
  const { data } = await api.get<WeeklyPlanResponse>('/weekly-plan', { params: { timezone } });
  return data;
}

export async function saveWeeklyPlan(payload: WeeklyPlanPayload): Promise<void> {
  await api.put('/weekly-plan', payload);
}

/**
 * Spread the chosen number of sessions across the week. Three days become
 * Mon/Wed/Fri; the exact days stay editable in the schedule step.
 */
export function defaultWorkoutWeekdays(frequency: number): number[] {
  const count = Math.min(Math.max(Math.trunc(frequency), 1), 7);
  return Array.from({ length: count }, (_, index) => Math.floor((index * 7) / count) + 1);
}

export function emptyPlanDay(weekday: number, workout: boolean): PlanDayDraft {
  return { weekday, workout, name: '', exercises: [] };
}

export function applyFrequency(days: PlanDayDraft[], frequency: number): PlanDayDraft[] {
  const keep = days.filter((day) => day.workout).map((day) => day.weekday).slice(0, frequency);
  if (keep.length < frequency) {
    for (const weekday of defaultWorkoutWeekdays(frequency)) {
      if (keep.length >= frequency) break;
      if (!keep.includes(weekday)) keep.push(weekday);
    }
  }
  const selected = new Set(keep);
  return days.map((day) => ({ ...day, workout: selected.has(day.weekday) }));
}

export function setDayWorkout(days: PlanDayDraft[], weekday: number, workout: boolean): PlanDayDraft[] {
  return days.map((day) => (day.weekday === weekday ? { ...day, workout } : day));
}

export function workoutDayCount(days: PlanDayDraft[]): number {
  return days.filter((day) => day.workout).length;
}

export function validateSchedule(trainingDays: number, days: PlanDayDraft[]): string | null {
  if (trainingDays < 1 || trainingDays > 7) return 'Choose between 1 and 7 workout days';
  const selected = workoutDayCount(days);
  if (selected !== trainingDays) {
    return `Choose exactly ${trainingDays} workout day${trainingDays === 1 ? '' : 's'} (${selected} selected)`;
  }
  return null;
}

export type PlanDraftError = { message: string; weekday: number | null };

export function validatePlanDraft(days: PlanDayDraft[]): PlanDraftError | null {
  const workoutDays = days.filter((day) => day.workout);
  if (workoutDays.length === 0) {
    return { message: 'Choose at least one workout day', weekday: null };
  }

  for (const day of workoutDays) {
    const label = weekdayLabel(day.weekday, true);
    if (!normalizeRoutineName(day.name)) {
      return { message: `Name the ${label} workout`, weekday: day.weekday };
    }
    if (day.exercises.length === 0) {
      return { message: `Add at least one exercise to ${label}`, weekday: day.weekday };
    }
    for (const exercise of day.exercises) {
      const nameError = exerciseNameError(exercise.name);
      if (nameError) return { message: `${label}: ${nameError}`, weekday: day.weekday };
      if (hasDuplicateExercise(day.exercises, exercise.name, exercise.key)) {
        return { message: `${label}: each exercise can appear once`, weekday: day.weekday };
      }
      const targets = parseTargets(exercise);
      if (targets.error) return { message: `${label}: ${targets.error}`, weekday: day.weekday };
    }
  }

  return null;
}

export function buildWeeklyPlanPayload(days: PlanDayDraft[]): WeeklyPlanPayload {
  return {
    days: days.map((day) => ({
      weekday: day.weekday,
      routine: day.workout
        ? {
            ...(day.routineId ? { id: day.routineId } : {}),
            name: normalizeRoutineName(day.name),
            exercises: day.exercises.map((exercise) => ({
              exerciseName: exercise.name.trim(),
              ...parseTargets(exercise).value,
            })),
          }
        : null,
    })),
  };
}

export function planToDraft(plan: WeeklyPlan | null): WeeklyPlanDraft {
  if (!plan) {
    const selected = new Set(defaultWorkoutWeekdays(3));
    return {
      trainingDays: 3,
      days: Array.from({ length: 7 }, (_, index) => emptyPlanDay(index + 1, selected.has(index + 1))),
    };
  }

  return {
    trainingDays: plan.trainingDays,
    days: Array.from({ length: 7 }, (_, index) => {
      const weekday = index + 1;
      const day = plan.days.find((candidate) => candidate.weekday === weekday);
      if (!day?.routine) return emptyPlanDay(weekday, false);

      return {
        weekday,
        workout: true,
        routineId: day.routine.id,
        name: day.routine.name,
        exercises: day.routine.exercises.map((exercise, position) => ({
          key: exercise.id,
          id: exercise.id,
          exerciseId: exercise.exerciseId,
          name: exercise.name,
          position,
          targetSets: exercise.targetSets == null ? '' : String(exercise.targetSets),
          targetReps: exercise.targetReps ?? '',
          targetWeightKg: exercise.targetWeightKg == null ? '' : String(Number(exercise.targetWeightKg)),
        })),
      };
    }),
  };
}

export function totalPlannedSets(routine: WeeklyPlanRoutine): number {
  return routine.exercises.reduce((sum, exercise) => sum + (exercise.targetSets ?? 0), 0);
}

export function exerciseTargetSummary(exercise: WeeklyPlanExercise): string {
  const reps = exercise.targetReps?.trim();
  const setsAndReps =
    exercise.targetSets != null && reps
      ? `${exercise.targetSets} × ${reps}`
      : exercise.targetSets != null
        ? `${exercise.targetSets} sets`
        : reps
          ? `${reps} reps`
          : '';
  const weight = exercise.targetWeightKg == null ? null : Number(exercise.targetWeightKg);
  if (weight == null) return setsAndReps;
  return `${setsAndReps}${setsAndReps ? ' · ' : ''}${weight} kg`;
}

export type ScheduleWorkout = {
  id: string;
  routineId: string | null;
  name: string | null;
  status: 'in_progress' | 'completed';
  startedAt: string;
  completedAt: string | null;
};

export type TodaySchedule = {
  today: WeeklyPlanDay;
  activeWorkout: ScheduleWorkout | null;
  completedToday: boolean;
  nextWorkout: WeeklyPlanDay | null;
};

function localDateKey(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function nextWorkoutAfter(plan: WeeklyPlan, weekday: number): WeeklyPlanDay | null {
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = ((weekday - 1 + offset) % 7) + 1;
    const day = plan.days.find((item) => item.weekday === candidate);
    if (day?.routine) return day;
  }
  return null;
}

export function selectTodaySchedule(
  plan: WeeklyPlan,
  todayWeekday: number,
  todayDate: string,
  timezone: string,
  workouts: ScheduleWorkout[],
): TodaySchedule {
  const today = plan.days.find((day) => day.weekday === todayWeekday) ?? { weekday: todayWeekday, routine: null };
  const activeWorkout =
    workouts
      .filter((workout) => workout.status === 'in_progress')
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
  const completedToday = Boolean(
    today.routine &&
      workouts.some(
        (workout) =>
          workout.status === 'completed' &&
          workout.completedAt !== null &&
          workout.routineId === today.routine?.id &&
          localDateKey(workout.completedAt, timezone) === todayDate,
      ),
  );
  const nextWorkout =
    !activeWorkout && (!today.routine || completedToday) ? nextWorkoutAfter(plan, todayWeekday) : null;

  return { today, activeWorkout, completedToday, nextWorkout };
}

export function weeklyPlanErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401 || status === 403) return 'Your session ended. Sign in again to load your weekly plan.';
  if (status && status >= 500) return 'FitPal is temporarily unavailable. Try again.';
  if (status) return 'We could not load your weekly plan. Try again.';
  return "Can't reach FitPal. Check your connection and try again.";
}
