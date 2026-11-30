/// <reference types="bun-types" />
import { beforeAll, describe, expect, it, mock } from 'bun:test';
import type { DashboardWorkout, WeeklyProgress } from './dashboard';

const secureStore = {
  getItemAsync: mock(async (_key: string) => null as string | null),
  setItemAsync: mock(async (_key: string, _value: string) => {}),
  deleteItemAsync: mock(async (_key: string) => {}),
};

mock.module('expo-constants', () => ({ default: { expoConfig: {} } }));
mock.module('expo-secure-store', () => ({ default: secureStore, ...secureStore }));
Object.assign(globalThis, { __DEV__: false });

type DashboardModule = typeof import('./dashboard');
let dashboard!: DashboardModule;
beforeAll(async () => {
  dashboard = await import('./dashboard');
});

const workout = (overrides: Partial<DashboardWorkout>): DashboardWorkout => ({
  id: 'id',
  routineId: null,
  name: 'Session',
  status: 'completed',
  startedAt: '2026-11-23T09:00:00.000Z',
  completedAt: '2026-11-23T09:45:00.000Z',
  ...overrides,
});

const progress: WeeklyProgress = {
  weekStart: '23-11-2026',
  weekEnd: '29-11-2026',
  timezone: 'America/Los_Angeles',
  weightUnit: 'kg',
  current: { completedWorkouts: 2, activeDays: 1, totalSets: 12, totalVolume: 100 },
  previous: { completedWorkouts: 1, totalVolume: 80 },
  comparison: { workoutsChange: 1, volumeChange: 20 },
  exercises: [],
};

describe('dashboard workout selection', () => {
  it('returns the newest in-progress workout and ignores completed ones', () => {
    const workouts = [
      workout({ id: 'old', status: 'in_progress', startedAt: '2026-11-20T09:00:00.000Z', completedAt: null }),
      workout({ id: 'done', startedAt: '2026-11-23T09:00:00.000Z' }),
      workout({ id: 'live', status: 'in_progress', startedAt: '2026-11-24T09:00:00.000Z', completedAt: null }),
    ];

    expect(dashboard.selectActiveWorkout(workouts)?.id).toBe('live');
    expect(dashboard.selectActiveWorkout([workouts[1]])).toBeNull();
  });

  it('returns only completed workouts, newest first, capped at the preview limit', () => {
    const workouts = [
      workout({ id: 'old', completedAt: '2026-11-21T09:00:00.000Z' }),
      workout({ id: 'live', status: 'in_progress', completedAt: null }),
      workout({ id: 'new', completedAt: '2026-11-24T09:00:00.000Z' }),
      workout({ id: 'mid', completedAt: '2026-11-22T09:00:00.000Z' }),
    ];

    expect(dashboard.selectRecentWorkouts(workouts, 2).map((item) => item.id)).toEqual(['new', 'mid']);
  });

});

describe('weekly activity derivation', () => {
  it('uses the backend timezone and counts a day once', () => {
    const workouts = [
      workout({ id: 'a', completedAt: '2026-11-24T05:00:00.000Z' }),
      workout({ id: 'b', completedAt: '2026-11-24T06:00:00.000Z' }),
    ];
    const days = dashboard.buildWeekActivity(progress, workouts, new Date('2026-11-24T18:00:00Z'));

    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({ key: '2026-11-23', label: 'M', completed: true });
    expect(days.filter((day) => day.completed)).toHaveLength(1);
    expect(days[1]).toMatchObject({ key: '2026-11-24', completed: false, isToday: true });
  });

  it('does not mark a day for in-progress workouts or unknown timestamps', () => {
    const workouts = [
      workout({ id: 'live', status: 'in_progress', completedAt: null }),
      workout({ id: 'missing', completedAt: null }),
    ];

    expect(dashboard.buildWeekActivity(progress, workouts).every((day) => !day.completed)).toBe(true);
  });
});

describe('dashboard formatting', () => {
  it('formats duration from real timestamps and rejects missing ones', () => {
    expect(dashboard.formatDuration('2026-11-23T09:00:00.000Z', '2026-11-23T09:45:00.000Z')).toBe('45 min');
    expect(dashboard.formatDuration('2026-11-23T09:00:00.000Z', null)).toBeNull();
  });

  it('uses a contextual greeting and only the first name', () => {
    expect(dashboard.greetingForHour(8)).toBe('Good morning');
    expect(dashboard.greetingForHour(15)).toBe('Good afternoon');
    expect(dashboard.greetingForHour(22)).toBe('Good evening');
    expect(dashboard.firstName('Ada Lovelace')).toBe('Ada');
    expect(dashboard.firstName(null)).toBeNull();
  });

  it('returns safe error messages without backend details', () => {
    expect(dashboard.dashboardErrorMessage({ response: { status: 500 }, message: 'db password leaked' })).toContain('temporarily unavailable');
    expect(dashboard.dashboardErrorMessage({ response: { status: 401 } })).toContain('session ended');
    expect(dashboard.dashboardErrorMessage(undefined)).toContain('Check your connection');
  });
});
