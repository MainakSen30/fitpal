/// <reference types="bun-types" />
import { beforeAll, describe, expect, it, mock } from 'bun:test';
import type {
  CompletedWorkout,
  ExercisePerformanceSession,
  LogbookSet,
  OverviewWeek,
  PersonalRecord,
} from './logbook';

mock.module('expo-constants', () => ({ default: { expoConfig: {} } }));
mock.module('expo-secure-store', () => {
  const store = {
    getItemAsync: mock(async (_key: string) => null as string | null),
    setItemAsync: mock(async (_key: string, _value: string) => {}),
    deleteItemAsync: mock(async (_key: string) => {}),
  };
  return { default: store, ...store };
});
Object.assign(globalThis, { __DEV__: false });

type LogbookModule = typeof import('./logbook');
let logbook!: LogbookModule;

beforeAll(async () => {
  logbook = await import('./logbook');
});

function completedSet(setNumber: number, reps: number | null, weightKg: number | null): LogbookSet {
  return { setNumber, reps, weightKg, completed: true };
}

function skippedSet(setNumber: number, reps: number | null, weightKg: number | null): LogbookSet {
  return { setNumber, reps, weightKg, completed: false };
}

function session(
  overrides: Partial<ExercisePerformanceSession> & { sets?: LogbookSet[] } = {},
): ExercisePerformanceSession {
  return {
    workoutId: 'w1',
    workoutName: 'Session',
    completedAt: '2026-11-30T10:00:00.000Z',
    exerciseName: 'Bench Press',
    sets: [completedSet(1, 10, 40)],
    heaviestWeightKg: 40,
    totalReps: 10,
    completedSets: 1,
    volumeKg: 400,
    ...overrides,
  };
}

function workout(overrides: Partial<CompletedWorkout> = {}): CompletedWorkout {
  return {
    id: 'w1',
    routineId: null,
    name: 'Push',
    startedAt: '2026-11-30T09:00:00.000Z',
    completedAt: '2026-11-30T10:00:00.000Z',
    exerciseCount: 2,
    completedSetCount: 6,
    totalVolumeKg: 1200,
    ...overrides,
  };
}

function record(overrides: Partial<PersonalRecord> = {}): PersonalRecord {
  return {
    exerciseId: 'e1',
    exerciseName: 'Bench Press',
    recordType: 'heaviest_set',
    value: 100,
    unit: 'kg',
    achievedAt: '2026-11-30T10:00:00.000Z',
    workoutId: 'w1',
    setNumber: 1,
    reps: 5,
    weightKg: 100,
    ...overrides,
  };
}

describe('logbook formatting', () => {
  it('formats weights and volumes in the account unit without mixing', () => {
    expect(logbook.formatWeight(100, 'lb')).toBe('220.5 lb');
    expect(logbook.formatWeight(100, 'kg')).toBe('100 kg');
    expect(logbook.formatVolume(1000, 'kg')).toBe('1,000 kg');
    expect(logbook.formatVolume(50, 'lb')).toBe('110.2 lb');
    expect(logbook.formatReps(1)).toBe('1 rep');
    expect(logbook.formatReps(12)).toBe('12 reps');
  });

  it('formats duration without fake precision', () => {
    expect(logbook.formatDuration(null)).toBeNull();
    expect(logbook.formatDuration(0)).toBeNull();
    expect(logbook.formatDuration(45)).toBe('45 min');
    expect(logbook.formatDuration(60)).toBe('1 hr');
    expect(logbook.formatDuration(95)).toBe('1 hr 35 min');
  });

  it('uses Epley only inside a sane rep range', () => {
    expect(logbook.estimate1RM(100, 10)).toBe(133.333);
    expect(logbook.estimate1RM(100, 1)).toBe(103.333);
    expect(logbook.estimate1RM(100, 0)).toBeNull();
    expect(logbook.estimate1RM(0, 5)).toBeNull();
    expect(logbook.estimate1RM(100, 13)).toBeNull();
  });

  it('filters performed exercises by name without merging identities', () => {
    const exercises = [
      { id: 'a', name: 'Bench Press' },
      { id: 'b', name: 'Bench Press' },
      { id: 'c', name: 'Squat' },
    ];
    expect(logbook.filterExercises(exercises, 'squat')).toEqual([{ id: 'c', name: 'Squat' }]);
    expect(logbook.filterExercises(exercises, 'bench')).toHaveLength(2);
    expect(logbook.filterExercises(exercises, '  ')).toHaveLength(3);
  });
});

describe('logbook session metrics', () => {
  it('counts completed sets only and keeps unweighted work separate', () => {
    const summary = logbook.summarizeSession(
      session({
        sets: [
          completedSet(1, 10, 40),
          completedSet(2, 8, 40),
          completedSet(3, 12, null),
          completedSet(4, null, null),
          skippedSet(5, 20, 100),
        ],
      }),
    );

    expect(summary).toEqual({
      completedSets: 4,
      weightedSets: 2,
      unweightedSets: 1,
      topWeightKg: 40,
      topReps: 10,
      totalReps: 30,
      volumeKg: 720,
    });
  });

  it('uses the rep count at the heaviest weight as the top set', () => {
    const summary = logbook.summarizeSession(
      session({
        sets: [completedSet(1, 10, 40), completedSet(2, 8, 45), completedSet(3, 6, 45)],
      }),
    );
    expect(summary.topWeightKg).toBe(45);
    expect(summary.topReps).toBe(8);
    expect(summary.volumeKg).toBe(400 + 360 + 270);
  });
});

describe('logbook calendar grouping', () => {
  it('groups multiple workouts by local day without double counting', () => {
    const now = new Date('2026-11-30T18:00:00Z');
    const groups = logbook.groupWorkoutsByDay(
      [
        workout({ id: 'a', completedAt: '2026-11-30T16:00:00Z' }),
        workout({ id: 'b', completedAt: '2026-11-30T08:30:00Z' }),
        workout({ id: 'c', completedAt: '2026-11-29T16:00:00Z' }),
      ],
      'America/Los_Angeles',
      now,
    );

    expect(groups.map((group) => group.label)).toEqual(['Today', 'Yesterday']);
    expect(groups[0].key).toBe('2026-11-30');
    expect(groups[0].workouts.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(groups[1].key).toBe('2026-11-29');
  });

  it('uses the local calendar day, not the UTC date', () => {
    const groups = logbook.groupWorkoutsByDay(
      [workout({ completedAt: '2026-11-30T23:30:00Z' })],
      'Asia/Tokyo',
      new Date('2026-12-01T10:00:00Z'),
    );
    expect(groups[0].key).toBe('2026-12-01');
    expect(groups[0].label).toBe('Today');
  });

  it('builds honest date filter ranges', () => {
    const now = new Date('2026-11-30T23:30:00Z');
    expect(logbook.dateFilterRange('all', now, 'UTC')).toEqual({});
    expect(logbook.dateFilterRange('30d', now, 'UTC')).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(logbook.dateFilterRange('90d', now, 'UTC')).toEqual({
      startDate: '2026-09-02',
      endDate: '2026-11-30',
    });
    expect(logbook.dateFilterRange('year', now, 'UTC')).toEqual({
      startDate: '2026-01-01',
      endDate: '2026-11-30',
    });
    expect(logbook.dateFilterRange('30d', now, 'Asia/Tokyo')).toEqual({
      startDate: '2026-11-02',
      endDate: '2026-12-01',
    });
  });
});

describe('logbook comparison', () => {
  it('states a heavier top set at the same reps as an improvement', () => {
    const comparison = logbook.compareSessions(
      session({ sets: [completedSet(1, 10, 45)] }),
      session({ sets: [completedSet(1, 10, 40)] }),
      'kg',
    );
    expect(comparison.tone).toBe('improved');
    expect(comparison.headline).toBe('Heavier top set');
    expect(comparison.detail).toContain('45 kg × 10 vs 40 kg × 10');
  });

  it('does not call a heavier top set an overall gain when session volume falls', () => {
    const comparison = logbook.compareSessions(
      session({
        sets: [completedSet(1, 10, 50), completedSet(2, 8, 50), completedSet(3, 6, 50)],
      }),
      session({
        sets: [completedSet(1, 10, 45), completedSet(2, 9, 45), completedSet(3, 8, 45)],
      }),
      'kg',
    );
    expect(comparison.tone).toBe('mixed');
    expect(comparison.headline).toBe('Heavier top set, lower session volume');
    expect(comparison.detail).toContain('did not add total work');
  });

  it('does not call a lighter, higher-rep set a strength gain', () => {
    const comparison = logbook.compareSessions(
      session({ sets: [completedSet(1, 15, 35)] }),
      session({ sets: [completedSet(1, 10, 40)] }),
      'kg',
    );
    expect(comparison.tone).toBe('mixed');
    expect(comparison.headline).toBe('Lighter top set, more reps');
    expect(comparison.detail).toContain('not a direct strength increase');
  });

  it('recognises more reps at the same weight', () => {
    const comparison = logbook.compareSessions(
      session({ sets: [completedSet(1, 12, 40)] }),
      session({ sets: [completedSet(1, 10, 40)] }),
      'kg',
    );
    expect(comparison.tone).toBe('improved');
    expect(comparison.headline).toBe('More reps at the same weight');
  });

  it('treats one lighter session as a trade-off, not a decline', () => {
    const comparison = logbook.compareSessions(
      session({ sets: [completedSet(1, 8, 40)] }),
      session({ sets: [completedSet(1, 10, 40)] }),
      'kg',
    );
    expect(comparison.tone).toBe('mixed');
    expect(comparison.headline).toBe('Fewer reps at the same weight');
    expect(comparison.detail).toContain('One session is not a trend');
  });

  it('compares unweighted sessions by total reps', () => {
    const comparison = logbook.compareSessions(
      session({ sets: [completedSet(1, 15, null), completedSet(2, 20, null)] }),
      session({ sets: [completedSet(1, 15, null)] }),
      'kg',
    );
    expect(comparison.tone).toBe('improved');
    expect(comparison.headline).toBe('More reps than last time');
  });

  it('refuses to compare weighted and unweighted sessions', () => {
    const comparison = logbook.compareSessions(
      session({ sets: [completedSet(1, 10, 40)] }),
      session({ sets: [completedSet(1, 10, null)] }),
      'kg',
    );
    expect(comparison.tone).toBe('insufficient');
    expect(comparison.headline).toBe('Different kinds of sets');
  });

  it('reports insufficient data without completed sets', () => {
    const comparison = logbook.compareSessions(
      session({ sets: [] }),
      session({ sets: [completedSet(1, 10, 40)] }),
      'kg',
    );
    expect(comparison.tone).toBe('insufficient');
  });
});

describe('logbook trend classification', () => {
  const weighted = (completedAt: string, weightKg: number, reps: number) =>
    session({ workoutId: completedAt, completedAt, sets: [completedSet(1, reps, weightKg)] });

  it('needs three comparable sessions', () => {
    const trend = logbook.classifyTrend(
      [weighted('2026-11-20T10:00:00Z', 45, 10), weighted('2026-11-10T10:00:00Z', 40, 10)],
      'kg',
    );
    expect(trend.kind).toBe('insufficient');
  });

  it('labels two consecutive strength increases as improving', () => {
    const trend = logbook.classifyTrend(
      [
        weighted('2026-11-30T10:00:00Z', 50, 8),
        weighted('2026-11-20T10:00:00Z', 45, 8),
        weighted('2026-11-10T10:00:00Z', 40, 8),
      ],
      'kg',
    );
    expect(trend.kind).toBe('improving');
    expect(trend.detail).toContain('rose across the last three sessions');
  });

  it('labels two consecutive drops as declining', () => {
    const trend = logbook.classifyTrend(
      [
        weighted('2026-11-30T10:00:00Z', 40, 8),
        weighted('2026-11-20T10:00:00Z', 45, 8),
        weighted('2026-11-10T10:00:00Z', 50, 8),
      ],
      'kg',
    );
    expect(trend.kind).toBe('declining');
  });

  it('reports a mixed pattern instead of forcing a trend', () => {
    const trend = logbook.classifyTrend(
      [
        weighted('2026-11-30T10:00:00Z', 40, 8),
        weighted('2026-11-20T10:00:00Z', 50, 8),
        weighted('2026-11-10T10:00:00Z', 45, 8),
      ],
      'kg',
    );
    expect(trend.kind).toBe('mixed');
  });

  it('reports maintaining inside a 2% band', () => {
    const trend = logbook.classifyTrend(
      [
        weighted('2026-11-30T10:00:00Z', 50, 8),
        weighted('2026-11-20T10:00:00Z', 50, 8),
        weighted('2026-11-10T10:00:00Z', 50, 8),
      ],
      'kg',
    );
    expect(trend.kind).toBe('maintaining');
  });

  it('uses total reps for unweighted exercises', () => {
    const unweighted = (completedAt: string, reps: number) =>
      session({ completedAt, sets: [completedSet(1, reps, null)] });
    const trend = logbook.classifyTrend(
      [
        unweighted('2026-11-30T10:00:00Z', 25),
        unweighted('2026-11-20T10:00:00Z', 20),
        unweighted('2026-11-10T10:00:00Z', 15),
      ],
      'kg',
    );
    expect(trend.kind).toBe('improving');
    expect(trend.detail).toContain('15 reps → 20 reps → 25 reps');
  });

  it('refuses to mix weighted and unweighted sessions in a trend', () => {
    const trend = logbook.classifyTrend(
      [
        session({ completedAt: '2026-11-30T10:00:00Z', sets: [completedSet(1, 10, 40)] }),
        session({ completedAt: '2026-11-20T10:00:00Z', sets: [completedSet(1, 10, null)] }),
        session({ completedAt: '2026-11-10T10:00:00Z', sets: [completedSet(1, 10, 40)] }),
      ],
      'kg',
    );
    expect(trend.kind).toBe('insufficient');
  });
});

describe('logbook charts', () => {
  const sessions = [
    session({ completedAt: '2026-11-30T10:00:00Z', sets: [completedSet(1, 10, 50)] }),
    session({ completedAt: '2026-11-20T10:00:00Z', sets: [completedSet(1, 10, 45)] }),
    session({ completedAt: '2026-11-10T10:00:00Z', sets: [completedSet(1, 10, 40)] }),
  ];

  it('orders chart points oldest to newest and labels units', () => {
    const chart = logbook.buildExerciseChart(sessions, 'topWeight', 'kg', 'UTC');
    expect(chart.points.map((point) => point.label)).toEqual(['Nov 10', 'Nov 20', 'Nov 30']);
    expect(chart.points[0].display).toBe('40 kg');
    expect(chart.unitLabel).toBe('kg');
    expect(chart.summary).toContain('across 3 sessions');
  });

  it('converts chart values to the account unit', () => {
    const chart = logbook.buildExerciseChart(sessions, 'topWeight', 'lb', 'UTC');
    expect(chart.points[0].display).toBe('88.2 lb');
    expect(chart.points[0].value).toBeCloseTo(88.1849, 3);
  });

  it('skips sessions with no completed sets for the chosen metric', () => {
    const chart = logbook.buildExerciseChart(
      [
        session({ completedAt: '2026-11-30T10:00:00Z', sets: [completedSet(1, 10, null)] }),
        session({ completedAt: '2026-11-20T10:00:00Z', sets: [completedSet(1, 10, 40)] }),
      ],
      'topWeight',
      'kg',
      'UTC',
    );
    expect(chart.points).toHaveLength(1);
    expect(chart.points[0].display).toBe('40 kg');
  });

  it('shows an honest empty chart summary', () => {
    const chart = logbook.buildExerciseChart([], 'volume', 'kg', 'UTC');
    expect(chart.points).toEqual([]);
    expect(chart.summary).toContain('No completed sets');
  });

  it('builds a weekly volume chart in display units', () => {
    const weeks: OverviewWeek[] = [
      { weekStart: '2026-11-16', workouts: 2, activeDays: 2, completedSets: 6, volumeKg: 1000 },
      { weekStart: '2026-11-23', workouts: 1, activeDays: 1, completedSets: 3, volumeKg: 500 },
      { weekStart: '2026-11-30', workouts: 0, activeDays: 0, completedSets: 0, volumeKg: 0 },
    ];
    const chart = logbook.buildVolumeChart(weeks, 'kg');
    expect(chart.points).toHaveLength(3);
    expect(chart.points[0].display).toBe('1,000 kg');
    expect(chart.summary).toContain('1,500 kg');
  });
});

describe('logbook records', () => {
  it('states each record with its load and clearly labels estimates', () => {
    expect(logbook.recordTypeLabel(record())).toBe('Heaviest set');
    expect(logbook.recordValue(record(), 'kg')).toBe('100 kg × 5');

    const repRecord = record({
      recordType: 'highest_reps',
      value: 10,
      unit: 'reps',
      reps: 10,
      weightKg: 100,
    });
    expect(logbook.recordTypeLabel(repRecord)).toBe('Most reps near top load');
    expect(logbook.recordValue(repRecord, 'lb')).toBe('10 reps @ 220.5 lb');

    const bodyweight = record({
      recordType: 'highest_reps',
      value: 20,
      unit: 'reps',
      reps: 20,
      weightKg: null,
    });
    expect(logbook.recordTypeLabel(bodyweight)).toBe('Most reps');
    expect(logbook.recordValue(bodyweight, 'kg')).toBe('20 reps');

    const volume = record({
      recordType: 'highest_volume',
      value: 2260,
      unit: 'kg',
      reps: null,
      weightKg: null,
    });
    expect(logbook.recordValue(volume, 'kg')).toBe('2,260 kg');

    const estimated = record({
      recordType: 'estimated_1rm',
      value: 121,
      unit: 'kg',
    });
    expect(logbook.recordTypeLabel(estimated)).toBe('Estimated 1RM');
    expect(logbook.recordValue(estimated, 'kg')).toBe('~121 kg');
  });

  it('sorts recent records and groups by exercise id, not display name', () => {
    const records = [
      record({ exerciseId: 'a', exerciseName: 'Bench Press', achievedAt: '2026-11-01T10:00:00Z' }),
      record({ exerciseId: 'a', exerciseName: 'Bench Press', achievedAt: '2026-11-20T10:00:00Z' }),
      record({ exerciseId: 'b', exerciseName: 'Bench Press', achievedAt: '2026-11-25T10:00:00Z' }),
    ];

    expect(logbook.sortRecordsByRecency(records, 2).map((entry) => entry.achievedAt)).toEqual([
      '2026-11-25T10:00:00Z',
      '2026-11-20T10:00:00Z',
    ]);
    const groups = logbook.groupRecordsByExercise(records);
    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.records.length)).toEqual([2, 1]);
  });
});
