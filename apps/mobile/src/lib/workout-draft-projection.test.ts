/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  createInMemoryWorkoutDraftStorage,
  createWorkoutDraftStorage,
  createProvisionalSetId,
  WORKOUT_DRAFT_SCHEMA_VERSION,
  workoutDraftStorageKey,
  type WorkoutDraftDocument,
  type WorkoutDraftOperation,
} from './workout-draft-storage';
import {
  describeRejectedOperations,
  draftForWorkout,
  isServerConfirmedOutcome,
  loadWorkoutDraftForProjection,
  projectWorkoutDetail,
  recoverableDraftWorkout,
  workoutDraftProjectionKeys,
} from './workout-draft-projection';
import type { Workout, WorkoutDetail, WorkoutExercise } from './workout';

const USER = 'user-1';
const WORKOUT_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_WORKOUT_ID = '99999999-9999-4999-8999-999999999999';
const EXERCISE_ID = '22222222-2222-4222-8222-222222222222';
const SERVER_SET_ID = '44444444-4444-4444-8444-444444444444';
const ADD_OP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const UPDATE_OP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002';
const SERVER_NEW_SET_ID = '55555555-5555-4555-8555-555555555555';

function workout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: WORKOUT_ID,
    routineId: null,
    name: 'Leg Day',
    status: 'in_progress',
    startedAt: '2024-12-06T10:00:00Z',
    completedAt: null,
    ...overrides,
  };
}

function exercise(overrides: Partial<WorkoutExercise> = {}): WorkoutExercise {
  return {
    id: EXERCISE_ID,
    workoutId: WORKOUT_ID,
    exerciseId: '33333333-3333-4333-8333-333333333333',
    exerciseNameSnapshot: 'Squat',
    position: 0,
    sets: [
      {
        id: SERVER_SET_ID,
        workoutExerciseId: EXERCISE_ID,
        setNumber: 1,
        reps: 5,
        weightKg: '100',
        completed: false,
      },
    ],
    ...overrides,
  };
}

function serverDetail(overrides: Partial<WorkoutDetail> = {}): WorkoutDetail {
  return { workout: workout(), exercises: [exercise()], ...overrides };
}

function draftDocument(overrides: Partial<WorkoutDraftDocument> = {}): WorkoutDraftDocument {
  return {
    schemaVersion: WORKOUT_DRAFT_SCHEMA_VERSION,
    userId: USER,
    revision: 1,
    savedAt: 1_700_000_000_000,
    workoutSnapshot: { workout: workout(), exercises: [exercise()] },
    pendingOperations: [],
    ...overrides,
  };
}

function pendingUpdate(
  overrides: Partial<Extract<WorkoutDraftOperation, { type: 'update-set' }>> = {},
): Extract<WorkoutDraftOperation, { type: 'update-set' }> {
  return {
    type: 'update-set',
    workoutId: WORKOUT_ID,
    setId: SERVER_SET_ID,
    payload: { completed: true },
    clientOpId: UPDATE_OP_ID,
    ...overrides,
  };
}

function pendingAdd(
  overrides: Partial<Extract<WorkoutDraftOperation, { type: 'add-set' }>> = {},
): Extract<WorkoutDraftOperation, { type: 'add-set' }> {
  return {
    type: 'add-set',
    workoutId: WORKOUT_ID,
    workoutExerciseId: EXERCISE_ID,
    payload: { reps: 8 },
    clientOpId: ADD_OP_ID,
    ...overrides,
  };
}

function documentWithAddSet(): WorkoutDraftDocument {
  const op = pendingAdd();
  const provisional = createProvisionalSetId(op.clientOpId);
  return draftDocument({
    workoutSnapshot: {
      workout: workout(),
      exercises: [
        exercise({
          sets: [
            ...exercise().sets,
            {
              id: provisional,
              workoutExerciseId: EXERCISE_ID,
              setNumber: 2,
              reps: 8,
              weightKg: '100',
              completed: false,
            },
          ],
        }),
      ],
    },
    pendingOperations: [op],
  });
}

function ownerStoreFor(userId: string) {
  return {
    getItemAsync: async () => JSON.stringify({ userId }),
    setItemAsync: async () => {},
    deleteItemAsync: async () => {},
  };
}

const NO_OWNER = { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} };

function makeStorage() {
  return createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() });
}

describe('loadWorkoutDraftForProjection', () => {
  it('returns the persisted draft for the matching owner and workout', async () => {
    const storage = makeStorage();
    const doc = draftDocument({ pendingOperations: [pendingUpdate()] });
    expect((await storage.write(doc)).kind).toBe('ok');
    const loaded = await loadWorkoutDraftForProjection({
      userId: USER,
      workoutId: WORKOUT_ID,
      storage,
      ownerStore: ownerStoreFor(USER),
    });
    expect(loaded).toEqual(doc);
  });

  it('returns null when no draft exists', async () => {
    const storage = makeStorage();
    expect(
      await loadWorkoutDraftForProjection({
        userId: USER,
        workoutId: WORKOUT_ID,
        storage,
        ownerStore: ownerStoreFor(USER),
      }),
    ).toBeNull();
  });

  it('fails closed without an owner record', async () => {
    const storage = makeStorage();
    await storage.write(draftDocument());
    expect(
      await loadWorkoutDraftForProjection({
        userId: USER,
        workoutId: WORKOUT_ID,
        storage,
        ownerStore: NO_OWNER,
      }),
    ).toBeNull();
  });

  it('fails closed for a different owner', async () => {
    const storage = makeStorage();
    await storage.write(draftDocument());
    expect(
      await loadWorkoutDraftForProjection({
        userId: USER,
        workoutId: WORKOUT_ID,
        storage,
        ownerStore: ownerStoreFor('user-2'),
      }),
    ).toBeNull();
  });

  it('fails closed for a different workout without deleting the draft', async () => {
    const storage = makeStorage();
    await storage.write(draftDocument());
    expect(
      await loadWorkoutDraftForProjection({
        userId: USER,
        workoutId: OTHER_WORKOUT_ID,
        storage,
        ownerStore: ownerStoreFor(USER),
      }),
    ).toBeNull();
    expect((await storage.read(USER)).kind).toBe('ok');
  });

  it('fails closed for corrupt data and preserves it', async () => {
    const raw = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: raw });
    const key = workoutDraftStorageKey(USER);
    await raw.setItem(key, '{broken');
    expect(
      await loadWorkoutDraftForProjection({
        userId: USER,
        workoutId: WORKOUT_ID,
        storage,
        ownerStore: ownerStoreFor(USER),
      }),
    ).toBeNull();
    expect(await raw.getItem(key)).toBe('{broken');
  });

  it('fails closed for a future schema and preserves it', async () => {
    const raw = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: raw });
    const key = workoutDraftStorageKey(USER);
    await raw.setItem(key, JSON.stringify({ ...draftDocument(), schemaVersion: 2 }));
    expect(
      await loadWorkoutDraftForProjection({
        userId: USER,
        workoutId: WORKOUT_ID,
        storage,
        ownerStore: ownerStoreFor(USER),
      }),
    ).toBeNull();
    expect(await raw.getItem(key)).toContain('"schemaVersion":2');
  });

  it('restores the same projection after a remount with a fresh storage controller', async () => {
    const raw = createInMemoryWorkoutDraftStorage();
    const first = createWorkoutDraftStorage({ asyncStorage: raw });
    const doc = documentWithAddSet();
    expect((await first.write(doc)).kind).toBe('ok');
    const second = createWorkoutDraftStorage({ asyncStorage: raw });
    const loaded = await loadWorkoutDraftForProjection({
      userId: USER,
      workoutId: WORKOUT_ID,
      storage: second,
      ownerStore: ownerStoreFor(USER),
    });
    expect(loaded).toEqual(doc);
  });

  it('restores a persisted rejection warning after remount and drops it when state is gone', async () => {
    const raw = createInMemoryWorkoutDraftStorage();
    const first = createWorkoutDraftStorage({ asyncStorage: raw });
    const rejected = { ...pendingUpdate(), state: 'server_rejected' as const };
    expect((await first.write(draftDocument({ pendingOperations: [rejected] }))).kind).toBe('ok');

    const second = createWorkoutDraftStorage({ asyncStorage: raw });
    const loaded = await loadWorkoutDraftForProjection({
      userId: USER,
      workoutId: WORKOUT_ID,
      storage: second,
      ownerStore: ownerStoreFor(USER),
    });
    expect(projectWorkoutDetail(serverDetail(), loaded)?.rejectedOperations).toHaveLength(1);

    // Another account cannot load this document or see its warning.
    const otherAccount = await loadWorkoutDraftForProjection({
      userId: 'user-2',
      workoutId: WORKOUT_ID,
      storage: second,
      ownerStore: ownerStoreFor('user-2'),
    });
    expect(otherAccount).toBeNull();
    expect(projectWorkoutDetail(serverDetail(), otherAccount)?.rejectedOperations).toEqual([]);

    // Genuinely absent durable state removes the warning.
    expect(
      (
        await first.write(
          draftDocument({ revision: 2, pendingOperations: [] }),
        )
      ).kind,
    ).toBe('ok');
    const third = createWorkoutDraftStorage({ asyncStorage: raw });
    const after = await loadWorkoutDraftForProjection({
      userId: USER,
      workoutId: WORKOUT_ID,
      storage: third,
      ownerStore: ownerStoreFor(USER),
    });
    expect(projectWorkoutDetail(serverDetail(), after)?.rejectedOperations).toEqual([]);
  });
});

describe('projectWorkoutDetail', () => {
  it('preserves server behavior when no draft exists', () => {
    const server = serverDetail();
    const projection = projectWorkoutDetail(server, null);
    expect(projection?.source).toBe('server');
    expect(projection?.detail).toBe(server);
    expect(projection?.rejectedOperations).toEqual([]);
  });

  it('projects a same-user/same-workout snapshot while an update is pending', () => {
    const doc = draftDocument({
      workoutSnapshot: {
        workout: workout(),
        exercises: [exercise({ sets: [{ ...exercise().sets[0], completed: true }] })],
      },
      pendingOperations: [pendingUpdate()],
    });
    const projection = projectWorkoutDetail(serverDetail(), doc);
    expect(projection?.source).toBe('local');
    expect(projection?.detail.exercises[0].sets[0].completed).toBe(true);
  });

  it('projects a pending add-set including its provisional set', () => {
    const doc = documentWithAddSet();
    const projection = projectWorkoutDetail(serverDetail(), doc);
    expect(projection?.source).toBe('local');
    expect(projection?.detail.exercises[0].sets.some((s) => String(s.id).startsWith('local_set:'))).toBe(true);
  });

  it('projects ambiguous, rejected and confirmed-unfinalized operations', () => {
    for (const state of ['ambiguous', 'server_rejected', 'confirmed_unfinalized'] as const) {
      const doc = draftDocument({ pendingOperations: [{ ...pendingUpdate(), state }] });
      expect(projectWorkoutDetail(serverDetail(), doc)?.source).toBe('local');
    }
  });

  it('returns to server data once operations are safely finalized', () => {
    const server = serverDetail();
    const doc = draftDocument({
      workoutSnapshot: {
        workout: workout(),
        exercises: [exercise({ sets: [{ ...exercise().sets[0], completed: true }] })],
      },
      pendingOperations: [],
    });
    const projection = projectWorkoutDetail(server, doc);
    expect(projection?.source).toBe('server');
    expect(projection?.detail).toBe(server);
  });

  it('does not let a stale server refetch roll back a pending local mutation', () => {
    const doc = draftDocument({
      workoutSnapshot: {
        workout: workout(),
        exercises: [exercise({ sets: [{ ...exercise().sets[0], completed: true }] })],
      },
      pendingOperations: [pendingUpdate()],
    });
    const fresh = projectWorkoutDetail(serverDetail(), doc);
    const staleServer = serverDetail({
      exercises: [exercise({ sets: [{ ...exercise().sets[0], completed: false }] })],
    });
    const afterRefetch = projectWorkoutDetail(staleServer, doc);
    expect(afterRefetch?.source).toBe('local');
    expect(afterRefetch?.detail).toEqual(fresh?.detail);
  });

  it('does not project a snapshot for a different workout', () => {
    const doc = draftDocument({
      workoutSnapshot: { workout: workout({ id: OTHER_WORKOUT_ID }), exercises: [] },
      pendingOperations: [pendingUpdate()],
    });
    expect(projectWorkoutDetail(serverDetail(), doc)?.source).toBe('server');
  });

  it('exposes one rejected operation without leaking ids or payloads', () => {
    const rejected = { ...pendingUpdate(), state: 'server_rejected' as const };
    const projection = projectWorkoutDetail(serverDetail(), draftDocument({ pendingOperations: [rejected] }));
    expect(projection?.rejectedOperations).toEqual([rejected]);
    const description = describeRejectedOperations(projection?.rejectedOperations ?? []).join(' ');
    expect(description).toBe('Update set');
    expect(description).not.toContain(UPDATE_OP_ID);
    expect(description).not.toContain('completed');
  });

  it('represents multiple rejected operations with counts', () => {
    const doc = draftDocument({
      pendingOperations: [
        { ...pendingUpdate(), state: 'server_rejected' },
        { ...pendingUpdate(), state: 'server_rejected' },
        { ...pendingAdd(), state: 'server_rejected' },
      ],
    });
    const projection = projectWorkoutDetail(serverDetail(), doc);
    expect(projection?.rejectedOperations).toHaveLength(3);
    expect(describeRejectedOperations(projection?.rejectedOperations ?? [])).toEqual([
      'Update set ×2',
      'Add set',
    ]);
  });

  it('does not mutate the server detail object', () => {
    const server = serverDetail();
    const before = JSON.parse(JSON.stringify(server));
    projectWorkoutDetail(server, draftDocument({ pendingOperations: [pendingUpdate()] }));
    expect(server).toEqual(before);
  });

  it('falls back to the persisted snapshot when server detail is unavailable', () => {
    const projection = projectWorkoutDetail(null, draftDocument());
    expect(projection?.source).toBe('local');
    expect(projection?.detail.workout.id).toBe(WORKOUT_ID);
  });

  it('returns null when there is neither server data nor a draft', () => {
    expect(projectWorkoutDetail(null, null)).toBeNull();
  });
});

describe('offline draft recovery', () => {
  it('recovers an already-started workout after restart without server detail', async () => {
    const raw = createInMemoryWorkoutDraftStorage();
    const beforeRestart = createWorkoutDraftStorage({ asyncStorage: raw });
    const add = pendingAdd();
    const provisional = createProvisionalSetId(add.clientOpId);
    const rejected = {
      ...pendingUpdate(),
      clientOpId: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003',
      state: 'server_rejected' as const,
    };
    const doc = draftDocument({
      workoutSnapshot: {
        workout: workout(),
        exercises: [
          exercise({
            sets: [
              { ...exercise().sets[0], completed: true },
              {
                id: provisional,
                workoutExerciseId: EXERCISE_ID,
                setNumber: 2,
                reps: 8,
                weightKg: '100',
                completed: false,
              },
            ],
          }),
        ],
      },
      pendingOperations: [pendingUpdate(), add, rejected],
    });
    expect((await beforeRestart.write(doc)).kind).toBe('ok');

    // Simulated full restart: fresh storage controller, no server response.
    const afterRestart = createWorkoutDraftStorage({ asyncStorage: raw });
    const loaded = await loadWorkoutDraftForProjection({
      userId: USER,
      storage: afterRestart,
      ownerStore: ownerStoreFor(USER),
    });
    expect(loaded).not.toBeNull();

    const recoveredWorkout = recoverableDraftWorkout(loaded);
    expect(recoveredWorkout?.id).toBe(WORKOUT_ID);
    const scoped = draftForWorkout(loaded, recoveredWorkout?.id ?? null);
    const projection = projectWorkoutDetail(null, scoped);

    expect(projection?.source).toBe('local');
    expect(projection?.detail.workout.id).toBe(WORKOUT_ID);
    const sets = projection?.detail.exercises[0].sets ?? [];
    expect(sets.find((s) => s.id === SERVER_SET_ID)?.completed).toBe(true);
    expect(sets.some((s) => String(s.id).startsWith('local_set:'))).toBe(true);
    expect(projection?.rejectedOperations).toHaveLength(1);
  });

  it('does not recover a completed draft once its operations are finalized', () => {
    expect(
      recoverableDraftWorkout(
        draftDocument({
          workoutSnapshot: { workout: workout({ status: 'completed' }), exercises: [exercise()] },
          pendingOperations: [],
        }),
      ),
    ).toBeNull();
  });

  it('recovers a completed snapshot only while unresolved operations remain', () => {
    const recovered = recoverableDraftWorkout(
      draftDocument({
        workoutSnapshot: { workout: workout({ status: 'completed' }), exercises: [exercise()] },
        pendingOperations: [pendingUpdate()],
      }),
    );
    expect(recovered?.id).toBe(WORKOUT_ID);
  });

  it('has no recoverable workout without a snapshot', () => {
    expect(recoverableDraftWorkout(draftDocument({ workoutSnapshot: null }))).toBeNull();
    expect(recoverableDraftWorkout(null)).toBeNull();
  });

  it('scopes the draft to the displayed workout', () => {
    const doc = draftDocument({ pendingOperations: [pendingUpdate()] });
    expect(draftForWorkout(doc, WORKOUT_ID)).toBe(doc);
    expect(draftForWorkout(doc, OTHER_WORKOUT_ID)).toBeNull();
    expect(draftForWorkout(doc, null)).toBeNull();
  });

  it('scopes an operation-only draft by its operation workout id', () => {
    const doc = draftDocument({ workoutSnapshot: null, pendingOperations: [pendingUpdate()] });
    expect(draftForWorkout(doc, WORKOUT_ID)).toBe(doc);
    expect(draftForWorkout(doc, OTHER_WORKOUT_ID)).toBeNull();
  });
});

describe('projection UI policy helpers', () => {
  it('treats only server-confirmed outcomes as server truth', () => {
    expect(isServerConfirmedOutcome({ kind: 'server-confirmed' })).toBe(true);
    expect(isServerConfirmedOutcome({ kind: 'persisted-pending' })).toBe(false);
    expect(isServerConfirmedOutcome({ kind: 'rejected' })).toBe(false);
  });

  it('scopes query keys by user and workout', () => {
    expect(workoutDraftProjectionKeys.detail(USER, WORKOUT_ID)).not.toEqual(
      workoutDraftProjectionKeys.detail('user-2', WORKOUT_ID),
    );
    expect(workoutDraftProjectionKeys.detail(USER, WORKOUT_ID)).not.toEqual(
      workoutDraftProjectionKeys.detail(USER, OTHER_WORKOUT_ID),
    );
  });
});
