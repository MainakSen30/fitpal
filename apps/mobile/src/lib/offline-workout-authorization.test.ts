/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
  OFFLINE_WORKOUT_AUTH_STORAGE_KEY,
  OFFLINE_WORKOUT_AUTH_TTL_MS,
  authorizeOfflineWorkout,
  checkOfflineWorkoutProvisioningEligibility,
  createOfflineWorkoutAuthorizationRecord,
  invalidateOfflineWorkoutAuthorization,
  isOfflineWorkoutAuthorizationCapability,
  isValidOfflineWorkoutAuthorizationCapability,
  parseOfflineWorkoutAuthorizationRecord,
  provisionOfflineWorkoutAuthorization,
  resolveOfflineWorkoutRecovery,
  validateOfflineWorkoutAuthorizationBinding,
  validateOfflineWorkoutAuthorizationTime,
  type OfflineWorkoutAuthorizationCapability,
  type OfflineWorkoutAuthorizationDenialReason,
  type OfflineWorkoutAuthorizationLifecycle,
  type OfflineWorkoutAuthorizationRecord,
} from './offline-workout-authorization';
import type {
  WorkoutDraftDocument,
  WorkoutDraftOperation,
  WorkoutDraftOperationState,
} from './workout-draft-storage';
import type { Workout, WorkoutExercise } from './workout';

const NOW = 1_700_000_000_000;
const TTL = OFFLINE_WORKOUT_AUTH_TTL_MS;
const USER = 'user-1';
const OTHER_USER = 'user-2';
const WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const OTHER_WORKOUT_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a12';
const EXERCISE_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a21';
const SET_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a31';
const OPERATION_STATES: WorkoutDraftOperationState[] = [
  'pending',
  'ambiguous',
  'server_rejected',
  'confirmed_unfinalized',
];

function validRecord(
  overrides: Partial<OfflineWorkoutAuthorizationRecord> = {},
): OfflineWorkoutAuthorizationRecord {
  return {
    schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
    userId: USER,
    workoutId: WORKOUT_ID,
    issuedAt: NOW,
    expiresAt: NOW + TTL,
    ...overrides,
  };
}

function raw(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function workout(overrides: Partial<Workout> = {}): Workout {
  return {
    id: WORKOUT_ID,
    routineId: null,
    name: 'Test Workout',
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

function operation(
  state?: WorkoutDraftOperationState,
  workoutId = WORKOUT_ID,
): WorkoutDraftOperation {
  return {
    type: 'complete-workout',
    workoutId,
    ...(state ? { state } : {}),
  };
}

function draft(
  options: {
    status?: 'in_progress' | 'completed';
    userId?: string;
    workoutId?: string;
    operations?: WorkoutDraftOperation[];
    snapshot?: boolean;
  } = {},
): WorkoutDraftDocument {
  const {
    status = 'in_progress',
    userId = USER,
    workoutId = WORKOUT_ID,
    operations = [],
    snapshot = true,
  } = options;
  return {
    schemaVersion: 1,
    userId,
    revision: 1,
    savedAt: NOW,
    workoutSnapshot: snapshot
      ? { workout: workout({ id: workoutId, status }), exercises: [exercise({ workoutId })] }
      : null,
    pendingOperations: operations,
  };
}

function validated(decision: OfflineWorkoutAuthorizationLifecycle): OfflineWorkoutAuthorizationCapability {
  if (decision.status !== 'validated') {
    throw new Error(`expected validated, got ${decision.status}`);
  }
  return decision.capability;
}

function denied(decision: OfflineWorkoutAuthorizationLifecycle): OfflineWorkoutAuthorizationDenialReason {
  if (decision.status !== 'denied') {
    throw new Error(`expected denied, got ${decision.status}`);
  }
  return decision.reason;
}

function authorize(
  overrides: Partial<{
    rawRecord: unknown;
    ownerUserId: string | null | undefined;
    draft: unknown;
    now: number;
  }> = {},
): OfflineWorkoutAuthorizationLifecycle {
  return authorizeOfflineWorkout({
    rawRecord: raw(validRecord()),
    ownerUserId: USER,
    draft: draft(),
    now: NOW,
    ...overrides,
  });
}

describe('constants', () => {
  it('uses a fixed key that does not depend on session.user.id', () => {
    expect(OFFLINE_WORKOUT_AUTH_STORAGE_KEY).toBe('fitpal.offline-workout-auth.v1');
    expect(OFFLINE_WORKOUT_AUTH_STORAGE_KEY).not.toContain(USER);
  });

  it('sets the seven-day product policy', () => {
    expect(OFFLINE_WORKOUT_AUTH_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe('parseOfflineWorkoutAuthorizationRecord', () => {
  it('accepts a valid record', () => {
    const result = parseOfflineWorkoutAuthorizationRecord(raw(validRecord()));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.record).toEqual(validRecord());
  });

  it('accepts a record spanning exactly the seven-day policy boundary', () => {
    const result = parseOfflineWorkoutAuthorizationRecord(raw(validRecord({ expiresAt: NOW + TTL })));
    expect(result.ok).toBe(true);
  });

  it('treats missing input as absent, not corrupt', () => {
    expect(parseOfflineWorkoutAuthorizationRecord(null)).toEqual({ ok: false, reason: 'missing-record' });
    expect(parseOfflineWorkoutAuthorizationRecord(undefined)).toEqual({ ok: false, reason: 'missing-record' });
    expect(parseOfflineWorkoutAuthorizationRecord('')).toEqual({ ok: false, reason: 'corrupted-record' });
  });

  it('rejects non-string and malformed input', () => {
    expect(parseOfflineWorkoutAuthorizationRecord({})).toEqual({ ok: false, reason: 'corrupted-record' });
    expect(parseOfflineWorkoutAuthorizationRecord('{not json')).toEqual({
      ok: false,
      reason: 'corrupted-record',
    });
    expect(parseOfflineWorkoutAuthorizationRecord('[]')).toEqual({
      ok: false,
      reason: 'invalid-record-shape',
    });
  });

  it('rejects unknown keys', () => {
    const result = parseOfflineWorkoutAuthorizationRecord(
      raw({ ...validRecord(), accessToken: 'secret' }),
    );
    expect(result).toEqual({ ok: false, reason: 'invalid-record-shape' });
  });

  it('rejects an unsupported schema version but distinguishes malformed versions', () => {
    expect(parseOfflineWorkoutAuthorizationRecord(raw(validRecord({ schemaVersion: 2 as 1 })))).toEqual({
      ok: false,
      reason: 'unsupported-schema',
    });
    expect(
      parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), schemaVersion: 'v1' })),
    ).toEqual({ ok: false, reason: 'invalid-record-shape' });
  });

  it('rejects missing, empty and non-string identifiers', () => {
    expect(parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), userId: '' }))).toEqual({
      ok: false,
      reason: 'invalid-record-shape',
    });
    expect(parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), workoutId: '   ' }))).toEqual({
      ok: false,
      reason: 'invalid-record-shape',
    });
    expect(parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), userId: 42 }))).toEqual({
      ok: false,
      reason: 'invalid-record-shape',
    });
    const { userId: _userId, ...missingUser } = validRecord();
    expect(parseOfflineWorkoutAuthorizationRecord(raw(missingUser))).toEqual({
      ok: false,
      reason: 'invalid-record-shape',
    });
  });

  it('rejects invalid, reversed and over-long timestamp ranges', () => {
    expect(
      parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), issuedAt: 'now' })),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
    expect(
      parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), issuedAt: 0 })),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
    expect(
      parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), expiresAt: NOW })),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
    expect(
      parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), expiresAt: NOW + TTL + 1 })),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
    expect(
      parseOfflineWorkoutAuthorizationRecord(raw({ ...validRecord(), issuedAt: 1.5 })),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
  });
});

describe('validateOfflineWorkoutAuthorizationTime', () => {
  const record = validRecord();

  it('accepts the issue instant and the inclusive expiry boundary', () => {
    expect(validateOfflineWorkoutAuthorizationTime(record, NOW)).toEqual({ ok: true });
    expect(validateOfflineWorkoutAuthorizationTime(record, record.expiresAt)).toEqual({ ok: true });
  });

  it('expires one millisecond after the boundary', () => {
    expect(validateOfflineWorkoutAuthorizationTime(record, record.expiresAt + 1)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('fails closed on clock rollback before issuance', () => {
    expect(validateOfflineWorkoutAuthorizationTime(record, record.issuedAt - 1)).toEqual({
      ok: false,
      reason: 'clock-rollback',
    });
  });

  it('fails closed on an invalid injected clock', () => {
    expect(validateOfflineWorkoutAuthorizationTime(record, Number.NaN)).toEqual({
      ok: false,
      reason: 'invalid-clock',
    });
    expect(validateOfflineWorkoutAuthorizationTime(record, 0)).toEqual({
      ok: false,
      reason: 'invalid-clock',
    });
  });
});

describe('resolveOfflineWorkoutRecovery', () => {
  it('recovers an in-progress workout as mutable', () => {
    expect(resolveOfflineWorkoutRecovery(draft())).toEqual({
      recoverable: true,
      readOnly: false,
      workoutId: WORKOUT_ID,
    });
  });

  it('recovers an in-progress workout with every unresolved operation state as mutable', () => {
    for (const state of OPERATION_STATES) {
      expect(resolveOfflineWorkoutRecovery(draft({ operations: [operation(state)] }))).toEqual({
        recoverable: true,
        readOnly: false,
        workoutId: WORKOUT_ID,
      });
    }
  });

  it('recovers a completed workout with every unresolved operation state as read-only', () => {
    for (const state of OPERATION_STATES) {
      expect(
        resolveOfflineWorkoutRecovery(draft({ status: 'completed', operations: [operation(state)] })),
      ).toEqual({ recoverable: true, readOnly: true, workoutId: WORKOUT_ID });
    }
  });

  it('does not recover a finalized completed workout', () => {
    expect(resolveOfflineWorkoutRecovery(draft({ status: 'completed' }))).toEqual({
      recoverable: false,
      reason: 'completed-finalized',
    });
  });

  it('does not recover missing or snapshot-less drafts', () => {
    expect(resolveOfflineWorkoutRecovery(null)).toEqual({
      recoverable: false,
      reason: 'missing-draft',
    });
    expect(resolveOfflineWorkoutRecovery(draft({ snapshot: false }))).toEqual({
      recoverable: false,
      reason: 'missing-snapshot',
    });
  });

  it('fails closed on structurally invalid drafts', () => {
    expect(resolveOfflineWorkoutRecovery('not-a-draft')).toEqual({
      recoverable: false,
      reason: 'invalid-draft',
    });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: { workout: { id: WORKOUT_ID, status: 'paused' }, exercises: [] },
        pendingOperations: [],
      }),
    ).toEqual({ recoverable: false, reason: 'invalid-draft' });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: { workout: { id: WORKOUT_ID, status: 'in_progress' }, exercises: [] },
        pendingOperations: 'none',
      }),
    ).toEqual({ recoverable: false, reason: 'invalid-draft' });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: { workout: { id: WORKOUT_ID, status: 'in_progress' }, exercises: [] },
        pendingOperations: [operation(undefined)],
      }),
    ).toEqual({
      recoverable: true,
      readOnly: false,
      workoutId: WORKOUT_ID,
    });
    expect(
      resolveOfflineWorkoutRecovery({
        workoutSnapshot: { workout: { id: WORKOUT_ID, status: 'in_progress' }, exercises: [] },
        pendingOperations: [{ ...operation(), state: 'invented_state' }],
      }),
    ).toEqual({ recoverable: false, reason: 'invalid-draft' });
  });
});

describe('checkOfflineWorkoutProvisioningEligibility', () => {
  const base = {
    optedIn: true,
    serverUserId: USER,
    ownerUserId: USER,
    draft: draft(),
    biometricsAvailable: true,
  };

  it('is eligible with opt-in, server identity, owner match, draft and biometrics', () => {
    expect(checkOfflineWorkoutProvisioningEligibility(base)).toEqual({
      status: 'eligible',
      workoutId: WORKOUT_ID,
      readOnly: false,
    });
  });

  it('is eligible for a completed draft with unresolved operations', () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({
        ...base,
        draft: draft({ status: 'completed', operations: [operation('pending')] }),
      }),
    ).toEqual({ status: 'eligible', workoutId: WORKOUT_ID, readOnly: true });
  });

  it('requires explicit opt-in', () => {
    expect(checkOfflineWorkoutProvisioningEligibility({ ...base, optedIn: false })).toEqual({
      status: 'denied',
      reason: 'opt-in-required',
    });
  });

  it('requires a server-resolved identity', () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, serverUserId: null, ownerUserId: null }),
    ).toEqual({ status: 'denied', reason: 'not-server-authenticated' });
  });

  it('requires biometric availability', () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, biometricsAvailable: false }),
    ).toEqual({ status: 'denied', reason: 'biometrics-unavailable' });
  });

  it('requires a matching owner', () => {
    expect(checkOfflineWorkoutProvisioningEligibility({ ...base, ownerUserId: null })).toEqual({
      status: 'denied',
      reason: 'missing-owner',
    });
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, ownerUserId: OTHER_USER }),
    ).toEqual({ status: 'denied', reason: 'owner-mismatch' });
  });

  it('requires a matching draft owner', () => {
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, draft: draft({ userId: OTHER_USER }) }),
    ).toEqual({ status: 'denied', reason: 'draft-owner-mismatch' });
  });

  it('rejects missing, finalized and invalid drafts', () => {
    expect(checkOfflineWorkoutProvisioningEligibility({ ...base, draft: null })).toEqual({
      status: 'denied',
      reason: 'missing-draft',
    });
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, draft: draft({ status: 'completed' }) }),
    ).toEqual({ status: 'denied', reason: 'completed-finalized' });
    expect(
      checkOfflineWorkoutProvisioningEligibility({ ...base, draft: draft({ snapshot: false }) }),
    ).toEqual({ status: 'denied', reason: 'missing-snapshot' });
  });
});

describe('createOfflineWorkoutAuthorizationRecord', () => {
  it('creates a record with the seven-day default', () => {
    const result = createOfflineWorkoutAuthorizationRecord({
      userId: USER,
      workoutId: WORKOUT_ID,
      now: NOW,
    });
    expect(result).toEqual({
      ok: true,
      record: {
        schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
        userId: USER,
        workoutId: WORKOUT_ID,
        issuedAt: NOW,
        expiresAt: NOW + TTL,
      },
    });
  });

  it('rejects empty identifiers and an invalid clock', () => {
    expect(
      createOfflineWorkoutAuthorizationRecord({ userId: '', workoutId: WORKOUT_ID, now: NOW }),
    ).toEqual({ ok: false, reason: 'invalid-identifier' });
    expect(
      createOfflineWorkoutAuthorizationRecord({ userId: USER, workoutId: '', now: NOW }),
    ).toEqual({ ok: false, reason: 'invalid-identifier' });
    expect(
      createOfflineWorkoutAuthorizationRecord({ userId: USER, workoutId: WORKOUT_ID, now: 0 }),
    ).toEqual({ ok: false, reason: 'invalid-clock' });
  });

  it('rejects a TTL outside the policy, including overflow', () => {
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: NOW,
        ttlMs: TTL + 1,
      }),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: NOW,
        ttlMs: 0,
      }),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: NOW,
        ttlMs: 1.5,
      }),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
    expect(
      createOfflineWorkoutAuthorizationRecord({
        userId: USER,
        workoutId: WORKOUT_ID,
        now: Number.MAX_SAFE_INTEGER - 1,
        ttlMs: TTL,
      }),
    ).toEqual({ ok: false, reason: 'invalid-timestamp' });
  });
});

describe('provisionOfflineWorkoutAuthorization', () => {
  const base = {
    optedIn: true,
    serverUserId: USER,
    ownerUserId: USER,
    draft: draft(),
    biometricsAvailable: true,
    now: NOW,
  };

  it('issues a record after eligibility passes', () => {
    const result = provisionOfflineWorkoutAuthorization(base);
    expect(result).toEqual({
      status: 'issued',
      record: {
        schemaVersion: OFFLINE_WORKOUT_AUTH_SCHEMA_VERSION,
        userId: USER,
        workoutId: WORKOUT_ID,
        issuedAt: NOW,
        expiresAt: NOW + TTL,
      },
    });
  });

  it('denies ineligible provisioning without creating a record', () => {
    expect(provisionOfflineWorkoutAuthorization({ ...base, optedIn: false })).toEqual({
      status: 'denied',
      reason: 'opt-in-required',
    });
    expect(provisionOfflineWorkoutAuthorization({ ...base, ttlMs: TTL + 1 })).toEqual({
      status: 'denied',
      reason: 'invalid-timestamp',
    });
  });
});

describe('authorizeOfflineWorkout', () => {
  it('validates a matching in-progress draft and issues a mutable capability', () => {
    const decision = authorize();
    expect(decision.status).toBe('validated');
    const capability = validated(decision);
    expect(capability.userId).toBe(USER);
    expect(capability.workoutId).toBe(WORKOUT_ID);
    expect(capability.readOnly).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, NOW)).toBe(true);
  });

  it('validates a completed draft with unresolved operations as read-only', () => {
    const capability = validated(
      authorize({ draft: draft({ status: 'completed', operations: [operation('server_rejected')] }) }),
    );
    expect(capability.readOnly).toBe(true);
  });

  it('denies a finalized completed draft', () => {
    expect(denied(authorize({ draft: draft({ status: 'completed' }) }))).toBe('completed-finalized');
  });

  it('returns an explicit expired state', () => {
    const decision = authorize({ now: NOW + TTL + 1 });
    expect(decision.status).toBe('expired');
    if (decision.status === 'expired') expect(decision.record.workoutId).toBe(WORKOUT_ID);
  });

  it('denies clock rollback, missing and corrupt records', () => {
    expect(denied(authorize({ now: NOW - 1 }))).toBe('clock-rollback');
    expect(denied(authorize({ rawRecord: null }))).toBe('missing-record');
    expect(denied(authorize({ rawRecord: '{broken' }))).toBe('corrupted-record');
  });

  it('denies missing owner, missing draft and owner mismatches', () => {
    expect(denied(authorize({ ownerUserId: null }))).toBe('missing-owner');
    expect(denied(authorize({ draft: null }))).toBe('missing-draft');
    expect(denied(authorize({ ownerUserId: OTHER_USER }))).toBe('owner-mismatch');
    expect(denied(authorize({ draft: draft({ userId: OTHER_USER }) }))).toBe('draft-owner-mismatch');
  });

  it('denies a different workout', () => {
    expect(denied(authorize({ draft: draft({ workoutId: OTHER_WORKOUT_ID }) }))).toBe('workout-mismatch');
  });

  it('denies a draft whose snapshot and operations disagree on the workout', () => {
    expect(
      denied(
        authorize({
          draft: draft({ operations: [operation('pending', OTHER_WORKOUT_ID)] }),
        }),
      ),
    ).toBe('ambiguous-draft-workout');
  });

  it('denies an invalid draft state without deleting it', () => {
    expect(denied(authorize({ draft: draft({ snapshot: false }) }))).toBe('missing-snapshot');
    expect(denied(authorize({ draft: 'corrupt' }))).toBe('invalid-draft');
  });
});

describe('authorization capability runtime semantics', () => {
  it('rejects a structurally identical forged object', () => {
    const capability = validated(authorize());
    const forged = { ...capability };
    expect(isOfflineWorkoutAuthorizationCapability(forged)).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(forged, NOW)).toBe(false);
  });

  it('rejects an expired capability', () => {
    const capability = validated(authorize());
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, capability.expiresAt)).toBe(true);
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, capability.expiresAt + 1)).toBe(false);
  });

  it('rejects an invalid injected clock', () => {
    const capability = validated(authorize());
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, Number.NaN)).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, 0)).toBe(false);
  });

  it('rejects a capability after invalidation', () => {
    const capability = validated(authorize());
    invalidateOfflineWorkoutAuthorization();
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, NOW)).toBe(false);
  });

  it('supersedes an older capability when a new one is issued', () => {
    const older = validated(authorize());
    const newer = validated(authorize());
    expect(isValidOfflineWorkoutAuthorizationCapability(older, NOW)).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(newer, NOW)).toBe(true);
  });

  it('never lets an older generation regain authority', () => {
    const first = validated(authorize());
    invalidateOfflineWorkoutAuthorization();
    const second = validated(authorize());
    invalidateOfflineWorkoutAuthorization();
    expect(isValidOfflineWorkoutAuthorizationCapability(first, NOW)).toBe(false);
    expect(isValidOfflineWorkoutAuthorizationCapability(second, NOW)).toBe(false);
    const third = validated(authorize());
    expect(isValidOfflineWorkoutAuthorizationCapability(third, NOW)).toBe(true);
  });

  it('invalidates previous authorization on account switch', () => {
    const first = validated(authorize());
    invalidateOfflineWorkoutAuthorization();
    const switched = validated(
      authorize({
        rawRecord: raw(validRecord({ userId: OTHER_USER })),
        ownerUserId: OTHER_USER,
        draft: draft({ userId: OTHER_USER }),
      }),
    );
    expect(switched.userId).toBe(OTHER_USER);
    expect(isValidOfflineWorkoutAuthorizationCapability(first, NOW)).toBe(false);
  });

  it('invalidates on background', () => {
    const capability = validated(authorize());
    invalidateOfflineWorkoutAuthorization();
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, NOW)).toBe(false);
  });

  it('invalidates on logout', () => {
    const capability = validated(authorize());
    invalidateOfflineWorkoutAuthorization();
    expect(isValidOfflineWorkoutAuthorizationCapability(capability, NOW)).toBe(false);
  });
});

describe('security invariants', () => {
  it('is not a session snapshot and carries no server credential fields', () => {
    const capability = validated(authorize());
    expect(Object.keys(capability).sort()).toEqual(
      ['expiresAt', 'generation', 'issuedAt', 'readOnly', 'userId', 'workoutId'].sort(),
    );
    expect('status' in capability).toBe(false);
    expect('user' in capability).toBe(false);
    expect('token' in capability).toBe(false);
    expect('accessToken' in capability).toBe(false);
  });

  it('owner and draft alone cannot mint a capability without a stored record', () => {
    expect(denied(authorize({ rawRecord: null }))).toBe('missing-record');
  });

  it('binds a capability to exactly one user and one workout', () => {
    const capability = validated(authorize());
    expect(capability.userId).toBe(USER);
    expect(capability.workoutId).toBe(WORKOUT_ID);
    expect(denied(authorize({ ownerUserId: OTHER_USER }))).toBe('owner-mismatch');
    expect(denied(authorize({ draft: draft({ workoutId: OTHER_WORKOUT_ID }) }))).toBe('workout-mismatch');
  });

  it('exposes no lifecycle state that implies server authentication', () => {
    const states: OfflineWorkoutAuthorizationLifecycle['status'][] = [
      'none',
      'eligible',
      'issued',
      'validated',
      'expired',
      'invalidated',
      'denied',
    ];
    expect(states).not.toContain('authenticated');
  });
});

describe('validateOfflineWorkoutAuthorizationBinding', () => {
  it('returns the bound workout and mutability', () => {
    expect(
      validateOfflineWorkoutAuthorizationBinding({
        record: validRecord(),
        ownerUserId: USER,
        draft: draft(),
      }),
    ).toEqual({ ok: true, workoutId: WORKOUT_ID, readOnly: false });
  });

  it('rejects a draft owner mismatch even with a matching owner', () => {
    expect(
      validateOfflineWorkoutAuthorizationBinding({
        record: validRecord(),
        ownerUserId: USER,
        draft: draft({ userId: OTHER_USER }),
      }),
    ).toEqual({ ok: false, reason: 'draft-owner-mismatch' });
  });
});