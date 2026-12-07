/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import { findWorkoutSetContext, getSetCompletionTimerContext, shouldStartRestTimerAfterSetMutation } from './workout-rest-timer';
import type { WorkoutExercise } from './workout';

const exercises: WorkoutExercise[] = [
  {
    id: 'we1',
    workoutId: 'w1',
    exerciseId: 'e1',
    exerciseNameSnapshot: 'Bench Press',
    position: 0,
    sets: [
      { id: 's1', workoutExerciseId: 'we1', setNumber: 1, reps: 8, weightKg: '60', completed: false },
      { id: 's2', workoutExerciseId: 'we1', setNumber: 2, reps: 8, weightKg: '60', completed: true },
    ],
  },
  {
    id: 'we2',
    workoutId: 'w1',
    exerciseId: 'e2',
    exerciseNameSnapshot: '  Squat  ',
    position: 1,
    sets: [{ id: 's3', workoutExerciseId: 'we2', setNumber: 3, reps: 5, weightKg: '100', completed: false }],
  },
];

describe('workout rest timer integration helpers', () => {
  it('starts only after genuine successful completion event', () => {
    expect(shouldStartRestTimerAfterSetMutation({ completed: true })).toBe(true);
    expect(shouldStartRestTimerAfterSetMutation({ completed: false })).toBe(false);
  });

  it('builds context only for completion', () => {
    expect(
      getSetCompletionTimerContext({ completed: true, exerciseName: 'Bench Press', setNumber: 2 }),
    ).toEqual({ exerciseName: 'Bench Press', setNumber: 2 });
    expect(
      getSetCompletionTimerContext({ completed: false, exerciseName: 'Bench Press', setNumber: 2 }),
    ).toBeUndefined();
  });

  it('omits blank exercise names but keeps set number', () => {
    expect(getSetCompletionTimerContext({ completed: true, exerciseName: '  ', setNumber: 4 })).toEqual({
      setNumber: 4,
    });
  });

  it('finds context from workout detail by set id', () => {
    expect(findWorkoutSetContext(exercises, 's2')).toEqual({ exerciseName: 'Bench Press', setNumber: 2 });
    expect(findWorkoutSetContext(exercises, 's3')).toEqual({ exerciseName: 'Squat', setNumber: 3 });
  });

  it('returns undefined for unknown set', () => {
    expect(findWorkoutSetContext(exercises, 'missing')).toBeUndefined();
  });
});
