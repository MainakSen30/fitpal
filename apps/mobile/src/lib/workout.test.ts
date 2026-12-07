/// <reference types="bun-types" />
import { beforeAll, describe, expect, it, mock } from 'bun:test';
import type { WorkoutExercise, WorkoutSet } from './workout';

const secureStore = {
  getItemAsync: mock(async (_key: string) => null as string | null),
  setItemAsync: mock(async (_key: string, _value: string) => {}),
  deleteItemAsync: mock(async (_key: string) => {}),
};

mock.module('expo-constants', () => ({ default: { expoConfig: {} } }));
mock.module('expo-secure-store', () => ({ default: secureStore, ...secureStore }));
Object.assign(globalThis, { __DEV__: false });

type WorkoutModule = typeof import('./workout');
let workout!: WorkoutModule;
beforeAll(async () => {
  workout = await import('./workout');
});

const set = (overrides: Partial<WorkoutSet> = {}): WorkoutSet => ({
  id: 's1',
  workoutExerciseId: 'we1',
  setNumber: 1,
  reps: 5,
  weightKg: '100.000',
  completed: false,
  ...overrides,
});

const exercise = (sets: WorkoutSet[]): WorkoutExercise => ({
  id: 'we1',
  workoutId: 'w1',
  exerciseId: 'e1',
  exerciseNameSnapshot: 'Squat',
  position: 0,
  sets,
});

describe('workout set summary', () => {
  it('shows weight and reps from real set values', () => {
    expect(workout.workoutSetSummary(set())).toBe('100 kg × 5 reps');
    expect(workout.workoutSetSummary(set({ weightKg: null }))).toBe('5 reps');
    expect(workout.workoutSetSummary(set({ reps: null }))).toBe('100 kg');
    expect(workout.workoutSetSummary(set({ reps: null, weightKg: null }))).toBe('No target');
  });
});

describe('workout progress', () => {
  it('counts completed sets across exercises', () => {
    expect(
      workout.workoutProgress([
        exercise([set({ id: 'a', completed: true }), set({ id: 'b' })]),
        exercise([set({ id: 'c', completed: true })]),
      ]),
    ).toEqual({ completed: 2, total: 3 });
    expect(workout.workoutProgress([])).toEqual({ completed: 0, total: 0 });
  });
});

describe('workout errors', () => {
  it('keeps backend details out of user-facing copy', () => {
    expect(workout.workoutErrorMessage({ response: { status: 401 } })).toContain('session ended');
    expect(workout.workoutErrorMessage({ response: { status: 500 } })).toContain('temporarily unavailable');
    expect(workout.workoutErrorMessage({ response: { status: 400 } })).toContain('no longer be changed');
    expect(workout.workoutErrorMessage(undefined)).toContain('Check your connection');
  });
});
