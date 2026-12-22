/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../..');
const read = (file: string) => fs.readFileSync(path.join(app, file), 'utf8');

const overview = read('app/(tabs)/profile.tsx');
const personal = read('app/profile/personal.tsx');
const health = read('app/profile/health.tsx');
const goals = read('app/profile/goals.tsx');
const diet = read('app/profile/diet.tsx');
const preferences = read('app/profile/preferences.tsx');
const security = read('app/profile/security.tsx');
const ui = read('src/components/profile/ProfileUI.tsx');
const login = read('app/(auth)/login.tsx');
const verifySignup = read('app/(auth)/verify-signup.tsx');

describe('UI-12 profile, settings and authentication shell', () => {
  it('keeps every profile destination and the sign-out action', () => {
    for (const route of ['personal', 'health', 'goals', 'diet', 'preferences', 'security']) {
      expect(overview).toContain(`/profile/${route}`);
    }
    expect(overview).toContain('confirmLogout');
  });

  it('keeps profile validation and save semantics', () => {
    expect(personal).toContain('validateProfileDraft(draft, query.data.unitSystem)');
    expect(personal).toContain('updateProfile(profilePatchFromDraft(draft, query.data.unitSystem))');
    expect(health).toContain('updateProfile(profilePatchFromDraft(draft, profile.unitSystem))');
    expect(health).toContain('calculateBmr');
    expect(personal).toContain("Alert.alert('Discard changes?'");
  });

  it('keeps nutrition validation, persistence and the appearance control', () => {
    for (const source of [goals, diet]) {
      expect(source).toContain('validateNutritionDraft(draft)');
      expect(source).toContain('saveNutritionPreferences(nutritionInputFromDraft(draft))');
    }
    expect(preferences).toContain('<AppearanceControl />');
    expect(preferences).toContain('isValidTimezone(draft.timezone)');
    expect(preferences).toContain('updatePreferences({');
  });

  it('keeps destructive account actions behind their existing confirmation', () => {
    expect(security).toContain("Alert.alert(");
    expect(security).toContain("'Delete account?'");
    expect(security).toContain('deleteAccount()');
    expect(security).toContain('session.invalidate()');
    expect(security).toContain('confirmLogout');
  });

  it('uses UI-07 primitives without legacy profile tokens or screen status bars', () => {
    for (const source of [overview, personal, health, goals, diet, preferences, security, ui]) {
      expect(source).not.toContain('theme/tokens');
      expect(source).not.toContain('StatusBar');
      expect(source).not.toContain('SafeAreaView');
    }
    expect(ui).toContain('useTheme');
    expect(ui).toContain('<Screen');
    expect(ui).toContain('TrainingSkeleton');
    expect(ui).toContain('TrainingErrorState');
    expect(ui).toContain('TrainingEmptyState');
  });

  it('keeps migrated authentication screens on the UI-07 system', () => {
    for (const source of [login, verifySignup]) {
      expect(source).not.toContain('theme/tokens');
      expect(source).not.toContain('StatusBar');
    }
    expect(login).toContain('AuthScreen');
    expect(verifySignup).toContain('OtpScreen');
  });
});
