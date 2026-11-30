/// <reference types="bun-types" />
import { beforeAll, describe, expect, it, mock } from 'bun:test';
import type { ExerciseDraft, RoutineExercise } from './routines';

const secureStore = {
  getItemAsync: mock(async (_key: string) => null as string | null),
  setItemAsync: mock(async (_key: string, _value: string) => {}),
  deleteItemAsync: mock(async (_key: string) => {}),
};

mock.module('expo-constants', () => ({ default: { expoConfig: {} } }));
mock.module('expo-secure-store', () => ({ default: secureStore, ...secureStore }));
Object.assign(globalThis, { __DEV__: false });

type RoutinesModule = typeof import('./routines');
let routines!: RoutinesModule;
beforeAll(async () => {
  routines = await import('./routines');
});

const draft = (overrides: Partial<ExerciseDraft> = {}): ExerciseDraft => ({
  key: 'e1',
  id: 'e1',
  exerciseId: 'x1',
  name: 'Squat',
  position: 0,
  targetSets: '3',
  targetReps: '8',
  targetWeightKg: '100',
  ...overrides,
});

const existing = (overrides: Partial<RoutineExercise> = {}): RoutineExercise => ({
  id: 'e1',
  routineId: 'r1',
  exerciseId: 'x1',
  position: 0,
  targetSets: 3,
  targetReps: '8',
  targetWeightKg: '100.000',
  exercise: { id: 'x1', name: 'Squat' },
  ...overrides,
});

describe('routine form validation', () => {
  it('requires a routine name and trims it', () => {
    expect(routines.routineNameError('   ')).toContain('name');
    expect(routines.routineNameError('Push day')).toBeNull();
    expect(routines.normalizeRoutineName('  Push day  ')).toBe('Push day');
  });

  it('matches backend exercise-name normalization and length', () => {
    expect(routines.normalizeExerciseName('  Barbell   Row ')).toBe('barbell row');
    expect(routines.exerciseNameError('  ')).toContain('exercise');
    expect(routines.exerciseNameError('a'.repeat(121))).toContain('120');
    expect(routines.exerciseNameError('Barbell Row')).toBeNull();
  });

  it('rejects a second copy of the same exercise', () => {
    const drafts = [draft()];
    expect(routines.hasDuplicateExercise(drafts, '  squat  ')).toBe(true);
    expect(routines.hasDuplicateExercise(drafts, 'Squat', 'e1')).toBe(false);
    expect(routines.hasDuplicateExercise(drafts, 'Bench')).toBe(false);
  });

  it('parses optional targets without rewriting ranges', () => {
    expect(routines.parseTargets(draft()).value).toEqual({
      targetSets: 3,
      targetReps: '8',
      targetWeightKg: 100,
    });
    expect(routines.parseTargets(draft({ targetSets: '', targetReps: '6-10', targetWeightKg: '' })).value).toEqual({
      targetReps: '6-10',
    });
    expect(routines.parseTargets(draft({ targetSets: '2.5' })).error).toContain('whole number');
    expect(routines.parseTargets(draft({ targetWeightKg: '-5' })).error).toContain('zero or more');
  });
});

describe('routine change detection', () => {
  it('maps server rows to editable drafts', () => {
    expect(routines.toDraftExercises([existing()])[0]).toMatchObject({
      key: 'e1',
      name: 'Squat',
      targetSets: '3',
      targetReps: '8',
      targetWeightKg: '100',
    });
  });

  it('ignores legacy position gaps but detects real edits', () => {
    const gapped = [
      existing({ position: 2 }),
      existing({
        id: 'e2',
        exerciseId: 'x2',
        position: 5,
        targetSets: null,
        targetReps: null,
        targetWeightKg: null,
        exercise: { id: 'x2', name: 'Bench' },
      }),
    ];
    const drafts = [
      draft(),
      draft({ key: 'e2', id: 'e2', exerciseId: 'x2', name: 'Bench', position: 1, targetSets: '', targetReps: '', targetWeightKg: '' }),
    ];
    const gappedDrafts = [
      draft(),
      draft({ key: 'e2', id: 'e2', exerciseId: 'x2', name: 'Bench', position: 5, targetSets: '', targetReps: '', targetWeightKg: '' }),
    ];

    expect(routines.exercisesEqual(gapped, gappedDrafts)).toBe(true);
    expect(routines.exercisesEqual(gapped, drafts)).toBe(true);
    expect(routines.exercisesEqual(gapped, [draft({ name: 'Front Squat' })])).toBe(false);
    expect(routines.exercisesEqual(gapped, [drafts[1], drafts[0]])).toBe(false);
    expect(routines.exercisesEqual(gapped, [draft({ targetReps: '10' })])).toBe(false);
  });
});

describe('routine error copy', () => {
  it('maps a duplicate exercise to a specific safe message', () => {
    expect(routines.routineErrorMessage({ response: { status: 409 } })).toContain('already in this routine');
    expect(routines.routineErrorMessage({ response: { status: 500 }, message: 'db password' })).toContain('temporarily unavailable');
    expect(routines.routineErrorMessage(undefined)).toContain('Check your connection');
  });
});
