/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  WORKOUT_DRAFT_SCHEMA_VERSION,
  createInMemoryWorkoutDraftStorage,
  createWorkoutDraftStorage,
  parseWorkoutDraftDocument,
  serializeWorkoutDraftDocument,
  validateWorkoutDraftDocument,
  workoutDraftStorageKey,
  type WorkoutDraftDocument,
  type WorkoutDraftStorageLike,
} from './workout-draft-storage';
import type { Workout, WorkoutExercise } from './workout';

function baseWorkout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    routineId: null,
    name: 'Test Workout',
    status: 'in_progress',
    startedAt: '2024-12-06T10:00:00Z',
    completedAt: null,
    ...overrides,
  };
}

function baseExercise(overrides: Partial<WorkoutExercise> = {}): WorkoutExercise {
  return {
    id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21',
    workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    exerciseId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
    exerciseNameSnapshot: 'Squat',
    position: 0,
    sets: [
      {
        id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31',
        workoutExerciseId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21',
        setNumber: 1,
        reps: 5,
        weightKg: '100',
        completed: false,
      },
    ],
    ...overrides,
  };
}

function baseDraftDocument(overrides: Partial<WorkoutDraftDocument> = {}): WorkoutDraftDocument {
  return {
    schemaVersion: WORKOUT_DRAFT_SCHEMA_VERSION,
    userId: 'user-1',
    revision: 1,
    savedAt: 1_700_000_000_000,
    workoutSnapshot: null,
    pendingOperations: [],
    ...overrides,
  };
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 5): Promise<void> {
  for (let i = 0; i < turns; i += 1) await Promise.resolve();
}

describe('workoutDraftStorageKey', () => {
  it('scopes by user and encodes safely', () => {
    expect(workoutDraftStorageKey('user-1')).toBe('fitpal.workout-draft.v1.user-1');
    expect(workoutDraftStorageKey('a/b c')).toBe('fitpal.workout-draft.v1.a%2Fb%20c');
  });

  it('rejects empty user id', () => {
    expect(() => workoutDraftStorageKey('')).toThrow();
    expect(() => workoutDraftStorageKey('   ')).toThrow();
  });
});

describe('validateWorkoutDraftDocument', () => {
  it('accepts valid empty draft', () => {
    const doc = baseDraftDocument();
    expect(validateWorkoutDraftDocument(doc, 'user-1').ok).toBe(true);
  });

  it('accepts valid draft with workout snapshot and pending operations', () => {
    const doc = baseDraftDocument({
      workoutSnapshot: {
        workout: baseWorkout(),
        exercises: [baseExercise()],
      },
      pendingOperations: [
        {
          type: 'update-set',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          setId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12',
          payload: { completed: true },
        },
        {
          type: 'add-set',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          workoutExerciseId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13',
          payload: { reps: 5, weightKg: 100 },
          clientOpId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a14',
        },
        {
          type: 'complete-workout',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        },
      ],
    });
    expect(validateWorkoutDraftDocument(doc, 'user-1').ok).toBe(true);
  });

  it('rejects invalid schema version', () => {
    expect(validateWorkoutDraftDocument({ ...baseDraftDocument(), schemaVersion: 0 }, 'user-1').ok).toBe(
      false,
    );
  });

  it('rejects unsupported future schema version', () => {
    const res = validateWorkoutDraftDocument({ ...baseDraftDocument(), schemaVersion: 2 }, 'user-1');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('unsupported-schema');
  });

  it('rejects invalid revision', () => {
    expect(validateWorkoutDraftDocument({ ...baseDraftDocument(), revision: 0 }, 'user-1').ok).toBe(false);
    expect(validateWorkoutDraftDocument({ ...baseDraftDocument(), revision: -1 }, 'user-1').ok).toBe(
      false,
    );
    expect(validateWorkoutDraftDocument({ ...baseDraftDocument(), revision: 1.5 }, 'user-1').ok).toBe(
      false,
    );
  });

  it('rejects invalid timestamp', () => {
    expect(validateWorkoutDraftDocument({ ...baseDraftDocument(), savedAt: -1 }, 'user-1').ok).toBe(false);
    expect(
      validateWorkoutDraftDocument({ ...baseDraftDocument(), savedAt: Number.NaN }, 'user-1').ok,
    ).toBe(false);
  });

  it('rejects user mismatch', () => {
    const res = validateWorkoutDraftDocument(baseDraftDocument(), 'user-2');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('user-mismatch');
  });

  it('rejects empty user id', () => {
    expect(validateWorkoutDraftDocument({ ...baseDraftDocument(), userId: '' }, 'user-1').ok).toBe(false);
  });

  it('rejects malformed workout snapshot', () => {
    expect(
      validateWorkoutDraftDocument(
        { ...baseDraftDocument(), workoutSnapshot: { workout: null, exercises: [] } },
        'user-1',
      ).ok,
    ).toBe(false);
    expect(
      validateWorkoutDraftDocument(
        {
          ...baseDraftDocument(),
          workoutSnapshot: { workout: baseWorkout({ id: 'invalid-id' }), exercises: [] },
        },
        'user-1',
      ).ok,
    ).toBe(false);
  });

  it('rejects malformed add-set clientOpId', () => {
    const doc = baseDraftDocument({
      pendingOperations: [
        {
          type: 'add-set',
          workoutId: 'workout-1',
          workoutExerciseId: 'exercise-1',
          payload: { reps: 5 },
          clientOpId: 'not-a-uuid',
        },
      ],
    });
    expect(validateWorkoutDraftDocument(doc, 'user-1').ok).toBe(false);
  });

  it('rejects unsupported operation type', () => {
    const doc = baseDraftDocument({
      // biome-ignore lint/suspicious/noExplicitAny: testing invalid type
      pendingOperations: [{ type: 'delete-set', workoutId: 'workout-1', setId: 'set-1' } as any],
    });
    expect(validateWorkoutDraftDocument(doc, 'user-1').ok).toBe(false);
  });

  it('rejects update-set operation without completed field', () => {
    const doc = baseDraftDocument({
      pendingOperations: [
        {
          type: 'update-set',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          setId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12',
          // biome-ignore lint/suspicious/noExplicitAny: testing invalid payload
          payload: {} as any,
        },
      ],
    });
    expect(validateWorkoutDraftDocument(doc, 'user-1').ok).toBe(false);
  });

  it('rejects add-set operation with malformed payload', () => {
    const doc = baseDraftDocument({
      pendingOperations: [
        {
          type: 'add-set',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          workoutExerciseId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12',
          // biome-ignore lint/suspicious/noExplicitAny: testing invalid payload
          payload: { reps: 'five' } as any,
          clientOpId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13',
        },
      ],
    });
    expect(validateWorkoutDraftDocument(doc, 'user-1').ok).toBe(false);
  });
});

describe('parseWorkoutDraftDocument', () => {
  it('returns missing for null input', () => {
    expect(parseWorkoutDraftDocument(null, 'user-1')).toEqual({ kind: 'missing' });
  });

  it('returns corrupted for malformed JSON', () => {
    expect(parseWorkoutDraftDocument('{invalid', 'user-1')).toEqual({
      kind: 'invalid',
      reason: 'corrupted',
    });
  });

  it('returns ok for valid document', () => {
    const doc = baseDraftDocument();
    const result = parseWorkoutDraftDocument(JSON.stringify(doc), 'user-1');
    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.document).toEqual(doc);
    }
  });
});

describe('serializeWorkoutDraftDocument', () => {
  it('serializes valid document', () => {
    const doc = baseDraftDocument();
    const serialized = serializeWorkoutDraftDocument(doc);
    expect(parseWorkoutDraftDocument(serialized, 'user-1').kind).toBe('ok');
  });

  it('throws for invalid document', () => {
    const doc = { ...baseDraftDocument(), revision: 0 };
    expect(() => serializeWorkoutDraftDocument(doc as WorkoutDraftDocument)).toThrow();
  });
});

describe('createWorkoutDraftStorage - read and write', () => {
  it('reads missing document', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    const result = await storage.read('user-1');
    expect(result.kind).toBe('missing');
    if (result.kind === 'missing') {
      expect(result.latestKnownRevision).toBe(null);
    }
  });

  it('writes then reads document', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    const doc = baseDraftDocument();

    const writeResult = await storage.write(doc);
    expect(writeResult.kind).toBe('ok');

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
    if (readResult.kind === 'ok') {
      expect(readResult.document).toEqual(doc);
    }
  });

  it('updates an existing document', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await storage.write(baseDraftDocument({ revision: 1 }));
    const updated = baseDraftDocument({
      revision: 2,
      workoutSnapshot: { workout: baseWorkout(), exercises: [] },
    });
    const writeResult = await storage.write(updated);
    expect(writeResult.kind).toBe('ok');

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
    if (readResult.kind === 'ok') {
      expect(readResult.document.revision).toBe(2);
      expect(readResult.document.workoutSnapshot).not.toBe(null);
    }
  });

  it('preserves ordered pending operations', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    const doc = baseDraftDocument({
      pendingOperations: [
        {
          type: 'update-set',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          setId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12',
          payload: { completed: true },
        },
        {
          type: 'add-set',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          workoutExerciseId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a13',
          payload: { reps: 10 },
          clientOpId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a14',
        },
        {
          type: 'complete-workout',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        },
      ],
    });

    await storage.write(doc);
    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
    if (readResult.kind === 'ok') {
      expect(readResult.document.pendingOperations).toHaveLength(3);
      expect(readResult.document.pendingOperations[0].type).toBe('update-set');
      expect(readResult.document.pendingOperations[1].type).toBe('add-set');
      expect(readResult.document.pendingOperations[2].type).toBe('complete-workout');
    }
  });

  it('keeps snapshot and outbox together', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    const doc = baseDraftDocument({
      workoutSnapshot: { workout: baseWorkout(), exercises: [baseExercise()] },
      pendingOperations: [
        {
          type: 'update-set',
          workoutId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          setId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12',
          payload: { completed: true },
        },
      ],
    });

    await storage.write(doc);
    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
    if (readResult.kind === 'ok') {
      expect(readResult.document.workoutSnapshot).not.toBe(null);
      expect(readResult.document.pendingOperations).toHaveLength(1);
    }
  });

  it('provides separate storage for two different users', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await storage.write(baseDraftDocument({ userId: 'user-1', revision: 1 }));
    await storage.write(baseDraftDocument({ userId: 'user-2', revision: 1 }));

    const user1Result = await storage.read('user-1');
    const user2Result = await storage.read('user-2');

    expect(user1Result.kind).toBe('ok');
    expect(user2Result.kind).toBe('ok');
    if (user1Result.kind === 'ok' && user2Result.kind === 'ok') {
      expect(user1Result.document.userId).toBe('user-1');
      expect(user2Result.document.userId).toBe('user-2');
    }
  });

  it('rejects a document whose embedded user ID does not match the requested user', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    
    // Manually write a document with user-1's userId under user-2's key (simulating data corruption)
    const doc = baseDraftDocument({ userId: 'user-1' });
    await store.setItem(workoutDraftStorageKey('user-2'), JSON.stringify(doc));

    const result = await storage.read('user-2');
    expect(result.kind).toBe('invalid');
    if (result.kind === 'invalid') {
      expect(result.reason).toBe('user-mismatch');
    }
  });

  it('preserves unsupported future schema data without overwriting it', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    const futureDoc = { ...baseDraftDocument(), schemaVersion: 2 };

    await store.setItem(workoutDraftStorageKey('user-1'), JSON.stringify(futureDoc));

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('invalid');
    if (readResult.kind === 'invalid') {
      expect(readResult.reason).toBe('unsupported-schema');
    }

    const writeResult = await storage.write(baseDraftDocument({ revision: 10 }));
    expect(writeResult.kind).toBe('invalid');
    if (writeResult.kind === 'invalid') {
      expect(writeResult.reason).toBe('unsupported-schema');
    }

    // Future schema document remains unchanged
    const rawAfter = await store.getItem(workoutDraftStorageKey('user-1'));
    // biome-ignore lint/style/noNonNullAssertion: test verifies future schema is preserved
    expect(JSON.parse(rawAfter!).schemaVersion).toBe(2);
  });

  it('returns explicit error for corrupt data', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await store.setItem(workoutDraftStorageKey('user-1'), '{invalid json');

    const result = await storage.read('user-1');
    expect(result.kind).toBe('invalid');
    if (result.kind === 'invalid') {
      expect(result.reason).toBe('corrupted');
    }
  });

  it('returns explicit error for storage failure on read', async () => {
    const store: WorkoutDraftStorageLike = {
      async getItem() {
        throw new Error('Storage failure');
      },
      async setItem() {},
      async removeItem() {},
    };
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    const result = await storage.read('user-1');
    expect(result.kind).toBe('storage-error');
  });

  it('returns explicit error for storage failure on write', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    const failingStore: WorkoutDraftStorageLike = {
      async getItem(key: string) {
        return store.getItem(key);
      },
      async setItem() {
        throw new Error('Write failure');
      },
      async removeItem() {},
    };
    const failingStorage = createWorkoutDraftStorage({ asyncStorage: failingStore });

    const result = await failingStorage.write(baseDraftDocument());
    expect(result.kind).toBe('storage-error');
  });
});

describe('createWorkoutDraftStorage - write ordering', () => {
  it('serializes writes for the same user', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    const order: number[] = [];

    const write1 = storage.write(baseDraftDocument({ revision: 1 })).then(() => order.push(1));
    const write2 = storage.write(baseDraftDocument({ revision: 2 })).then(() => order.push(2));

    await Promise.all([write1, write2]);
    expect(order).toEqual([1, 2]);
  });

  it('allows independent writes for different users', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    const [result1, result2] = await Promise.all([
      storage.write(baseDraftDocument({ userId: 'user-1', revision: 1 })),
      storage.write(baseDraftDocument({ userId: 'user-2', revision: 1 })),
    ]);

    expect(result1.kind).toBe('ok');
    expect(result2.kind).toBe('ok');
  });

  it('rejects stale revision', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await storage.write(baseDraftDocument({ revision: 2 }));

    const staleResult = await storage.write(baseDraftDocument({ revision: 1 }));
    expect(staleResult.kind).toBe('stale');
    if (staleResult.kind === 'stale') {
      expect(staleResult.latestKnownRevision).toBe(2);
    }
  });

  it('allows fresh higher revision after failed write', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    let failOnce = true;
    const failingStore: WorkoutDraftStorageLike = {
      async getItem(key: string) {
        return store.getItem(key);
      },
      async setItem(key: string, value: string) {
        if (failOnce) {
          failOnce = false;
          throw new Error('Write failure');
        }
        await store.setItem(key, value);
      },
      async removeItem(key: string) {
        await store.removeItem(key);
      },
    };
    const storage = createWorkoutDraftStorage({ asyncStorage: failingStore });

    const failedResult = await storage.write(baseDraftDocument({ revision: 1 }));
    expect(failedResult.kind).toBe('storage-error');

    const successResult = await storage.write(baseDraftDocument({ revision: 2 }));
    expect(successResult.kind).toBe('ok');

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
    if (readResult.kind === 'ok') {
      expect(readResult.document.revision).toBe(2);
    }
  });

  it('prevents older queued write from overwriting a newer accepted write', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const gate = deferred<void>();
    let firstWriteCalled = false;

    const controlledStore: WorkoutDraftStorageLike = {
      async getItem(key: string) {
        return store.getItem(key);
      },
      async setItem(key: string, value: string) {
        if (!firstWriteCalled) {
          firstWriteCalled = true;
          await gate.promise;
        }
        await store.setItem(key, value);
      },
      async removeItem(key: string) {
        await store.removeItem(key);
      },
    };
    const storage = createWorkoutDraftStorage({ asyncStorage: controlledStore });

    const write1 = storage.write(baseDraftDocument({ revision: 1 }));
    await flushMicrotasks();

    const write2 = storage.write(baseDraftDocument({ revision: 2 }));
    gate.resolve();

    const [result1, result2] = await Promise.all([write1, write2]);
    expect(result1.kind).toBe('ok');
    expect(result2.kind).toBe('ok');

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
    if (readResult.kind === 'ok') {
      expect(readResult.document.revision).toBe(2);
    }
  });
});

describe('createWorkoutDraftStorage - clear', () => {
  it('clears an existing document', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await storage.write(baseDraftDocument({ revision: 1 }));
    const clearResult = await storage.clear('user-1', 2);
    expect(clearResult.kind).toBe('ok');

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('missing');
    if (readResult.kind === 'missing') {
      expect(readResult.latestKnownRevision).toBe(2);
    }
  });

  it('rejects clear with stale revision', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await storage.write(baseDraftDocument({ revision: 5 }));
    const clearResult = await storage.clear('user-1', 3);
    expect(clearResult.kind).toBe('stale');
    if (clearResult.kind === 'stale') {
      expect(clearResult.latestKnownRevision).toBe(5);
    }

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
  });

  it('succeeds clearing missing document with higher revision', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    const clearResult = await storage.clear('user-1', 1);
    expect(clearResult.kind).toBe('ok');
  });
});

describe('createWorkoutDraftStorage - logout policy', () => {
  it('allows reading and writing without an active session token', async () => {
    // Storage operates on userId only, no session dependency
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    const doc = baseDraftDocument({ userId: 'user-1', revision: 1 });
    const writeResult = await storage.write(doc);
    expect(writeResult.kind).toBe('ok');

    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
  });

  it('allows the same user to read their document after simulated logout/login', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    // User writes before "logout"
    await storage.write(
      baseDraftDocument({
        userId: 'user-1',
        revision: 1,
        workoutSnapshot: { workout: baseWorkout(), exercises: [] },
      }),
    );

    // Simulate logout (storage persists)
    // Simulate login (same user)

    // User can still read their document
    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
    if (readResult.kind === 'ok') {
      expect(readResult.document.userId).toBe('user-1');
      expect(readResult.document.workoutSnapshot).not.toBe(null);
    }
  });

  it('prevents reading another user data with wrong key', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await storage.write(baseDraftDocument({ userId: 'user-1', revision: 1 }));

    const result = await storage.read('user-2');
    expect(result.kind).toBe('missing');
  });

  it('does not trigger storage cleanup in this phase', async () => {
    // This phase establishes storage but does not integrate with logout flow
    const store = createInMemoryWorkoutDraftStorage();
    const storage = createWorkoutDraftStorage({ asyncStorage: store });

    await storage.write(baseDraftDocument({ userId: 'user-1', revision: 1 }));

    // No automatic cleanup on any operation
    const readResult = await storage.read('user-1');
    expect(readResult.kind).toBe('ok');
  });
});

describe('createWorkoutDraftStorage - _getLatestKnownRevision', () => {
  it('returns null before any operations', () => {
    const storage = createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() });
    expect(storage._getLatestKnownRevision('user-1')).toBe(null);
  });

  it('returns latest known revision after write', async () => {
    const storage = createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() });
    await storage.write(baseDraftDocument({ revision: 5 }));
    expect(storage._getLatestKnownRevision('user-1')).toBe(5);
  });

  it('returns latest known revision after read', async () => {
    const store = createInMemoryWorkoutDraftStorage();
    await store.setItem(
      workoutDraftStorageKey('user-1'),
      JSON.stringify(baseDraftDocument({ revision: 3 })),
    );
    const storage = createWorkoutDraftStorage({ asyncStorage: store });
    await storage.read('user-1');
    expect(storage._getLatestKnownRevision('user-1')).toBe(3);
  });
});
