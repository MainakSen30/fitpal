import { api } from './api';
import { resolveAuthenticatedUserId } from './profile';
import type { SessionSnapshot } from './session';

export type Routine = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type Exercise = {
  id: string;
  name: string;
  normalizedName: string;
  userId: string | null;
};

export type RoutineExercise = {
  id: string;
  routineId: string;
  exerciseId: string;
  position: number;
  targetSets: number | null;
  targetReps: string | null;
  targetWeightKg: string | null;
  exercise?: { id: string; name: string } | null;
};

export type RoutineDetail = { routine: Routine; exercises: RoutineExercise[] };

/** Form values stay as strings until save, so the keyboard never rewrites them. */
export type ExerciseDraft = {
  key: string;
  id?: string;
  exerciseId?: string;
  name: string;
  position: number;
  targetSets: string;
  targetReps: string;
  targetWeightKg: string;
};

export type ExerciseTargets = {
  targetSets?: number;
  targetReps?: string;
  targetWeightKg?: number;
};

/** Keys carry the user id so cached rows are never shown to another account. */
export const routineKeys = {
  all: (userId: string) => ['routines', userId] as const,
  list: (userId: string) => [...routineKeys.all(userId), 'list'] as const,
  detail: (userId: string, id: string) => [...routineKeys.all(userId), 'detail', id] as const,
  search: (userId: string, query: string) => [...routineKeys.all(userId), 'search', query] as const,
};

export function routineDetailQueryConfig(
  state: SessionSnapshot,
  routineId: string | undefined,
  queryFn: () => Promise<RoutineDetail> = () => fetchRoutine(routineId as string),
) {
  const userId = resolveAuthenticatedUserId(state);
  return {
    userId,
    queryOptions: {
      queryKey: userId
        ? routineKeys.detail(userId, routineId ?? 'new')
        : (['routines', null, 'detail', routineId ?? 'new'] as const),
      queryFn,
      enabled: Boolean(routineId) && userId !== null,
      staleTime: 30_000,
    },
  };
}

export function routineSearchQueryConfig(
  state: SessionSnapshot,
  entryOpen: boolean,
  searchTerm: string,
  queryFn: () => Promise<Exercise[]> = () => searchExercises(searchTerm),
) {
  const userId = resolveAuthenticatedUserId(state);
  return {
    userId,
    queryOptions: {
      queryKey: userId
        ? routineKeys.search(userId, searchTerm)
        : (['routines', null, 'search', searchTerm] as const),
      queryFn,
      enabled: userId !== null && entryOpen && searchTerm.length >= 2,
      staleTime: 30_000,
    },
  };
}

export async function fetchRoutines(): Promise<Routine[]> {
  const { data } = await api.get<{ routines: Routine[] }>('/routines');
  return data.routines;
}

export async function fetchRoutine(id: string): Promise<RoutineDetail> {
  const { data } = await api.get<RoutineDetail>(`/routines/${id}`);
  return data;
}

export async function searchExercises(search: string): Promise<Exercise[]> {
  const { data } = await api.get<{ exercises: Exercise[] }>('/exercises', { params: { search } });
  return data.exercises;
}

export async function createRoutine(name: string): Promise<Routine> {
  const { data } = await api.post<{ routine: Routine }>('/routines', { name });
  return data.routine;
}

export async function updateRoutineName(id: string, name: string): Promise<void> {
  await api.patch(`/routines/${id}`, { name });
}

export async function deleteRoutine(id: string): Promise<void> {
  await api.delete(`/routines/${id}`);
}

export async function addRoutineExercise(
  routineId: string,
  payload: { exerciseName: string; position: number } & ExerciseTargets,
): Promise<void> {
  await api.post(`/routines/${routineId}/exercises`, payload);
}

export async function deleteRoutineExercise(routineId: string, exerciseId: string): Promise<void> {
  await api.delete(`/routines/${routineId}/exercises/${exerciseId}`);
}

export function normalizeRoutineName(value: string): string {
  return value.trim();
}

export function routineNameError(value: string): string | null {
  return value.trim() ? null : 'Give the routine a name';
}

/** Mirrors the backend's exercise-name normalization. */
export function normalizeExerciseName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function exerciseNameError(value: string): string | null {
  const name = value.trim();
  if (!name) return 'Enter an exercise name';
  if (name.length > 120) return 'Keep exercise names under 120 characters';
  return null;
}

export function hasDuplicateExercise(drafts: ExerciseDraft[], name: string, exceptKey?: string): boolean {
  const normalized = normalizeExerciseName(name);
  return drafts.some((draft) => draft.key !== exceptKey && normalizeExerciseName(draft.name) === normalized);
}

export function parseTargets(
  draft: Pick<ExerciseDraft, 'targetSets' | 'targetReps' | 'targetWeightKg'>,
): { value: ExerciseTargets; error: string | null } {
  const value: ExerciseTargets = {};

  const sets = draft.targetSets.trim();
  if (sets) {
    const parsed = Number(sets);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return { value, error: 'Sets must be a whole number of 1 or more' };
    }
    value.targetSets = parsed;
  }

  const reps = draft.targetReps.trim();
  if (reps) value.targetReps = reps;

  const weight = draft.targetWeightKg.trim();
  if (weight) {
    const parsed = Number(weight);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { value, error: 'Weight must be zero or more' };
    }
    value.targetWeightKg = parsed;
  }

  return { value, error: null };
}

export function toDraftExercises(exercises: RoutineExercise[]): ExerciseDraft[] {
  return exercises.map((item, index) => ({
    key: item.id,
    id: item.id,
    exerciseId: item.exerciseId,
    name: item.exercise?.name ?? '',
    position: index,
    targetSets: item.targetSets == null ? '' : String(item.targetSets),
    targetReps: item.targetReps ?? '',
    targetWeightKg: item.targetWeightKg == null ? '' : String(Number(item.targetWeightKg)),
  }));
}

function sameOptionalNumber(value: string, current: number | null): boolean {
  if (!value.trim()) return current == null;
  return current != null && Number(value) === current;
}

function sameTargets(draft: ExerciseDraft, item: RoutineExercise): boolean {
  const currentWeight = item.targetWeightKg == null ? null : Number(item.targetWeightKg);
  return (
    sameOptionalNumber(draft.targetSets, item.targetSets) &&
    draft.targetReps.trim() === (item.targetReps ?? '') &&
    sameOptionalNumber(draft.targetWeightKg, currentWeight)
  );
}

/**
 * Compares order and editable values, not raw position numbers: the backend
 * allows gaps, so a gap must not force a rewrite.
 */
export function exercisesEqual(existing: RoutineExercise[], drafts: ExerciseDraft[]): boolean {
  if (existing.length !== drafts.length) return false;
  const ordered = [...existing].sort((a, b) => a.position - b.position);

  return drafts.every((draft, index) => {
    const item = ordered[index];
    if (!draft.id || item.id !== draft.id) return false;
    if (normalizeExerciseName(item.exercise?.name ?? '') !== normalizeExerciseName(draft.name)) return false;
    return sameTargets(draft, item);
  });
}

/** User-facing copy never exposes backend messages. */
export function routineErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401 || status === 403) return 'Your session ended. Sign in again to load your routines.';
  if (status && status >= 500) return 'FitPal is temporarily unavailable. Try again.';
  if (status === 409) return 'That exercise is already in this routine.';
  if (status === 400 || status === 422) return 'Check the routine details and try again.';
  if (status) return 'We could not save this routine. Try again.';
  return "Can't reach FitPal. Check your connection and try again.";
}
