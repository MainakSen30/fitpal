import type { RestTimerContext } from './rest-timer';
import type { WorkoutExercise } from './workout';

export type SetCompletionEvent = {
  completed: boolean;
  exerciseName?: string;
  setNumber?: number;
};

export function getSetCompletionTimerContext(
  event: SetCompletionEvent,
): RestTimerContext | undefined {
  if (!event.completed) return undefined;
  const exerciseName = event.exerciseName?.trim();
  const context: RestTimerContext = {
    ...(exerciseName ? { exerciseName } : {}),
    ...(typeof event.setNumber === 'number' ? { setNumber: event.setNumber } : {}),
  };
  return Object.keys(context).length > 0 ? context : undefined;
}

export function shouldStartRestTimerAfterSetMutation(event: SetCompletionEvent): boolean {
  return event.completed === true;
}

export function findWorkoutSetContext(
  exercises: WorkoutExercise[],
  setId: string,
): RestTimerContext | undefined {
  for (const exercise of exercises) {
    const set = exercise.sets.find((candidate) => candidate.id === setId);
    if (set) {
      const exerciseName = exercise.exerciseNameSnapshot?.trim();
      return {
        ...(exerciseName ? { exerciseName } : {}),
        setNumber: set.setNumber,
      };
    }
  }
  return undefined;
}
