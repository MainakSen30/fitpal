import { api } from './api';

export type Workout = {
  id: string;
  routineId: string | null;
  name: string | null;
  status: 'in_progress' | 'completed';
  startedAt: string;
  completedAt: string | null;
};

export type WorkoutSet = {
  id: string;
  workoutExerciseId: string;
  setNumber: number;
  reps: number | null;
  weightKg: string | null;
  completed: boolean;
};

export type WorkoutExercise = {
  id: string;
  workoutId: string;
  exerciseId: string | null;
  exerciseNameSnapshot: string;
  position: number;
  sets: WorkoutSet[];
};

export type WorkoutDetail = {
  workout: Workout;
  exercises: WorkoutExercise[];
};

export const workoutKeys = {
  all: (userId: string) => ['workout', userId] as const,
  detail: (userId: string, workoutId: string) => [...workoutKeys.all(userId), 'detail', workoutId] as const,
};

export async function fetchWorkout(workoutId: string): Promise<WorkoutDetail> {
  const { data } = await api.get<WorkoutDetail>(`/workouts/${workoutId}`);
  return data;
}

export async function updateWorkoutSet(
  workoutId: string,
  setId: string,
  data: { completed: boolean },
): Promise<void> {
  // Guard: provisional local set IDs must never be sent to server set routes.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(setId)) {
    throw new Error('Workout set id must be a server-issued UUID');
  }
  await api.patch(`/workouts/${workoutId}/sets/${setId}`, data);
}

export async function addWorkoutSet(
  workoutId: string,
  workoutExerciseId: string,
  data: { reps?: number; weightKg?: number } = {},
): Promise<void> {
  await api.post(`/workouts/${workoutId}/sets`, { workoutExerciseId, ...data });
}

export async function completeWorkout(workoutId: string): Promise<void> {
  await api.post(`/workouts/${workoutId}/complete`);
}

export function workoutSetSummary(set: WorkoutSet): string {
  const weight = set.weightKg == null ? null : Number(set.weightKg);
  const parts = [
    weight == null || Number.isNaN(weight) ? null : `${weight} kg`,
    set.reps == null ? null : `${set.reps} reps`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' × ') : 'No target';
}

export function workoutProgress(exercises: WorkoutExercise[]): { completed: number; total: number } {
  const total = exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0);
  const completed = exercises.reduce(
    (sum, exercise) => sum + exercise.sets.filter((set) => set.completed).length,
    0,
  );
  return { completed, total };
}

export function workoutErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401 || status === 403) return 'Your session ended. Sign in again to continue.';
  if (status && status >= 500) return 'FitPal is temporarily unavailable. Try again.';
  if (status === 400) return 'This workout can no longer be changed. Refresh and try again.';
  if (status) return 'We could not update this workout. Try again.';
  return "Can't reach FitPal. Check your connection and try again.";
}
