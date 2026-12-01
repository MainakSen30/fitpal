/// <reference types="bun-types" />
import { beforeAll, describe, expect, it, mock } from 'bun:test';
import type { Profile, ProfileDraft } from './profile';

const secureStore = {
  getItemAsync: mock(async (_key: string) => null as string | null),
  setItemAsync: mock(async (_key: string, _value: string) => {}),
  deleteItemAsync: mock(async (_key: string) => {}),
};

mock.module('expo-constants', () => ({ default: { expoConfig: {} } }));
mock.module('expo-secure-store', () => ({ default: secureStore, ...secureStore }));
Object.assign(globalThis, { __DEV__: false });

type ProfileModule = typeof import('./profile');
let profile!: ProfileModule;

const sample: Profile = {
  id: 'u1',
  name: 'Lifters',
  email: 'lifter@example.test',
  phone: null,
  avatarUrl: null,
  emailVerified: true,
  phoneVerified: false,
  googleLinked: false,
  dateOfBirth: '14-06-1994',
  biologicalSex: 'female',
  heightCm: 168.5,
  weightKg: 64.25,
  targetWeightKg: 60,
  injuries: null,
  illnesses: null,
  physicalLimitations: null,
  additionalHealthInfo: null,
  unitSystem: 'metric',
  timezone: 'UTC',
  updatedAt: '2026-11-30T00:00:00.000Z',
};

beforeAll(async () => {
  profile = await import('./profile');
});

describe('body metrics', () => {
  it('calculates BMI from kg and cm', () => {
    expect(profile.calculateBmi(70, 175)).toBe(22.9);
    expect(profile.calculateBmi(64.25, 168.5)).toBe(22.6);
  });

  it('calculates Mifflin-St Jeor BMR for both sexes', () => {
    expect(profile.calculateBmr(70, 175, 30, 'male')).toBe(1649);
    expect(profile.calculateBmr(70, 175, 30, 'female')).toBe(1483);
  });

  it('never fabricates metrics from missing or invalid inputs', () => {
    expect(profile.calculateBmi(null, 175)).toBeNull();
    expect(profile.calculateBmi(70, null)).toBeNull();
    expect(profile.calculateBmi(0, 175)).toBeNull();
    expect(profile.calculateBmr(70, 175, null, 'male')).toBeNull();
    expect(profile.calculateBmr(70, 175, 30, null)).toBeNull();
    expect(profile.calculateBmr(70, 0, 30, 'male')).toBeNull();
  });

  it('derives age from the stored date of birth', () => {
    const now = new Date('2026-11-30T00:00:00Z');
    expect(profile.calculateAge('14-06-1994', now)).toBe(32);
    expect(profile.calculateAge('15-12-1994', now)).toBe(31);
    expect(profile.calculateAge(null, now)).toBeNull();
    expect(profile.calculateAge('31-02-1994', now)).toBeNull();
    expect(profile.calculateAge('30-11-2099', now)).toBeNull();
  });
});

describe('units and drafts', () => {
  it('converts only for display and converts back without rewriting storage', () => {
    expect(profile.displayWeight(100, 'imperial')).toBe('220.5 lb');
    expect(profile.displayWeight(100, 'metric')).toBe('100 kg');
    expect(profile.displayWeight(null, 'metric')).toBe('Not set');
    expect(profile.toStorageWeight(220.46226218, 'imperial')).toBeCloseTo(100, 6);

    const imperial = { ...sample, unitSystem: 'imperial' as const, weightKg: 100 };
    const draft = profile.draftFromProfile(imperial);
    expect(draft.weightKg).toBe('220.46');
    expect(profile.profilePatchFromDraft(draft, 'imperial').weightKg).toBe(100);
    expect(profile.profilePatchFromDraft(profile.draftFromProfile(sample), 'metric').weightKg).toBe(64.25);
  });

  it('rejects invalid personal fields', () => {
    const base: ProfileDraft = profile.draftFromProfile(sample);
    expect(profile.validateProfileDraft(base)).toEqual({});
    expect(profile.validateProfileDraft({ ...base, weightKg: '500' }, 'imperial')).toEqual({});
    expect(profile.validateProfileDraft({ ...base, weightKg: '500' }).weightKg).toBeDefined();
    expect(profile.validateProfileDraft({ ...base, name: '  ' }).name).toBeDefined();
    expect(profile.validateProfileDraft({ ...base, dateOfBirth: '31-02-2000' }).dateOfBirth).toBeDefined();
    expect(profile.validateProfileDraft({ ...base, heightCm: '300' }).heightCm).toBeDefined();
    expect(profile.validateProfileDraft({ ...base, weightKg: '-1' }).weightKg).toBeDefined();
    expect(profile.validateProfileDraft({ ...base, biologicalSex: 'other' as ProfileDraft['biologicalSex'] }).biologicalSex).toBeDefined();
    expect(profile.validateProfileDraft({ ...base, injuries: 'x'.repeat(1001) }).injuries).toBeDefined();
  });

  it('clears optional fields with null and keeps health text private', () => {
    const draft: ProfileDraft = {
      ...profile.draftFromProfile(sample),
      dateOfBirth: '',
      biologicalSex: '',
      weightKg: '',
      injuries: 'Left shoulder',
    };
    const patch = profile.profilePatchFromDraft(draft, 'metric');
    expect(patch.dateOfBirth).toBeNull();
    expect(patch.biologicalSex).toBeNull();
    expect(patch.weightKg).toBeNull();
    expect(patch.injuries).toBe('Left shoulder');
  });
});

describe('preferences', () => {
  it('validates IANA timezones using the platform contract', () => {
    expect(profile.isValidTimezone('America/New_York')).toBe(true);
    expect(profile.isValidTimezone('UTC')).toBe(true);
    expect(profile.isValidTimezone('Not/AZone')).toBe(false);
    expect(profile.isValidTimezone('')).toBe(false);
  });

  it('requires a complete positive budget and parses diet preferences', () => {
    const draft: import('./profile').NutritionDraft = {
      nutritionGoal: 'cutting',
      dietaryPreferences: 'High protein, No shellfish',
      budgetAmount: '120.50',
      budgetPeriod: 'weekly',
      currencyCode: 'usd',
    };
    expect(profile.validateNutritionDraft(draft)).toEqual({});
    expect(profile.nutritionInputFromDraft(draft)).toEqual({
      nutritionGoal: 'cutting',
      dietaryPreferences: ['High protein', 'No shellfish'],
      budgetAmount: 120.5,
      budgetPeriod: 'weekly',
      currencyCode: 'USD',
    });
    expect(profile.validateNutritionDraft({ ...draft, budgetAmount: '-5' }).budgetAmount).toBeDefined();
    expect(profile.validateNutritionDraft({ ...draft, budgetPeriod: '' }).budgetPeriod).toBeDefined();
    expect(profile.validateNutritionDraft({ ...draft, currencyCode: 'US' }).currencyCode).toBeDefined();
    expect(profile.validateNutritionDraft({ ...draft, budgetAmount: '', budgetPeriod: '', currencyCode: '' })).toEqual({});
  });
});

describe('profile errors', () => {
  it('turns transport failures into plain user-facing copy', () => {
    expect(profile.profileErrorMessage({ response: { status: 401 } })).toContain('Sign in again');
    expect(profile.profileErrorMessage({ response: { status: 400 } })).toContain('highlighted fields');
    expect(profile.profileErrorMessage(undefined)).toContain('connection');
  });
});
