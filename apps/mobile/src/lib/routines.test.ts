/// <reference types="bun-types" />
import { beforeAll, describe, expect, it, mock } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import type { Exercise, ExerciseDraft, RoutineDetail, RoutineExercise } from './routines';
import type { SessionSnapshot } from './session';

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

describe('routine-builder query identity gating', () => {
  const sampleDetail: RoutineDetail = {
    routine: {
      id: 'r1',
      name: 'Push Day',
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:00:00.000Z',
    },
    exercises: [existing()],
  };
  const sampleExercises: Exercise[] = [
    { id: 'x1', name: 'Squat', normalizedName: 'squat', userId: 'user-a' },
  ];

  function makeClient() {
    return new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 60_000 } },
    });
  }

  function hasAnonymousKey(client: QueryClient) {
    return client
      .getQueryCache()
      .getAll()
      .some((q) => q.queryKey.includes('anonymous'));
  }

  it('keeps routine-builder detail and search queries disabled when user is null or unauthenticated', async () => {
    const client = makeClient();
    const fetchDetailSpy = mock(async () => sampleDetail);
    const searchSpy = mock(async () => sampleExercises);

    for (const snapshot of [
      { status: 'authenticated', user: null },
      { status: 'authenticated', user: { id: '' } },
      { status: 'loading', user: null },
      { status: 'unauthenticated', user: null },
    ] satisfies SessionSnapshot[]) {
      const detailCfg = routines.routineDetailQueryConfig(snapshot, 'r1', fetchDetailSpy);
      const searchCfg = routines.routineSearchQueryConfig(snapshot, true, 'squat', searchSpy);

      expect(detailCfg.userId).toBeNull();
      expect(detailCfg.queryOptions.enabled).toBe(false);
      expect(detailCfg.queryOptions.queryKey).not.toContain('anonymous');

      expect(searchCfg.userId).toBeNull();
      expect(searchCfg.queryOptions.enabled).toBe(false);
      expect(searchCfg.queryOptions.queryKey).not.toContain('anonymous');

      const dObs = new QueryObserver(client, detailCfg.queryOptions);
      const sObs = new QueryObserver(client, searchCfg.queryOptions);
      const unsubD = dObs.subscribe(() => {});
      const unsubS = sObs.subscribe(() => {});
      await Promise.resolve();
      unsubD();
      unsubS();
    }

    // Creating a new routine (no editingId) stays disabled even after identity resolves.
    const newRoutineCfg = routines.routineDetailQueryConfig(
      { status: 'authenticated', user: { id: 'user-a' } },
      undefined,
      fetchDetailSpy,
    );
    expect(newRoutineCfg.queryOptions.enabled).toBe(false);
    expect(newRoutineCfg.queryOptions.queryKey).toEqual(['routines', 'user-a', 'detail', 'new']);

    expect(fetchDetailSpy).not.toHaveBeenCalled();
    expect(searchSpy).not.toHaveBeenCalled();
    expect(hasAnonymousKey(client)).toBe(false);
    client.clear();
  });

  it('enables routine-builder detail query once identity resolves and caches under the user id', async () => {
    const client = makeClient();
    const fetchDetailSpy = mock(async () => sampleDetail);

    const unresolved: SessionSnapshot = { status: 'authenticated', user: null };
    const resolved: SessionSnapshot = { status: 'authenticated', user: { id: 'user-a' } };

    const observer = new QueryObserver(
      client,
      routines.routineDetailQueryConfig(unresolved, 'r1', fetchDetailSpy).queryOptions,
    );

    const done = new Promise<void>((res) => {
      const unsub = observer.subscribe((result) => {
        if (result.status === 'success') {
          unsub();
          res();
        }
      });
    });

    await Promise.resolve();
    expect(fetchDetailSpy).not.toHaveBeenCalled();
    expect(hasAnonymousKey(client)).toBe(false);

    const resolvedCfg = routines.routineDetailQueryConfig(resolved, 'r1', fetchDetailSpy);
    expect(resolvedCfg.queryOptions.enabled).toBe(true);
    expect(resolvedCfg.queryOptions.queryKey).toEqual(['routines', 'user-a', 'detail', 'r1']);

    observer.setOptions(resolvedCfg.queryOptions);
    await done;

    expect(fetchDetailSpy).toHaveBeenCalledTimes(1);
    expect(client.getQueryData<RoutineDetail>(routines.routineKeys.detail('user-a', 'r1'))).toEqual(sampleDetail);
    expect(hasAnonymousKey(client)).toBe(false);
    client.clear();
  });

  it('isolates routine-builder detail keys and cached data between user A and user B', () => {
    const client = makeClient();
    const userADetail: RoutineDetail = {
      ...sampleDetail,
      routine: { ...sampleDetail.routine, name: 'Alice Push' },
    };
    const userBDetail: RoutineDetail = {
      ...sampleDetail,
      routine: { ...sampleDetail.routine, name: 'Bob Push' },
    };

    const cfgA = routines.routineDetailQueryConfig(
      { status: 'authenticated', user: { id: 'user-a' } },
      'r1',
      async () => userADetail,
    );
    const cfgB = routines.routineDetailQueryConfig(
      { status: 'authenticated', user: { id: 'user-b' } },
      'r1',
      async () => userBDetail,
    );

    expect(cfgA.queryOptions.queryKey).not.toEqual(cfgB.queryOptions.queryKey);

    client.setQueryData(cfgA.queryOptions.queryKey, userADetail);
    const observer = new QueryObserver(client, cfgA.queryOptions);
    expect(observer.getCurrentResult().data).toEqual(userADetail);

    observer.setOptions(cfgB.queryOptions);
    expect(observer.getCurrentResult().data).toBeUndefined();
    client.clear();
  });
});
