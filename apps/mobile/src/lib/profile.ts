import { dateOnlyToIso, isValidDateOnly } from '@fitpal/shared';
import { api } from './api';
import { formatWeight, toDisplayWeight, type WeightUnit } from './logbook';
import type { SessionSnapshot } from './session';

export type UnitSystem = 'metric' | 'imperial';
export type BiologicalSex = 'male' | 'female';
export type NutritionGoal = 'cutting' | 'bulking' | 'maintaining' | 'undecided';
export type BudgetPeriod = 'daily' | 'weekly' | 'monthly';

export type Profile = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  googleLinked: boolean;
  dateOfBirth: string | null;
  biologicalSex: BiologicalSex | null;
  heightCm: number | null;
  weightKg: number | null;
  targetWeightKg: number | null;
  injuries: string | null;
  illnesses: string | null;
  physicalLimitations: string | null;
  additionalHealthInfo: string | null;
  unitSystem: UnitSystem;
  timezone: string;
  updatedAt: string;
};

export type ProfilePatch = Partial<Pick<
  Profile,
  | 'name'
  | 'dateOfBirth'
  | 'biologicalSex'
  | 'heightCm'
  | 'weightKg'
  | 'targetWeightKg'
  | 'injuries'
  | 'illnesses'
  | 'physicalLimitations'
  | 'additionalHealthInfo'
>>;

export type PreferencesPatch = Partial<Pick<Profile, 'unitSystem' | 'timezone'>>;

export type NutritionPreferences = {
  budgetAmount: string | null;
  budgetPeriod: BudgetPeriod | null;
  currencyCode: string | null;
  nutritionGoal: NutritionGoal;
  dietaryPreferences: string[] | null;
};

export type NutritionInput = {
  budgetAmount: number | null;
  budgetPeriod: BudgetPeriod | null;
  currencyCode: string | null;
  nutritionGoal: NutritionGoal;
  dietaryPreferences: string[] | null;
};

export const profileKeys = {
  all: (userId: string) => ['profile', userId] as const,
  detail: (userId: string) => [...profileKeys.all(userId), 'detail'] as const,
  nutrition: (userId: string) => [...profileKeys.all(userId), 'nutrition'] as const,
};

export function resolveAuthenticatedUserId(state: SessionSnapshot): string | null {
  if (state.status !== 'authenticated') return null;
  const id = state.user?.id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function profileDetailQueryConfig(
  state: SessionSnapshot,
  queryFn: () => Promise<Profile> = fetchProfile,
) {
  const userId = resolveAuthenticatedUserId(state);
  return {
    userId,
    queryOptions: {
      queryKey: userId ? profileKeys.detail(userId) : (['profile', null, 'detail'] as const),
      queryFn,
      enabled: userId !== null,
      staleTime: 30_000,
    },
  };
}

export function nutritionQueryConfig(
  state: SessionSnapshot,
  queryFn: () => Promise<NutritionPreferences> = fetchNutritionPreferences,
) {
  const userId = resolveAuthenticatedUserId(state);
  return {
    userId,
    queryOptions: {
      queryKey: userId ? profileKeys.nutrition(userId) : (['profile', null, 'nutrition'] as const),
      queryFn,
      enabled: userId !== null,
      staleTime: 30_000,
    },
  };
}

export async function fetchProfile(): Promise<Profile> {
  const response = await api.get<{ profile: Profile }>('/profile');
  return response.data.profile;
}

export async function updateProfile(input: ProfilePatch): Promise<Profile> {
  const response = await api.patch<{ profile: Profile }>('/profile', input);
  return response.data.profile;
}

export async function updatePreferences(input: PreferencesPatch): Promise<Profile> {
  const response = await api.patch<{ profile: Profile }>('/profile/preferences', input);
  return response.data.profile;
}

export async function fetchNutritionPreferences(): Promise<NutritionPreferences> {
  const response = await api.get<{ preferences: NutritionPreferences }>('/nutrition/preferences');
  return response.data.preferences;
}

export async function saveNutritionPreferences(input: NutritionInput): Promise<NutritionPreferences> {
  const response = await api.put<{ preferences: NutritionPreferences }>('/nutrition/preferences', input);
  return response.data.preferences;
}

export async function deleteAccount(): Promise<void> {
  await api.delete('/auth/account');
}

export function profileErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401) return 'Your session ended. Sign in again to manage your profile.';
  if (status === 400 || status === 422) return 'Check the highlighted fields and try again.';
  if (status) return 'Profile changes are temporarily unavailable. Try again.';
  return 'Check your connection and try again.';
}

export function unitSystemToWeightUnit(unitSystem: UnitSystem): WeightUnit {
  return unitSystem === 'imperial' ? 'lb' : 'kg';
}

/** Display weights are converted at the edge; stored values stay kg. */
export function displayWeight(weightKg: number | null, unitSystem: UnitSystem): string {
  return weightKg == null ? 'Not set' : formatWeight(weightKg, unitSystemToWeightUnit(unitSystem));
}

export function toStorageWeight(value: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? value / 2.2046226218 : value;
}

export function parseDateOfBirth(value: string | null, now = new Date()): Date | null {
  if (!value || !isValidDateOnly(value)) return null;
  const iso = dateOnlyToIso(value);
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date > now) return null;
  const earliest = new Date(now);
  earliest.setUTCFullYear(earliest.getUTCFullYear() - 120);
  return date >= earliest ? date : null;
}

export function calculateAge(dateOfBirth: string | null, now = new Date()): number | null {
  const birth = parseDateOfBirth(dateOfBirth, now);
  if (!birth) return null;
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const monthDelta = now.getUTCMonth() - birth.getUTCMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < birth.getUTCDate())) age -= 1;
  return age >= 0 ? age : null;
}

export function calculateBmi(weightKg: number | null, heightCm: number | null): number | null {
  if (weightKg == null || heightCm == null || !Number.isFinite(weightKg) || !Number.isFinite(heightCm)) return null;
  if (weightKg <= 0 || heightCm <= 0) return null;
  const meters = heightCm / 100;
  return Math.round((weightKg / (meters * meters)) * 10) / 10;
}

export function calculateBmr(
  weightKg: number | null,
  heightCm: number | null,
  age: number | null,
  biologicalSex: BiologicalSex | null,
): number | null {
  if (
    weightKg == null ||
    heightCm == null ||
    age == null ||
    biologicalSex == null ||
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    !Number.isFinite(age)
  ) {
    return null;
  }
  if (weightKg <= 0 || heightCm <= 0 || age <= 0) return null;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return Math.round(base + (biologicalSex === 'male' ? 5 : -161));
}

export type ProfileDraft = {
  name: string;
  dateOfBirth: string;
  biologicalSex: BiologicalSex | '';
  heightCm: string;
  weightKg: string;
  targetWeightKg: string;
  injuries: string;
  illnesses: string;
  physicalLimitations: string;
  additionalHealthInfo: string;
};

const numberField = (value: number | null, unitSystem: UnitSystem): string =>
  value == null ? '' : String(Math.round(toDisplayWeight(value, unitSystemToWeightUnit(unitSystem)) * 100) / 100);


export function draftFromProfile(profile: Profile): ProfileDraft {
  return {
    name: profile.name,
    dateOfBirth: profile.dateOfBirth ?? '',
    biologicalSex: profile.biologicalSex ?? '',
    heightCm: profile.heightCm == null ? '' : String(profile.heightCm),
    weightKg: numberField(profile.weightKg, profile.unitSystem),
    targetWeightKg: numberField(profile.targetWeightKg, profile.unitSystem),
    injuries: profile.injuries ?? '',
    illnesses: profile.illnesses ?? '',
    physicalLimitations: profile.physicalLimitations ?? '',
    additionalHealthInfo: profile.additionalHealthInfo ?? '',
  };
}

function validMeasurement(value: string, min: number, max: number): boolean {
  if (value.trim() === '') return true;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max;
}

export function validateProfileDraft(
  draft: ProfileDraft,
  unitSystem: UnitSystem = 'metric',
): Record<string, string> {
  const errors: Record<string, string> = {};
  const [minWeight, maxWeight] = unitSystem === 'imperial' ? [44.1, 880] : [20, 400];
  if (draft.name.trim().length < 1 || draft.name.trim().length > 100) {
    errors.name = 'Enter a name between 1 and 100 characters';
  }
  if (draft.dateOfBirth.trim() !== '' && !parseDateOfBirth(draft.dateOfBirth.trim())) {
    errors.dateOfBirth = 'Use DD-MM-YYYY within the last 120 years';
  }
  if (draft.biologicalSex !== '' && draft.biologicalSex !== 'male' && draft.biologicalSex !== 'female') {
    errors.biologicalSex = 'Choose male or female';
  }
  if (!validMeasurement(draft.heightCm, 50, 250)) errors.heightCm = 'Height must be 50–250 cm';
  if (!validMeasurement(draft.weightKg, minWeight, maxWeight)) errors.weightKg = 'Enter a realistic weight';
  if (!validMeasurement(draft.targetWeightKg, minWeight, maxWeight)) {
    errors.targetWeightKg = 'Enter a realistic target weight';
  }
  for (const field of ['injuries', 'illnesses', 'physicalLimitations', 'additionalHealthInfo'] as const) {
    if (draft[field].trim().length > 1000) errors[field] = 'Keep this under 1000 characters';
  }
  return errors;
}

export function profilePatchFromDraft(draft: ProfileDraft, unitSystem: UnitSystem): ProfilePatch {
  const measurement = (value: string): number | null | undefined => {
    if (value.trim() === '') return null;
    const parsed = Number(value);
    return Math.round(toStorageWeight(parsed, unitSystem) * 100) / 100;
  };
  return {
    name: draft.name.trim(),
    dateOfBirth: draft.dateOfBirth.trim() === '' ? null : draft.dateOfBirth.trim(),
    biologicalSex: draft.biologicalSex === '' ? null : draft.biologicalSex,
    heightCm: draft.heightCm.trim() === '' ? null : Number(draft.heightCm),
    weightKg: measurement(draft.weightKg),
    targetWeightKg: measurement(draft.targetWeightKg),
    injuries: draft.injuries.trim() === '' ? null : draft.injuries.trim(),
    illnesses: draft.illnesses.trim() === '' ? null : draft.illnesses.trim(),
    physicalLimitations: draft.physicalLimitations.trim() === '' ? null : draft.physicalLimitations.trim(),
    additionalHealthInfo: draft.additionalHealthInfo.trim() === '' ? null : draft.additionalHealthInfo.trim(),
  };
}

export function isValidTimezone(value: string): boolean {
  const timezone = value.trim();
  if (!timezone || timezone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export type NutritionDraft = {
  nutritionGoal: NutritionGoal;
  dietaryPreferences: string;
  budgetAmount: string;
  budgetPeriod: BudgetPeriod | '';
  currencyCode: string;
};

export function draftFromNutrition(preferences: NutritionPreferences): NutritionDraft {
  return {
    nutritionGoal: preferences.nutritionGoal,
    dietaryPreferences: (preferences.dietaryPreferences ?? []).join(', '),
    budgetAmount: preferences.budgetAmount ?? '',
    budgetPeriod: preferences.budgetPeriod ?? '',
    currencyCode: preferences.currencyCode ?? '',
  };
}

export function validateNutritionDraft(draft: NutritionDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const goals: NutritionGoal[] = ['cutting', 'bulking', 'maintaining', 'undecided'];
  if (!goals.includes(draft.nutritionGoal)) errors.nutritionGoal = 'Choose a goal';

  const items = draft.dietaryPreferences.split(',').map((item) => item.trim()).filter(Boolean);
  if (items.length > 20 || items.some((item) => item.length > 64)) {
    errors.dietaryPreferences = 'Use up to 20 short preferences';
  }

  const hasAmount = draft.budgetAmount.trim() !== '';
  const hasPeriod = draft.budgetPeriod !== '';
  const currency = draft.currencyCode.trim().toUpperCase();
  if (hasAmount || hasPeriod || currency !== '') {
    const amount = Number(draft.budgetAmount);
    if (!hasAmount || !Number.isFinite(amount) || amount <= 0) errors.budgetAmount = 'Enter a positive amount';
    if (!hasPeriod) errors.budgetPeriod = 'Choose daily, weekly or monthly';
    if (!/^[A-Z]{3}$/.test(currency)) errors.currencyCode = 'Use a three-letter currency code';
  }
  return errors;
}

export function nutritionInputFromDraft(draft: NutritionDraft): NutritionInput {
  const hasAmount = draft.budgetAmount.trim() !== '';
  return {
    nutritionGoal: draft.nutritionGoal,
    dietaryPreferences: draft.dietaryPreferences
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    budgetAmount: hasAmount ? Number(draft.budgetAmount) : null,
    budgetPeriod: draft.budgetPeriod === '' ? null : draft.budgetPeriod,
    currencyCode: draft.currencyCode.trim() === '' ? null : draft.currencyCode.trim().toUpperCase(),
  };
}

export function goalLabel(goal: NutritionGoal): string {
  return { cutting: 'Cutting', bulking: 'Bulking', maintaining: 'Maintaining', undecided: 'Undecided' }[goal];
}
