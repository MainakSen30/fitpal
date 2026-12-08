/// <reference types="bun-types" />
import { describe, expect, it, mock } from 'bun:test';
import {
  createInMemoryWorkoutDraftStorage,
  createWorkoutDraftStorage,
  createProvisionalSetId,
  type WorkoutDraftOperation,
} from './workout-draft-storage';
import { createWorkoutMutationCoordinator, type WorkoutServerApi } from './workout-mutation-coordinator';
import type { Workout, WorkoutExercise } from './workout';

function workout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: '11111111-1111-4111-8111-111111111111',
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
    id: '22222222-2222-4222-8222-222222222222',
    workoutId: workout().id,
    exerciseId: '33333333-3333-4333-8333-333333333333',
    exerciseNameSnapshot: 'Squat',
    position: 0,
    sets: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        workoutExerciseId: '22222222-2222-4222-8222-222222222222',
        setNumber: 1,
        reps: 5,
        weightKg: '100',
        completed: false,
      },
    ],
    ...overrides,
  };
}
function snapshot() {
  return { workout: workout(), exercises: [exercise()] };
}

function makeApi(overrides: Partial<WorkoutServerApi> = {}): WorkoutServerApi & { calls: string[] } {
  const calls: string[] = [];
  const base: WorkoutServerApi & { calls: string[] } = {
    calls,
    updateWorkoutSet: mock(async () => {
      calls.push('update');
    }),
    addWorkoutSet: mock(async () => {
      calls.push('add');
      return { id: '55555555-5555-4555-8555-555555555555' };
    }),
    completeWorkout: mock(async () => {
      calls.push('complete');
    }),
  };
  return Object.assign(base, overrides);
}

function ownerStoreFor(userId: string) {
  return {
    getItemAsync: async () => JSON.stringify({ userId }),
    setItemAsync: async () => {},
    deleteItemAsync: async () => {},
  };
}

function makeDeps(overrides: Partial<Parameters<typeof createWorkoutMutationCoordinator>[0]> = {}) {
  const storage = createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() });
  const api = makeApi();
  let now = 1_700_000_000_000;
  let idN = 0;
  const deps = {
    storage,
    api,
    now: () => ++now,
    generateId: () => {
      idN += 1;
      return `aaaaaaaa-aaaa-4aaa-8aaa-${String(idN).padStart(12, '0')}`;
    },
    getConnectivity: () => 'online' as const,
    getServerUserId: () => 'user-1',
    isServerAuthenticated: () => true,
    ownerStore: {
      getItemAsync: async () => JSON.stringify({ userId: 'user-1' }),
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    },
    ...overrides,
  };
  return { deps, storage, api };
}

describe('workout mutation coordinator', () => {
  it('persists update-set before API request and confirms on success', async () => {
    const calls: string[] = [];
    const { deps, storage } = makeDeps({
      api: {
        updateWorkoutSet: mock(async () => {
          calls.push('api');
          const read = await storage.read('user-1');
          calls.push(read.kind === 'ok' ? `pending:${read.document.pendingOperations.length}` : read.kind);
        }),
        addWorkoutSet: mock(async () => undefined),
        completeWorkout: mock(async () => undefined),
      },
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('server-confirmed');
    expect(calls).toEqual(['api', 'pending:1']); // op was persisted before api
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.document.pendingOperations).toHaveLength(0);
      expect(read.document.workoutSnapshot?.exercises[0].sets[0].completed).toBe(true);
    }
  });

  it('persistence failure prevents API request and rejects', async () => {
    const api = makeApi();
    const base = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({
      asyncStorage: {
        ...base,
        setItem: async () => {
          throw new Error('disk full');
        },
      },
    });
    const { deps } = makeDeps({ storage, api });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('rejected');
    expect((api.updateWorkoutSet as ReturnType<typeof mock>).mock.calls.length).toBe(0);
  });

  it('offline retains operation as pending and does not send', async () => {
    const { deps, api, storage } = makeDeps({ getConnectivity: () => 'offline' });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    expect((api.updateWorkoutSet as ReturnType<typeof mock>).mock.calls.length).toBe(0);
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') expect(read.document.pendingOperations).toHaveLength(1);
  });

  it('unknown connectivity retains operation as pending', async () => {
    const { deps, api } = makeDeps({ getConnectivity: () => 'unknown' });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    expect((api.updateWorkoutSet as ReturnType<typeof mock>).mock.calls.length).toBe(0);
  });

  it('older pending operation blocks direct send of newer op (online)', async () => {
    const { deps, api } = makeDeps({ getConnectivity: () => 'offline' });
    const c = createWorkoutMutationCoordinator(deps);
    await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    // now "online"
    (deps as { getConnectivity: () => 'online' | 'offline' | 'unknown' }).getConnectivity = () => 'online';
    const res = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    expect((api.completeWorkout as ReturnType<typeof mock>).mock.calls.length).toBe(0);
    expect((api.updateWorkoutSet as ReturnType<typeof mock>).mock.calls.length).toBe(0);
  });

  it('offline add-set creates stable provisional id and stores it only after persistence', async () => {
    const { deps, storage } = makeDeps({ getConnectivity: () => 'offline' });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, reps: 8, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      const op = read.document.pendingOperations[0];
      expect(op.type).toBe('add-set');
      if (op.type === 'add-set') {
        const provisional = createProvisionalSetId(op.clientOpId);
        const sets = read.document.workoutSnapshot?.exercises[0].sets ?? [];
        expect(sets.some((s) => s.id === provisional)).toBe(true);
      }
    }
  });

  it('update to provisional set stays local and is ordered after add-set', async () => {
    const { deps, api, storage } = makeDeps({ getConnectivity: () => 'offline' });
    const c = createWorkoutMutationCoordinator(deps);
    const add = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, reps: 8, snapshot: snapshot() });
    expect(add.kind).toBe('persisted-pending');
    // get provisional id from snapshot
    const read1 = await storage.read('user-1');
    if (read1.kind !== 'ok' || !read1.document.workoutSnapshot) throw new Error('expected doc');
    const provisional = read1.document.workoutSnapshot.exercises[0].sets.find((s) => String(s.id).startsWith('local_set:'));
    if (!provisional) throw new Error('expected provisional set');
    const provisionalId = provisional.id;
    (deps as { getConnectivity: () => 'online' | 'offline' | 'unknown' }).getConnectivity = () => 'online';
    const upd = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: provisionalId, completed: true, snapshot: read1.document.workoutSnapshot });
    expect(upd.kind).toBe('persisted-pending'); // older pending add-set exists
    expect((api.updateWorkoutSet as ReturnType<typeof mock>).mock.calls.length).toBe(0);
    const read2 = await storage.read('user-1');
    if (read2.kind !== 'ok') throw new Error('expected doc');
    expect(read2.document.pendingOperations.map((o) => o.type)).toEqual(['add-set', 'update-set']);
  });

  it('unknown provisional set is rejected', async () => {
    const { deps } = makeDeps({ getConnectivity: () => 'offline' });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({
      type: 'update-set',
      workoutId: workout().id,
      setId: 'local_set:aaaaaaaa-aaaa-4aaa-8aaa-000000000099',
      completed: true,
      snapshot: snapshot(),
    });
    expect(res.kind).toBe('rejected');
  });

  it('ambiguous network failure retains original operation (no loss)', async () => {
    const { deps, storage } = makeDeps({
      api: makeApi({ updateWorkoutSet: mock(async () => { throw Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }); }) }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected');
    expect(read.document.pendingOperations).toHaveLength(1);
    expect(read.document.pendingOperations[0].type).toBe('update-set');
  });

  it('validation/authorization rejection is not misclassified as offline pending success', async () => {
    const { deps, storage } = makeDeps({
      api: makeApi({ updateWorkoutSet: mock(async () => { throw { response: { status: 400 } }; }) }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('rejected');
    if (res.kind === 'rejected') expect(res.reason).toContain('server-rejected');
    // op remains durable (not silently lost) for inspection
    const read = await storage.read('user-1');
    if (read.kind === 'ok') expect(read.document.pendingOperations).toHaveLength(1);
  });

  it('local owner alone cannot persist a mutation without restricted authorization', async () => {
    const { deps, api, storage } = makeDeps({
      getConnectivity: () => 'online',
      getServerUserId: () => null,
      isServerAuthenticated: () => false,
      ownerStore: {
        getItemAsync: async () => JSON.stringify({ userId: 'user-1' }),
        setItemAsync: async () => {},
        deleteItemAsync: async () => {},
      },
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('rejected');
    if (res.kind === 'rejected') expect(res.reason).toBe('offline-authorization-required');
    expect((api.updateWorkoutSet as ReturnType<typeof mock>).mock.calls.length).toBe(0);
    // Owner scope alone is not authorization and must not create a draft.
    expect((await storage.read('user-1')).kind).toBe('missing');
  });

  it('missing owner rejects safely', async () => {
    const { deps, api } = makeDeps({
      getServerUserId: () => null,
      isServerAuthenticated: () => false,
      ownerStore: { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} },
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('rejected');
    if (res.kind === 'rejected') expect(res.reason).toBe('no-owner');
    expect((api.updateWorkoutSet as ReturnType<typeof mock>).mock.calls.length).toBe(0);
  });

  it('different server-resolved account cannot access another user draft', async () => {
    const { deps } = makeDeps({
      getServerUserId: () => 'user-2',
      isServerAuthenticated: () => true,
      ownerStore: {
        getItemAsync: async () => JSON.stringify({ userId: 'user-1' }),
        setItemAsync: async () => {},
        deleteItemAsync: async () => {},
      },
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('rejected');
    if (res.kind === 'rejected') expect(res.reason).toBe('owner-mismatch');
  });

  it('uses stable clientOpId for add-set sent to server and maps provisional to server id before finalizing', async () => {
    const { deps, api, storage } = makeDeps({ getConnectivity: () => 'online' });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, reps: 8, snapshot: snapshot() });
    expect(res.kind).toBe('server-confirmed');
    const calls = (api.addWorkoutSet as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(calls.length).toBe(1);
    const sent = calls[0][2] as { clientOpId?: string };
    expect(typeof sent.clientOpId).toBe('string');
    expect(sent.clientOpId).toMatch(/^aaaaaaaa-aaaa-4aaa-8aaa-/);
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.document.pendingOperations).toHaveLength(0);
      const sets = read.document.workoutSnapshot?.exercises[0].sets ?? [];
      expect(sets.some((s) => s.id === '55555555-5555-4555-8555-555555555555')).toBe(true);
      expect(sets.some((s) => String(s.id).startsWith('local_set:'))).toBe(false);
    }
  });

  it('concurrent mutations preserve append order and do not corrupt revision', async () => {
    const { deps, storage } = makeDeps({ getConnectivity: () => 'offline' });
    const c = createWorkoutMutationCoordinator(deps);
    const snap = snapshot();
    const [r1, r2] = await Promise.all([
      c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snap }),
      c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snap }),
    ]);
    expect(r1.kind).toBe('persisted-pending');
    expect(r2.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.document.pendingOperations).toHaveLength(2);
      expect(read.document.pendingOperations[0].type).toBe('update-set');
      expect(read.document.pendingOperations[1].type).toBe('complete-workout');
      expect(read.document.revision).toBe(2);
    }
  });

  it('ambiguous earlier operation blocks later API execution when now online', async () => {
    const { deps, api, storage } = makeDeps({
      getConnectivity: () => 'online',
      api: makeApi({ updateWorkoutSet: mock(async () => { throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }); }) }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const first = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(first.kind).toBe('persisted-pending');
    // second should not bypass pending ambiguous op
    (deps as { getConnectivity: () => 'online' | 'offline' | 'unknown' }).getConnectivity = () => 'online';
    (deps.api as { updateWorkoutSet: unknown }).updateWorkoutSet = mock(async () => undefined);
    const second = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
    expect(second.kind).toBe('persisted-pending');
    expect((deps.api.completeWorkout as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(0);
    const read = await storage.read('user-1');
    if (read.kind === 'ok') {
      expect(read.document.pendingOperations.length).toBe(2);
      expect(read.document.pendingOperations[0].state).toBe('ambiguous');
    }
  });

  it('add-set success with missing server id keeps op durable as confirmed_unfinalized (no data loss)', async () => {
    const { deps, storage } = makeDeps({
      getConnectivity: () => 'online',
      api: makeApi({ addWorkoutSet: mock(async () => ({ nope: true } as { id?: string })) as unknown as WorkoutServerApi['addWorkoutSet'] }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, reps: 8, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.document.pendingOperations).toHaveLength(1);
      const op = read.document.pendingOperations[0];
      expect(op.type).toBe('add-set');
      if (op.type === 'add-set') {
        expect(op.state).toBe('confirmed_unfinalized');
        expect(op.clientOpId).toMatch(/^aaaaaaaa-aaaa-4aaa-8aaa-/);
        expect(op.serverSetId).toBeUndefined();
        const provisional = `local_set:${op.clientOpId}`;
        const sets = read.document.workoutSnapshot?.exercises[0].sets ?? [];
        expect(sets.filter((s) => String(s.id).startsWith('local_set:'))).toEqual([
          expect.objectContaining({ id: provisional }),
        ]);
      }
    }
  });

  it('add-set success with malformed server id keeps op durable', async () => {
    const { deps, storage } = makeDeps({
      getConnectivity: () => 'online',
      api: makeApi({ addWorkoutSet: mock(async () => ({ id: 'not-a-uuid' })) as unknown as WorkoutServerApi['addWorkoutSet'] }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    if (read.kind === 'ok') {
      const op = read.document.pendingOperations[0];
      expect(op.state).toBe('confirmed_unfinalized');
      if (op.type === 'add-set') {
        expect(op.serverSetId).toBeUndefined();
        expect(read.document.workoutSnapshot?.exercises[0].sets.some((s) => s.id === `local_set:${op.clientOpId}`)).toBe(true);
      }
    }
  });

  it('add-set success with inconsistent workoutExerciseId keeps op durable', async () => {
    const { deps, storage } = makeDeps({
      getConnectivity: () => 'online',
      api: makeApi({ addWorkoutSet: mock(async () => ({ id: '55555555-5555-4555-8555-555555555555', workoutExerciseId: '99999999-9999-4999-8999-999999999999' })) as unknown as WorkoutServerApi['addWorkoutSet'] }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    if (read.kind === 'ok') {
      const op = read.document.pendingOperations[0];
      expect(op.state).toBe('confirmed_unfinalized');
      if (op.type === 'add-set') {
        // An id that belongs to another exercise is not trusted for reconciliation.
        expect(op.serverSetId).toBeUndefined();
        expect(read.document.workoutSnapshot?.exercises[0].sets.some((s) => s.id === `local_set:${op.clientOpId}`)).toBe(true);
      }
    }
  });

  it('add-set confirmation storage failure does not lose operation', async () => {
    const base = createInMemoryWorkoutDraftStorage();
    let writes = 0;
    const storage = createWorkoutDraftStorage({
      asyncStorage: {
        ...base,
        setItem: async (k: string, v: string) => {
          writes++;
          // allow initial persist (1) but fail confirmation persist (2)
          if (writes >= 2) throw new Error('disk full');
          return base.setItem(k, v);
        },
      },
    });
    const { deps } = makeDeps({
      storage,
      getConnectivity: () => 'online',
      api: makeApi({ addWorkoutSet: mock(async () => ({ id: '55555555-5555-4555-8555-555555555555' })) as unknown as WorkoutServerApi['addWorkoutSet'] }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    expect(read.kind).toBe('ok');
    if (read.kind === 'ok') {
      expect(read.document.pendingOperations).toHaveLength(1);
      // op still present (either original pending or marked confirmed_unfinalized)
      expect(read.document.pendingOperations[0].type).toBe('add-set');
    }
  });

  it('definitive rejection marks op server_rejected and blocks later direct API execution', async () => {
    const { deps, storage } = makeDeps({
      getConnectivity: () => 'online',
      api: makeApi({ updateWorkoutSet: mock(async () => { throw { response: { status: 400 } }; }) }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const first = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(first.kind).toBe('rejected');
    if (first.kind === 'rejected') expect(first.reason).toContain('server-rejected');
    const read = await storage.read('user-1');
    if (read.kind === 'ok') {
      expect(read.document.pendingOperations[0].state).toBe('server_rejected');
    }
    // now try another op while online - must not bypass
    (deps.api as unknown as { updateWorkoutSet: unknown; completeWorkout: unknown }).updateWorkoutSet = mock(async () => undefined);
    (deps.api as unknown as { updateWorkoutSet: unknown; completeWorkout: unknown }).completeWorkout = mock(async () => undefined);
    const second = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
    expect(second.kind).toBe('persisted-pending');
    expect((deps.api.completeWorkout as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(0);
  });

  it('confirmed_unfinalized add-set blocks later direct API execution', async () => {
    const { deps, storage } = makeDeps({
      getConnectivity: () => 'online',
      api: makeApi({ addWorkoutSet: mock(async () => ({ nope: true } as { id?: string })) as unknown as WorkoutServerApi['addWorkoutSet'] }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, reps: 8, snapshot: snapshot() });
    const readMid = await storage.read('user-1');
    if (readMid.kind === 'ok') expect(readMid.document.pendingOperations[0].state).toBe('confirmed_unfinalized');
    // fix api to succeed; next op must still not bypass
    (deps.api as unknown as { addWorkoutSet: (w:string,e:string,d:unknown)=>Promise<unknown>; completeWorkout: unknown }).addWorkoutSet = mock(async () => ({ id: '55555555-5555-4555-8555-555555555555' }));
    (deps.api as unknown as { addWorkoutSet: unknown; completeWorkout: unknown }).completeWorkout = mock(async () => undefined);
    const second = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
    expect(second.kind).toBe('persisted-pending');
    expect((deps.api.completeWorkout as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(0);
  });

  it('add-set confirmation with a valid UUID persists the identity transition exactly once', async () => {
    const { deps, storage } = makeDeps({ getConnectivity: () => 'online' });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, reps: 8, snapshot: snapshot() });
    expect(res.kind).toBe('server-confirmed');
    const read = await storage.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected doc');
    expect(read.document.pendingOperations).toHaveLength(0);
    const sets = read.document.workoutSnapshot?.exercises[0].sets ?? [];
    expect(sets.filter((s) => s.id === '55555555-5555-4555-8555-555555555555')).toHaveLength(1);
    expect(sets.some((s) => String(s.id).startsWith('local_set:'))).toBe(false);
  });

  it('add-set confirmation read failure keeps the original operation and provisional set', async () => {
    const base = createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() });
    let reads = 0;
    const storage = {
      ...base,
      read: async (userId: string) => {
        reads += 1;
        // 1 = initial mutate read, 2 = confirmation read.
        if (reads === 2) {
          return { kind: 'storage-error' as const, operation: 'read' as const, error: new Error('read failed') };
        }
        return base.read(userId);
      },
    };
    const { deps } = makeDeps({
      storage,
      getConnectivity: () => 'online',
      api: makeApi({
        addWorkoutSet: mock(async () => ({ id: '55555555-5555-4555-8555-555555555555' })) as unknown as WorkoutServerApi['addWorkoutSet'],
      }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await base.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected doc');
    expect(read.document.pendingOperations).toHaveLength(1);
    const op = read.document.pendingOperations[0];
    expect(op.type).toBe('add-set');
    if (op.type === 'add-set') {
      expect(op.state).toBeUndefined();
      expect(op.serverSetId).toBeUndefined();
      expect(read.document.workoutSnapshot?.exercises[0].sets.some((s) => s.id === createProvisionalSetId(op.clientOpId))).toBe(true);
    }
  });

  it('add-set confirmation persistence failure keeps identity info and later writes recover', async () => {
    const base = createInMemoryWorkoutDraftStorage();
    let writes = 0;
    const storage = createWorkoutDraftStorage({
      asyncStorage: {
        ...base,
        setItem: async (k: string, v: string) => {
          writes += 1;
          // 1 = initial op persist, 2 = confirmation persist (fails once).
          if (writes === 2) throw new Error('disk full');
          return base.setItem(k, v);
        },
      },
    });
    const { deps } = makeDeps({
      storage,
      getConnectivity: () => 'online',
      api: makeApi({
        addWorkoutSet: mock(async () => ({ id: '55555555-5555-4555-8555-555555555555' })) as unknown as WorkoutServerApi['addWorkoutSet'],
      }),
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected doc');
    const op = read.document.pendingOperations[0];
    expect(op.type).toBe('add-set');
    if (op.type === 'add-set') {
      expect(op.state).toBe('confirmed_unfinalized');
      expect(op.serverSetId).toBe('55555555-5555-4555-8555-555555555555');
      expect(read.document.workoutSnapshot?.exercises[0].sets.some((s) => s.id === createProvisionalSetId(op.clientOpId))).toBe(true);
    }
    // The failed write consumed a revision; a later mutation must still persist.
    const next = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
    expect(next.kind).toBe('persisted-pending');
    const read2 = await storage.read('user-1');
    if (read2.kind !== 'ok') throw new Error('expected doc');
    expect(read2.document.pendingOperations).toHaveLength(2);
  });

  it('add-set confirmation preserves an operation appended while the request was in flight', async () => {
    const { deps, storage } = makeDeps({ getConnectivity: () => 'online' });
    const appendedOpId = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000777';
    (deps.api as WorkoutServerApi).addWorkoutSet = mock(async () => {
      const current = await storage.read('user-1');
      if (current.kind !== 'ok') throw new Error('expected doc');
      const appended: WorkoutDraftOperation = {
        type: 'update-set',
        workoutId: workout().id,
        setId: exercise().sets[0].id,
        payload: { completed: true },
        clientOpId: appendedOpId,
      };
      const written = await storage.write({
        ...current.document,
        revision: current.document.revision + 1,
        savedAt: current.document.savedAt + 1,
        pendingOperations: [...current.document.pendingOperations, appended],
      });
      if (written.kind !== 'ok') throw new Error(`append failed: ${written.kind}`);
      return { id: '55555555-5555-4555-8555-555555555555' };
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('server-confirmed');
    const read = await storage.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected doc');
    expect(read.document.pendingOperations).toHaveLength(1);
    const remaining = read.document.pendingOperations[0];
    expect(remaining.type).toBe('update-set');
    if (remaining.type === 'update-set') expect(remaining.clientOpId).toBe(appendedOpId);
    const sets = read.document.workoutSnapshot?.exercises[0].sets ?? [];
    expect(sets.some((s) => s.id === '55555555-5555-4555-8555-555555555555')).toBe(true);
    expect(sets.some((s) => String(s.id).startsWith('local_set:'))).toBe(false);
  });

  it('repeated confirmation does not duplicate the set or re-create the operation', async () => {
    const { deps, storage } = makeDeps({ getConnectivity: () => 'online' });
    let apiCalls = 0;
    (deps.api as WorkoutServerApi).addWorkoutSet = mock(async () => {
      apiCalls += 1;
      const current = await storage.read('user-1');
      if (current.kind !== 'ok') throw new Error('expected doc');
      const doc = current.document;
      const op = doc.pendingOperations[0];
      if (!op || op.type !== 'add-set') throw new Error('expected add-set op');
      const provisional = createProvisionalSetId(op.clientOpId);
      const written = await storage.write({
        ...doc,
        revision: doc.revision + 1,
        savedAt: doc.savedAt + 1,
        workoutSnapshot: doc.workoutSnapshot
          ? {
              ...doc.workoutSnapshot,
              exercises: doc.workoutSnapshot.exercises.map((ex) => ({
                ...ex,
                sets: ex.sets.map((s) => (s.id === provisional ? { ...s, id: '55555555-5555-4555-8555-555555555555' } : s)),
              })),
            }
          : null,
        pendingOperations: doc.pendingOperations.filter((candidate) => candidate !== op),
      });
      if (written.kind !== 'ok') throw new Error(`finalize failed: ${written.kind}`);
      return { id: '55555555-5555-4555-8555-555555555555' };
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('server-confirmed');
    expect(apiCalls).toBe(1);
    const read = await storage.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected doc');
    expect(read.document.pendingOperations).toHaveLength(0);
    const sets = read.document.workoutSnapshot?.exercises[0].sets ?? [];
    expect(sets.filter((s) => s.id === '55555555-5555-4555-8555-555555555555')).toHaveLength(1);
    expect(sets.some((s) => String(s.id).startsWith('local_set:'))).toBe(false);
  });

  for (const status of [404, 409, 422]) {
    it(`definitive ${status} is represented as a durable server rejection`, async () => {
      const completeWorkout = mock(async () => undefined);
      const { deps, storage } = makeDeps({
        getConnectivity: () => 'online',
        api: makeApi({
          updateWorkoutSet: mock(async () => {
            throw { response: { status } };
          }),
          completeWorkout,
        }),
      });
      const c = createWorkoutMutationCoordinator(deps);
      const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
      expect(res.kind).toBe('rejected');
      const read = await storage.read('user-1');
      if (read.kind !== 'ok') throw new Error('expected doc');
      expect(read.document.pendingOperations).toHaveLength(1);
      const op = read.document.pendingOperations[0];
      expect(op.type).toBe('update-set');
      expect(op.state).toBe('server_rejected');
      if (op.type === 'update-set') {
        expect(op.setId).toBe(exercise().sets[0].id);
        expect(op.payload).toEqual({ completed: true });
      }
      const second = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
      expect(second.kind).toBe('persisted-pending');
      expect(completeWorkout.mock.calls.length).toBe(0);
    });
  }

  it('a server-confirmed operation stops blocking later direct API execution', async () => {
    const { deps } = makeDeps({ getConnectivity: () => 'online' });
    const c = createWorkoutMutationCoordinator(deps);
    const first = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(first.kind).toBe('server-confirmed');
    const second = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
    expect(second.kind).toBe('server-confirmed');
    expect((deps.api.completeWorkout as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(1);
  });

  it('keeps per-user queues isolated when one user has an in-flight request', async () => {
    const sharedStorage = createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() });
    let releaseFirst!: () => void;
    const firstCanFinish = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let firstStarted!: () => void;
    const firstStartedPromise = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    const calls: string[] = [];
    const { deps: deps1 } = makeDeps({
      storage: sharedStorage,
      getServerUserId: () => 'user-1',
      ownerStore: ownerStoreFor('user-1'),
      api: makeApi({
        updateWorkoutSet: mock(async () => {
          calls.push('user-1');
          firstStarted();
          await firstCanFinish;
        }),
      }),
    });
    const { deps: deps2 } = makeDeps({
      storage: sharedStorage,
      getServerUserId: () => 'user-2',
      ownerStore: ownerStoreFor('user-2'),
      api: makeApi({
        addWorkoutSet: mock(async () => {
          calls.push('user-2');
          return { id: '55555555-5555-4555-8555-555555555555' };
        }) as unknown as WorkoutServerApi['addWorkoutSet'],
      }),
    });
    const c1 = createWorkoutMutationCoordinator(deps1);
    const c2 = createWorkoutMutationCoordinator(deps2);
    const first = c1.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    await firstStartedPromise;
    const second = await c2.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(second.kind).toBe('server-confirmed');
    expect(calls).toEqual(['user-1', 'user-2']);
    releaseFirst();
    expect((await first).kind).toBe('server-confirmed');
  });

  it('add-set confirmation does not finalize when the provisional set is missing', async () => {
    const { deps, storage } = makeDeps({ getConnectivity: () => 'online' });
    (deps.api as WorkoutServerApi).addWorkoutSet = mock(async () => {
      const current = await storage.read('user-1');
      if (current.kind !== 'ok') throw new Error('expected doc');
      const op = current.document.pendingOperations[0];
      if (!op || op.type !== 'add-set') throw new Error('expected add-set op');
      const provisional = createProvisionalSetId(op.clientOpId);
      const written = await storage.write({
        ...current.document,
        revision: current.document.revision + 1,
        savedAt: current.document.savedAt + 1,
        workoutSnapshot: current.document.workoutSnapshot
          ? {
              ...current.document.workoutSnapshot,
              exercises: current.document.workoutSnapshot.exercises.map((ex) => ({
                ...ex,
                sets: ex.sets.filter((s) => s.id !== provisional),
              })),
            }
          : null,
      });
      if (written.kind !== 'ok') throw new Error(`write failed: ${written.kind}`);
      return { id: '55555555-5555-4555-8555-555555555555' };
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'add-set', workoutId: workout().id, workoutExerciseId: exercise().id, snapshot: snapshot() });
    expect(res.kind).toBe('persisted-pending');
    const read = await storage.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected doc');
    const op = read.document.pendingOperations[0];
    expect(op.type).toBe('add-set');
    if (op.type === 'add-set') {
      expect(op.state).toBe('confirmed_unfinalized');
      expect(op.serverSetId).toBe('55555555-5555-4555-8555-555555555555');
    }
  });

  it('complete-workout confirmation persists a real completion timestamp', async () => {
    const { deps, storage } = makeDeps({ getConnectivity: () => 'online' });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'complete-workout', workoutId: workout().id, snapshot: snapshot() });
    expect(res.kind).toBe('server-confirmed');
    const read = await storage.read('user-1');
    if (read.kind !== 'ok') throw new Error('expected doc');
    expect(read.document.pendingOperations).toHaveLength(0);
    expect(read.document.workoutSnapshot?.workout.status).toBe('completed');
    const completedAt = read.document.workoutSnapshot?.workout.completedAt;
    expect(completedAt).not.toBe(new Date(0).toISOString());
    expect(Date.parse(completedAt ?? '')).toBeGreaterThanOrEqual(1_700_000_000_000);
  });

  it('authenticated user without an owner record fails closed without touching the draft', async () => {
    const { deps, storage } = makeDeps({
      getConnectivity: () => 'online',
      ownerStore: { getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} },
    });
    const c = createWorkoutMutationCoordinator(deps);
    const res = await c.mutate({ type: 'update-set', workoutId: workout().id, setId: exercise().sets[0].id, completed: true, snapshot: snapshot() });
    expect(res.kind).toBe('rejected');
    if (res.kind === 'rejected') expect(res.reason).toBe('no-owner');
    expect((deps.api.updateWorkoutSet as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(0);
    expect((await storage.read('user-1')).kind).toBe('missing');
  });
});
