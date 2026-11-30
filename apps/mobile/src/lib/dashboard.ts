import { dateOnlyToIso } from '@fitpal/shared';
import { api } from './api';

export type DashboardWorkout = {
  id: string;
  routineId: string | null;
  name: string | null;
  status: 'in_progress' | 'completed';
  startedAt: string;
  completedAt: string | null;
};

export type WeeklyProgress = {
  weekStart: string;
  weekEnd: string;
  timezone: string;
  weightUnit: 'kg' | 'lb';
  current: {
    completedWorkouts: number;
    activeDays: number;
    totalSets: number;
    totalVolume: number;
  };
  previous: {
    completedWorkouts: number;
    totalVolume: number;
  };
  comparison: {
    workoutsChange: number;
    volumeChange: number;
  };
  exercises: { name: string; sets: number; volume: number }[];
};

/** Keys carry the user id so cached rows are never shown to another account. */
export const dashboardKeys = {
  workouts: (userId: string) => ['dashboard', userId, 'workouts'] as const,
  routines: (userId: string) => ['dashboard', userId, 'routines'] as const,
  weekly: (userId: string) => ['dashboard', userId, 'weekly'] as const,
};

export async function fetchWorkouts(): Promise<DashboardWorkout[]> {
  const { data } = await api.get<{ workouts: DashboardWorkout[] }>('/workouts');
  return data.workouts;
}

/** No timezone is sent: the backend uses the user's configured timezone. */
export async function fetchWeeklyProgress(): Promise<WeeklyProgress> {
  const { data } = await api.get<WeeklyProgress>('/progress/weekly');
  return data;
}

export async function startRoutineWorkout(routineId: string): Promise<void> {
  await api.post(`/routines/${routineId}/start`);
}

export function selectActiveWorkout(workouts: DashboardWorkout[]): DashboardWorkout | null {
  return workouts
    .filter((workout) => workout.status === 'in_progress')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
}

export function selectRecentWorkouts(workouts: DashboardWorkout[], limit = 3): DashboardWorkout[] {
  return workouts
    .filter((workout) => workout.status === 'completed' && workout.completedAt)
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    .slice(0, limit);
}

function localDateKey(value: string | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

export type ActivityDay = {
  key: string;
  label: string;
  completed: boolean;
  isToday: boolean;
};

/** Completed-workout days from real history, keyed in the backend's timezone. */
export function buildWeekActivity(
  progress: WeeklyProgress,
  workouts: DashboardWorkout[],
  now: Date = new Date(),
): ActivityDay[] {
  const activeDays = new Set(
    workouts
      .filter((workout) => workout.status === 'completed' && workout.completedAt)
      .map((workout) => localDateKey(workout.completedAt as string, progress.timezone)),
  );
  const today = localDateKey(now, progress.timezone);
  const start = new Date(`${dateOnlyToIso(progress.weekStart)}T00:00:00Z`);

  return DAY_LABELS.map((label, index) => {
    const date = new Date(start.getTime() + index * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    return { key, label, completed: activeDays.has(key), isToday: key === today };
  });
}

export function formatDuration(startedAt: string, completedAt: string | null): string | null {
  if (!completedAt) return null;
  const minutes = Math.round((new Date(completedAt).getTime() - new Date(startedAt).getTime()) / 60_000);
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  return `${minutes} min`;
}

export function formatWorkoutDate(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(new Date(value));
}

export function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function firstName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed ? trimmed.split(/\s+/)[0] : null;
}

/** User-facing copy never exposes backend messages. */
export function dashboardErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401 || status === 403) return 'Your session ended. Sign in again to load your dashboard.';
  if (status && status >= 500) return 'FitPal is temporarily unavailable. Try again.';
  if (status) return 'We could not load this section. Try again.';
  return "Can't reach FitPal. Check your connection and try again.";
}
