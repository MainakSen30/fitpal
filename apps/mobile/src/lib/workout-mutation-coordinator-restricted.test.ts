/// <reference types="bun-types" />
import { beforeEach, describe, expect, it, mock } from 'bun:test';
import {
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  createOfflineWorkoutAuthorizationRecord,
  offlineWorkoutAuthEpochStorageKey,
  serializeOfflineWorkoutAuthorizationEpochRecord,
  type OfflineWorkoutAuthorizationCapability,
} from './offline-workout-authorization';
import {
  _resetOfflineWorkoutAuthorizationAdapterForTests,
  unlockOfflineWorkoutAuthorization,
  type OfflineWorkoutAuthSecureStoreLike,
} from './offline-workout-authorization-storage';
import {
  WORKOUT_DRAFT_OWNER_KEY,
  serializeLocalWorkoutDraftOwner,
  type WorkoutDraftOwnerStorageLike,
} from './workout-draft-owner';
import {
  createInMemoryWorkoutDraftStorage,
  createWorkoutDraftStorage,
  WORKOUT_DRAFT_SCHEMA_VERSION,
  type WorkoutDraftDocument,
  type WorkoutDraftStorageController,
} from './workout-draft-storage';
import {
  createWorkoutMutationCoordinator,
  type WorkoutMutationInput,
  type WorkoutMutationOutcome,
  type WorkoutServerApi,
} from './workout-mutation-coordinator';
import type { Workout, WorkoutExercise } from './workout';

const NOW = 1_700_000_000_000;
const TTL = OFFLINE_WORKOUT_AUTH_TTL_MS;
const USER = 'user-1';
const OTHER_USER = 'user-2';
const WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const OTHER_WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12';
const EXERCISE_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21';
const SET_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31';
const CLIENT_OP_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a41';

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
    exerciseId: null,
    exerciseNameSnapshot: 'Squat',
    position: 0,
    sets: [
      {
        id: SET_ID,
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

function snapshot(workoutId = WORKOUT_ID) {
  return { workout: workout({ id: workoutId }), exercises: [exercise({ workoutId })] };
}

function draftDoc(userId = USER, workoutId = WORKOUT_ID): WorkoutDraftDocument {
  return {
    schemaVersion: WORKOUT_DRAFT_SCHEMA_VERSION,
    userId,
    revision: 1,
    savedAt: NOW,
    workoutSnapshot: snapshot(workoutId),
    pendingOperations: [],
  };
}

function makeOwnerStore(initialUserId: string): {
  store: WorkoutDraftOwnerStorageLike;
  setUserId: (userId: string) => void;
} {
  let current = initialUserId;
  return {
    setUserId: (userId) => {
      current = userId;
    },
    store: {
      getItemAsync: async (key) =>
        key === WORKOUT_DRAFT_OWNER_KEY ? serializeLocalWorkoutDraftOwner({ userId: current }) : null,
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    },
  };
}

function makeSecureStore(record: unknown, userId = USER): OfflineWorkoutAuthSecureStoreLike {
  const epoch = {
    schemaVersion: 1 as const,
    userId,
    epoch: 1,
    authorizationGeneration: '11111111-1111-4111-8111-111111111111',
    state: 'active' as const,
    updatedAt: NOW,
  };
  return {
    getItemAsync: async (key) => {
      if (key === OFFLINE_WORKOUT_AUTH_STORAGE_KEY) return JSON.stringify(record);
      if (key === offlineWorkoutAuthEpochStorageKey(userId)) return serializeOfflineWorkoutAuthorizationEpochRecord(epoch);
      return null;
    },
    setItemAsync: async () => {},
    deleteItemAsync: async () => {},
  };
}

async function issueCapability(options: {
  userId?: string;
  workoutId?: string;
  now?: number;
} = {}): Promise<OfflineWorkoutAuthorizationCapability> {
  const userId = options.userId ?? USER;
  const workoutId = options.workoutId ?? WORKOUT_ID;
  const created = createOfflineWorkoutAuthorizationRecord({
    userId,
    workoutId,
    now: options.now ?? NOW,
    ttlMs: TTL,
    authorizationEpoch: 1,
    authorizationGeneration: '11111111-1111-4111-8111-111111111111',
  });
  if (!created.ok) throw new Error('fixture');
  const owner = makeOwnerStore(userId);
  const result = await unlockOfflineWorkoutAuthorization({
    secureStore: makeSecureStore(created.record, userId),
    ownerStore: owner.store,
    draftStorage: {
      read: async () => ({ kind: 'ok', document: draftDoc(userId, workoutId) }),
    },
    now: () => options.now ?? NOW,
  });
  if (!result.ok) throw new Error(`unlock failed: ${result.reason}`);
  return result.capability;
}

function makeApi() {
  const calls: string[] = [];
  const api: WorkoutServerApi = {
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
  return { api, calls };
}

async function seededStorage(doc: WorkoutDraftDocument): Promise<WorkoutDraftStorageController> {
  const storage = createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() });
  const written = await storage.write(doc);
  if (written.kind !== 'ok') throw new Error(`seed failed: ${written.kind}`);
  return storage;
}

type Harness = {
  coordinator: ReturnType<typeof createWorkoutMutationCoordinator>;
  storage: WorkoutDraftStorageController;
  owner: ReturnType<typeof makeOwnerStore>;
  api: WorkoutServerApi;
  apiCalls: string[];
  capability: OfflineWorkoutAuthorizationCapability | null;
  setCapability: (capability: OfflineWorkoutAuthorizationCapability | null) => void;
  setClock: (now: number) => void;
};

async function harness(options: {
  ownerUserId?: string;
  draft?: WorkoutDraftDocument | null;
  capability: OfflineWorkoutAuthorizationCapability | null;
  clock?: number;
}): Promise<Harness> {
  const owner = makeOwnerStore(options.ownerUserId ?? USER);
  const storage = options.draft === null
    ? createWorkoutDraftStorage({ asyncStorage: createInMemoryWorkoutDraftStorage() })
    : await seededStorage(options.draft ?? draftDoc());
  const { api, calls } = makeApi();
  let capability = options.capability;
  let clock = options.clock ?? NOW;
  const coordinator = createWorkoutMutationCoordinator({
    storage,
    ownerStore: owner.store,
    api,
    now: () => clock,
    generateId: () => CLIENT_OP_ID,
    getConnectivity: () => 'online',
    getServerUserId: () => null,
    isServerAuthenticated: () => false,
    getRestrictedCapability: () => capability,
  });
  return {
    coordinator,
    storage,
    owner,
    api,
    apiCalls: calls,
    capability,
    setCapability: (next) => {
      capability = next;
    },
    setClock: (next) => {
      clock = next;
    },
  };
}

function updateSetInput(): WorkoutMutationInput {
  return {
    type: 'update-set',
    workoutId: WORKOUT_ID,
    setId: SET_ID,
    completed: true,
    snapshot: snapshot(),
  };
}

function addSetInput(): WorkoutMutationInput {
  return {
    type: 'add-set',
    workoutId: WORKOUT_ID,
    workoutExerciseId: EXERCISE_ID,
    reps: 8,
    snapshot: snapshot(),
  };
}

function completeInput(): WorkoutMutationInput {
  return { type: 'complete-workout', workoutId: WORKOUT_ID, snapshot: snapshot() };
}

function expectRejected(outcome: WorkoutMutationOutcome | { kind: string; reason?: string }, reason: string) {
  expect(outcome.kind).toBe('rejected');
  if (outcome.kind !== 'rejected') return;
  expect(outcome.reason).toBe(reason);
}

beforeEach(() => {
  _resetOfflineWorkoutAuthorizationAdapterForTests();
});

describe('restricted read authorization', () => {
  it('permits a matching capability to read the persisted draft without API access', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability });

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expect(result.kind).toBe('ok');
    if (result.kind === 'ok') {
      expect(result.document.userId).toBe(USER);
      expect(result.document.workoutSnapshot?.workout.id).toBe(WORKOUT_ID);
    }
    expect(h.apiCalls).toEqual([]);
  });

  it('rejects when no restricted capability is present', async () => {
    const h = await harness({ capability: null });

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expectRejected(result, 'offline-authorization-required');
    expect(h.apiCalls).toEqual([]);
  });

  it('rejects a capability issued for a different workout', async () => {
    const capability = await issueCapability({ workoutId: OTHER_WORKOUT_ID });
    const h = await harness({ capability });

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expectRejected(result, 'offline-authorization-invalid');
  });

  it('rejects when the local owner does not match the capability user', async () => {
    const capability = await issueCapability({ userId: USER });
    const h = await harness({ capability, ownerUserId: OTHER_USER });

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expectRejected(result, 'offline-authorization-invalid');
  });

  it('rejects an expired capability at the point of use', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability, clock: NOW + TTL });

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expectRejected(result, 'offline-authorization-invalid');
  });

  it('rejects a capability invalidated after issuance', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability });

    h.coordinator; // keep the harness coordinator bound to the same capability registry
    const { invalidateOfflineWorkoutAuthorization } = await import(
      './offline-workout-authorization-storage'
    );
    invalidateOfflineWorkoutAuthorization();

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expectRejected(result, 'offline-authorization-invalid');
  });

  it('rejects when the stored draft belongs to a different workout', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability, draft: draftDoc(USER, OTHER_WORKOUT_ID) });

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expectRejected(result, 'workout-mismatch');
    expect(h.apiCalls).toEqual([]);
  });

  it('rejects a missing draft instead of returning another user content', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability, draft: null });

    const result = await h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });

    expectRejected(result, 'draft-missing');
  });

  it('cannot read another user draft through a supplied workout identifier', async () => {
    const capability = await issueCapability({ userId: USER, workoutId: OTHER_WORKOUT_ID });
    const readUserIds: string[] = [];
    const h = await harness({ capability, draft: null });
    h.storage.read = (async (userId: string) => {
      readUserIds.push(userId);
      return userId === OTHER_USER
        ? ({ kind: 'ok', document: draftDoc(OTHER_USER, OTHER_WORKOUT_ID) } as const)
        : ({ kind: 'missing' } as const);
    }) as WorkoutDraftStorageController['read'];

    const result = await h.coordinator.readRestrictedDraft({ workoutId: OTHER_WORKOUT_ID });

    // The owner record is the scope: the caller-supplied id never reaches another
    // user's storage key, so the foreign draft stays unreadable.
    expectRejected(result, 'draft-missing');
    expect(readUserIds).toEqual([USER]);
  });
});

describe('restricted mutation rejection', () => {
  it('rejects every supported mutation without persisting or calling the API', async () => {
    const capability = await issueCapability();
    const inputs: WorkoutMutationInput[] = [updateSetInput(), addSetInput(), completeInput()];
    for (const input of inputs) {
      const h = await harness({ capability });
      const before = await h.storage.read(USER);
      expect(before.kind).toBe('ok');

      const outcome = await h.coordinator.mutate(input);

      expectRejected(outcome, 'restricted-read-only');
      const after = await h.storage.read(USER);
      expect(after).toEqual(before);
      expect(h.apiCalls).toEqual([]);
    }
  });

  it('rejects draft creation when no draft exists', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability, draft: null });

    const outcome = await h.coordinator.mutate(addSetInput());

    expectRejected(outcome, 'draft-missing');
    expect((await h.storage.read(USER)).kind).toBe('missing');
    expect(h.apiCalls).toEqual([]);
  });

  it('rejects a mutation for a different workout than the capability', async () => {
    const capability = await issueCapability({ workoutId: OTHER_WORKOUT_ID });
    const h = await harness({ capability });

    const outcome = await h.coordinator.mutate(updateSetInput());

    expectRejected(outcome, 'offline-authorization-invalid');
    expect(h.apiCalls).toEqual([]);
  });

  it('rejects an unauthenticated mutation with no capability and leaves the draft untouched', async () => {
    const h = await harness({ capability: null });
    const before = await h.storage.read(USER);

    const outcome = await h.coordinator.mutate(updateSetInput());

    expectRejected(outcome, 'offline-authorization-required');
    expect(await h.storage.read(USER)).toEqual(before);
    expect(h.apiCalls).toEqual([]);
  });
});

describe('restricted authorization races', () => {
  function gateReads(storage: WorkoutDraftStorageController, entered: () => void, release: Promise<void>) {
    const original = storage.read.bind(storage);
    storage.read = async (userId) => {
      entered();
      await release;
      return original(userId);
    };
  }

  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((res) => {
      resolve = res;
    });
    return { promise, resolve };
  }

  it('fails a pending read closed when the capability is invalidated (lock/background)', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability });
    const entered = deferred();
    const release = deferred();
    gateReads(h.storage, entered.resolve, release.promise);

    const pending = h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });
    await entered.promise;
    const { invalidateOfflineWorkoutAuthorization } = await import(
      './offline-workout-authorization-storage'
    );
    invalidateOfflineWorkoutAuthorization();
    release.resolve();

    expectRejected(await pending, 'offline-authorization-invalid');
  });

  it('fails a pending read closed when the capability expires mid-read', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability });
    const entered = deferred();
    const release = deferred();
    gateReads(h.storage, entered.resolve, release.promise);

    const pending = h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });
    await entered.promise;
    h.setClock(NOW + TTL);
    release.resolve();

    expectRejected(await pending, 'offline-authorization-invalid');
  });

  it('fails a pending read closed when the local owner changes mid-read', async () => {
    const capability = await issueCapability();
    const h = await harness({ capability });
    const entered = deferred();
    const release = deferred();
    gateReads(h.storage, entered.resolve, release.promise);

    const pending = h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });
    await entered.promise;
    h.owner.setUserId(OTHER_USER);
    release.resolve();

    expectRejected(await pending, 'offline-authorization-invalid');
  });

  it('does not let a stale capability authorize content after a newer unlock', async () => {
    const stale = await issueCapability();
    const h = await harness({ capability: stale });
    const entered = deferred();
    const release = deferred();
    gateReads(h.storage, entered.resolve, release.promise);

    const pending = h.coordinator.readRestrictedDraft({ workoutId: WORKOUT_ID });
    await entered.promise;
    const { invalidateOfflineWorkoutAuthorization } = await import(
      './offline-workout-authorization-storage'
    );
    invalidateOfflineWorkoutAuthorization();
    const fresh = await issueCapability();
    h.setCapability(fresh);
    release.resolve();

    expectRejected(await pending, 'offline-authorization-invalid');
  });
});

describe('authenticated behavior remains intact', () => {
  function authenticatedDeps(storage: WorkoutDraftStorageController) {
    const { api, calls } = makeApi();
    return {
      calls,
      deps: {
        storage,
        api,
        now: () => NOW,
        generateId: () => CLIENT_OP_ID,
        getConnectivity: () => 'online' as const,
        getServerUserId: () => USER,
        isServerAuthenticated: () => true,
        ownerStore: makeOwnerStore(USER).store,
      },
    };
  }

  it('still persists before the API request for a server-authenticated user', async () => {
    const storage = await seededStorage(draftDoc());
    const { deps, calls } = authenticatedDeps(storage);
    const c = createWorkoutMutationCoordinator(deps);

    const outcome = await c.mutate(updateSetInput());

    expect(outcome.kind).toBe('server-confirmed');
    expect(calls).toEqual(['update']);
  });

  it('still ignores a restricted capability when the session is server-authenticated', async () => {
    const storage = await seededStorage(draftDoc());
    const { deps, calls } = authenticatedDeps(storage);
    const capability = await issueCapability();
    const c = createWorkoutMutationCoordinator({ ...deps, getRestrictedCapability: () => capability });

    const outcome = await c.mutate(updateSetInput());

    expect(outcome.kind).toBe('server-confirmed');
    expect(calls).toEqual(['update']);
  });
});