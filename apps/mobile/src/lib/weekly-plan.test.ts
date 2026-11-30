/// <reference types="bun-types" />
import { beforeAll, describe, expect, it, mock } from 'bun:test';
import type {
  WeeklyPlan,
  WeeklyPlanDay,
  WeeklyPlanExercise,
  WeeklyPlanRoutine,
} from './weekly-plan';

const secureStore = {
  getItemAsync: mock(async (_key: string) => null as string | null),
  setItemAsync: mock(async (_key: string, _value: string) => {}),
  deleteItemAsync: mock(async (_key: string) => {}),
};

mock.module('expo-constants', () => ({ default: { expoConfig: {} } }));
mock.module('expo-secure-store', () => ({ default: secureStore, ...secureStore }));
Object.assign(globalThis, { __DEV__: false });

type WeeklyPlanModule = typeof import('./weekly-plan');
let weeklyPlan!: WeeklyPlanModule;
let defaultDays!: ReturnType<WeeklyPlanModule['planToDraft']>['days'];
beforeAll(async () => {
  weeklyPlan = await import('./weekly-plan');
  defaultDays = weeklyPlan.planToDraft(null).days;
});

const exercise = (overrides: Partial<WeeklyPlanExercise> = {}): WeeklyPlanExercise => ({
  id: 're1',
  exerciseId: 'e1',
  name: 'Squat',
  position: 0,
  targetSets: 3,
  targetReps: '5',
  targetWeightKg: '100.000',
  ...overrides,
});

const routine = (overrides: Partial<WeeklyPlanRoutine> = {}): WeeklyPlanRoutine => ({
  id: 'r1',
  name: 'Lower',
  exercises: [exercise()],
  ...overrides,
});

const day = (weekday: number, value: WeeklyPlanRoutine | null): WeeklyPlanDay => ({ weekday, routine: value });

const plan = (days: WeeklyPlanDay[]): WeeklyPlan => ({
  id: 'plan1',
  trainingDays: days.filter((item) => item.routine).length,
  updatedAt: '2026-11-30T09:00:00.000Z',
  days,
});

const week = (workouts: Partial<Record<number, WeeklyPlanRoutine>>) =>
  Array.from({ length: 7 }, (_, index) => day(index + 1, workouts[index + 1] ?? null));

const workout = (overrides: Partial<Parameters<typeof weeklyPlan.selectTodaySchedule>[4][number]> = {}) => ({
  id: 'w1',
  routineId: 'r1',
  name: 'Lower',
  status: 'in_progress' as const,
  startedAt: '2026-11-30T09:00:00.000Z',
  completedAt: null,
  ...overrides,
});

describe('weekly plan weekday mapping', () => {
  it('spreads defaults across stable ISO weekdays', () => {
    expect(weeklyPlan.defaultWorkoutWeekdays(1)).toEqual([1]);
    expect(weeklyPlan.defaultWorkoutWeekdays(3)).toEqual([1, 3, 5]);
    expect(weeklyPlan.defaultWorkoutWeekdays(4)).toEqual([1, 2, 4, 6]);
    expect(weeklyPlan.defaultWorkoutWeekdays(7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(weeklyPlan.weekdayLabel(1)).toBe('Mon');
    expect(weeklyPlan.weekdayLabel(7, true)).toBe('Sunday');
  });
});

describe('weekly plan draft mapping', () => {
  it('maps a saved plan into seven ordered editable days', () => {
    const draft = weeklyPlan.planToDraft(
      plan(
        week({
          1: routine(),
          3: routine({
            id: 'r2',
            name: 'Upper',
            exercises: [
              exercise({ id: 're2', name: 'Bench', position: 0, targetSets: 4, targetReps: '6-8', targetWeightKg: null }),
              exercise({ id: 're3', name: 'Row', position: 1, targetSets: 3, targetReps: '10', targetWeightKg: '60.500' }),
            ],
          }),
        }),
      ),
    );

    expect(draft.trainingDays).toBe(2);
    expect(draft.days.map((item) => item.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(draft.days[0]).toMatchObject({ workout: true, routineId: 'r1', name: 'Lower' });
    expect(draft.days[0].exercises[0]).toMatchObject({
      name: 'Squat',
      targetSets: '3',
      targetReps: '5',
      targetWeightKg: '100',
    });
    expect(draft.days[1]).toMatchObject({ workout: false, name: '', exercises: [] });
    expect(draft.days[2].exercises.map((item) => item.name)).toEqual(['Bench', 'Row']);
    expect(draft.days[2].exercises[1].targetWeightKg).toBe('60.5');
  });

  it('starts a new plan with three sessions and four rest days', () => {
    const draft = weeklyPlan.planToDraft(null);
    expect(draft.trainingDays).toBe(3);
    expect(draft.days.filter((item) => item.workout).map((item) => item.weekday)).toEqual([1, 3, 5]);
    expect(draft.days.filter((item) => !item.workout)).toHaveLength(4);
  });

  it('changes frequency without deleting a day draft that becomes rest', () => {
    const initial = weeklyPlan.planToDraft(null);
    const withMonday = initial.days.map((item) =>
      item.weekday === 1
        ? {
            ...item,
            name: 'Lower',
            exercises: [
              {
                key: 'new-1',
                name: 'Squat',
                position: 0,
                targetSets: '3',
                targetReps: '5',
                targetWeightKg: '100',
              },
            ],
          }
        : item,
    );

    const fewer = weeklyPlan.applyFrequency(withMonday, 2);
    expect(fewer.filter((item) => item.workout).map((item) => item.weekday)).toEqual([1, 3]);
    expect(fewer.find((item) => item.weekday === 5)?.name).toBe('');
    expect(fewer.find((item) => item.weekday === 1)?.exercises).toHaveLength(1);

    const more = weeklyPlan.applyFrequency(fewer, 4);
    expect(more.filter((item) => item.workout).map((item) => item.weekday)).toEqual([1, 2, 3, 4]);
    expect(more.find((item) => item.weekday === 1)?.name).toBe('Lower');
  });

  it('keeps exercises when a day is toggled to rest and back', () => {
    const days = weeklyPlan.planToDraft(null).days;
    const withDraft = days.map((item) =>
      item.weekday === 1
        ? { ...item, name: 'Lower', exercises: [{ key: 'e', name: 'Squat', position: 0, targetSets: '', targetReps: '', targetWeightKg: '' }] }
        : item,
    );

    const rest = weeklyPlan.setDayWorkout(withDraft, 1, false);
    expect(rest[0].workout).toBe(false);
    expect(rest[0].name).toBe('Lower');
    expect(rest[0].exercises).toHaveLength(1);

    const back = weeklyPlan.setDayWorkout(rest, 1, true);
    expect(back[0].workout).toBe(true);
    expect(back[0].exercises).toHaveLength(1);
    expect(back[1].exercises).toHaveLength(0);
  });
});

describe('weekly plan validation', () => {
  const days = () => defaultDays;

  const validDays = () =>
    defaultDays.map((item) =>
      item.workout
        ? {
            ...item,
            name: `Session ${item.weekday}`,
            exercises: [
              {
                key: `seed-${item.weekday}`,
                name: 'Squat',
                position: 0,
                targetSets: '3',
                targetReps: '5',
                targetWeightKg: '',
              },
            ],
          }
        : item,
    );

  it('requires exactly the chosen number of workout days', () => {
    expect(weeklyPlan.validateSchedule(3, days())).toBeNull();
    expect(weeklyPlan.validateSchedule(4, days())).toContain('exactly 4');
    expect(weeklyPlan.validateSchedule(0, days())).toContain('between 1 and 7');
  });

  it('requires a name and at least one exercise on each workout day', () => {
    expect(weeklyPlan.validatePlanDraft(days())?.message).toBe('Name the Monday workout');

    const unnamed = validDays().map((item) => (item.weekday === 1 ? { ...item, name: '' } : item));
    expect(weeklyPlan.validatePlanDraft(unnamed)?.message).toBe('Name the Monday workout');

    const empty = validDays().map((item) => (item.weekday === 1 ? { ...item, exercises: [] } : item));
    expect(weeklyPlan.validatePlanDraft(empty)?.message).toBe('Add at least one exercise to Monday');
  });

  it('rejects duplicate exercises, bad names, and bad targets on the affected day', () => {
    const base = {
      key: 'e1',
      name: 'Squat',
      position: 0,
      targetSets: '3',
      targetReps: '5',
      targetWeightKg: '',
    };
    const withExercises = (exercises: typeof base[]) =>
      validDays().map((item) => (item.weekday === 1 ? { ...item, name: 'Lower', exercises } : item));

    expect(
      weeklyPlan.validatePlanDraft(withExercises([base, { ...base, key: 'e2', name: '  squat  ' }])),
    ).toMatchObject({ message: 'Monday: each exercise can appear once', weekday: 1 });
    expect(
      weeklyPlan.validatePlanDraft(withExercises([{ ...base, name: ' ' }])),
    ).toMatchObject({ message: 'Monday: Enter an exercise name', weekday: 1 });
    expect(
      weeklyPlan.validatePlanDraft(withExercises([{ ...base, targetSets: '2.5' }])),
    ).toMatchObject({ message: 'Monday: Sets must be a whole number of 1 or more', weekday: 1 });

    expect(weeklyPlan.validatePlanDraft(withExercises([base]))).toBeNull();
  });

  it('builds a payload with ids for existing routines and ranges intact', () => {
    const edited = days().map((item) => {
      if (item.weekday === 1) {
        return {
          ...item,
          routineId: 'r1',
          name: '  Lower  ',
          exercises: [
            {
              key: 're1',
              id: 're1',
              name: 'Squat',
              position: 0,
              targetSets: '3',
              targetReps: '6-10',
              targetWeightKg: '100.5',
            },
          ],
        };
      }
      if (item.weekday === 3) {
        return {
          ...item,
          name: 'Upper',
          exercises: [
            {
              key: 'new-1',
              name: 'Bench',
              position: 0,
              targetSets: '',
              targetReps: '',
              targetWeightKg: '',
            },
          ],
        };
      }
      return item;
    });

    const payload = weeklyPlan.buildWeeklyPlanPayload(edited);
    expect(payload.days).toHaveLength(7);
    expect(payload.days[0]).toEqual({
      weekday: 1,
      routine: {
        id: 'r1',
        name: 'Lower',
        exercises: [{ exerciseName: 'Squat', targetSets: 3, targetReps: '6-10', targetWeightKg: 100.5 }],
      },
    });
    expect(payload.days[2]).toEqual({
      weekday: 3,
      routine: { name: 'Upper', exercises: [{ exerciseName: 'Bench' }] },
    });
    expect(payload.days[1]).toEqual({ weekday: 2, routine: null });
  });
});

describe('planned targets', () => {
  it('shows planned sets and targets without inventing volume', () => {
    expect(weeklyPlan.totalPlannedSets(routine())).toBe(3);
    expect(weeklyPlan.exerciseTargetSummary(exercise())).toBe('3 × 5 · 100 kg');
    expect(weeklyPlan.exerciseTargetSummary(exercise({ targetWeightKg: null }))).toBe('3 × 5');
    expect(weeklyPlan.exerciseTargetSummary(exercise({ targetReps: null, targetWeightKg: null }))).toBe('3 sets');
    expect(weeklyPlan.exerciseTargetSummary(exercise({ targetSets: null, targetWeightKg: null }))).toBe('5 reps');
    expect(weeklyPlan.exerciseTargetSummary(exercise({ targetSets: null, targetReps: null, targetWeightKg: null }))).toBe('');
  });
});

describe('today schedule', () => {
  const saved = plan(week({ 1: routine(), 3: routine({ id: 'r2', name: 'Upper' }) }));

  it('finds today and the next scheduled workout', () => {
    const schedule = weeklyPlan.selectTodaySchedule(saved, 2, '2026-12-01', 'UTC', []);
    expect(schedule.today.routine).toBeNull();
    expect(schedule.nextWorkout?.routine?.name).toBe('Upper');
  });

  it('wraps to next Monday after Sunday', () => {
    const schedule = weeklyPlan.selectTodaySchedule(saved, 7, '2026-12-06', 'UTC', []);
    expect(schedule.nextWorkout?.weekday).toBe(1);
  });

  it('matches completion in the plan timezone, not the UTC date', () => {
    const completed = workout({
      status: 'completed',
      completedAt: '2026-11-30T02:00:00.000Z',
    });
    const notToday = weeklyPlan.selectTodaySchedule(saved, 1, '2026-11-30', 'America/Los_Angeles', [completed]);
    expect(notToday.completedToday).toBe(false);

    const today = weeklyPlan.selectTodaySchedule(
      saved,
      1,
      '2026-11-30',
      'America/Los_Angeles',
      [{ ...completed, completedAt: '2026-11-30T20:00:00.000Z' }],
    );
    expect(today.completedToday).toBe(true);
    expect(today.nextWorkout?.routine?.name).toBe('Upper');
  });

  it('shows the active workout and suppresses a next workout', () => {
    const schedule = weeklyPlan.selectTodaySchedule(saved, 1, '2026-11-30', 'UTC', [workout()]);
    expect(schedule.activeWorkout?.id).toBe('w1');
    expect(schedule.nextWorkout).toBeNull();
    expect(schedule.completedToday).toBe(false);
  });

  it('does not call today complete for an in-progress or manually completed workout', () => {
    const manual = workout({ status: 'completed', routineId: null, completedAt: '2026-11-30T10:00:00.000Z' });
    const schedule = weeklyPlan.selectTodaySchedule(saved, 1, '2026-11-30', 'UTC', [manual]);
    expect(schedule.completedToday).toBe(false);
    expect(schedule.nextWorkout).toBeNull();
  });
});
