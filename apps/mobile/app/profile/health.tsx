import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  FeedbackBanner,
  MetricCard,
  ProfileActionButton,
  ProfileCard,
  ProfileField,
  ProfileScreenShell,
  SectionTitle,
} from '../../src/components/profile/ProfileUI';
import { useProfileDraft, useProfileQuery } from '../../src/components/profile/useProfileData';
import { Text } from '../../src/components/primitives';
import {
  calculateAge,
  calculateBmi,
  calculateBmr,
  draftFromProfile,
  profileErrorMessage,
  profileKeys,
  profilePatchFromDraft,
  unitSystemToWeightUnit,
  updateProfile,
  validateProfileDraft,
  type ProfileDraft,
} from '../../src/lib/profile';
import { spacing } from '../../src/theme';

export default function HealthProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useProfileQuery();
  const { draft, setDraft, reset, dirty } = useProfileDraft(query.data, draftFromProfile);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const profile = query.data;
  const age = profile ? calculateAge(profile.dateOfBirth) : null;
  const bmi = profile ? calculateBmi(profile.weightKg, profile.heightCm) : null;
  const bmr = profile ? calculateBmr(profile.weightKg, profile.heightCm, age, profile.biologicalSex) : null;
  const weightUnit = profile ? unitSystemToWeightUnit(profile.unitSystem) : 'kg';

  function change(patch: Partial<ProfileDraft>) {
    if (!draft) return;
    setDraft({ ...draft, ...patch });
    setErrors({});
    setFormError(null);
    setSuccess(null);
  }

  function discard() {
    reset();
    setErrors({});
    setFormError(null);
    setSuccess(null);
  }

  function confirmDiscard() {
    if (!dirty) return;
    Alert.alert('Discard changes?', 'Your unsaved body and health edits will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: discard },
    ]);
  }

  async function submit() {
    if (!draft || !profile) return;
    const nextErrors = validateProfileDraft(draft, profile.unitSystem);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setFormError('Check the highlighted fields and try again.');
      setSuccess(null);
      return;
    }
    setSaving(true);
    setFormError(null);
    setSuccess(null);
    try {
      const saved = await updateProfile(profilePatchFromDraft(draft, profile.unitSystem));
      if (query.userId) {
        queryClient.setQueryData(profileKeys.detail(query.userId), saved);
        await queryClient.invalidateQueries({ queryKey: profileKeys.detail(query.userId) });
      }
      setSuccess('Body and health details saved.');
    } catch (error) {
      setFormError(profileErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ProfileScreenShell
      eyebrow="PROFILE · BODY"
      title="Know your body"
      description="Measurements stay in kilograms; FitPal converts them for display only."
      onBack={() => router.back()}
      loading={query.isPending}
      error={query.message}
      onRetry={() => void query.refetch()}
      refreshing={query.isFetching}
      onRefresh={() => void query.refetch()}
    >
      {draft ? (
        <View style={styles.stack}>
          {success ? <FeedbackBanner message={success} tone="success" /> : null}
          {formError ? <FeedbackBanner message={formError} /> : null}

          {bmi != null || bmr != null ? (
            <View style={styles.metrics}>
              {bmi != null ? (
                <MetricCard label="BMI" value={String(bmi)} note="From saved height and weight" />
              ) : null}
              {bmr != null ? (
                <MetricCard label="BMR" value={`${bmr} kcal`} note="Mifflin-St Jeor estimate" />
              ) : null}
            </View>
          ) : (
            <Text variant="bodySmall" tone="muted">
              Add height, weight, date of birth and sex to see body estimates. Nothing is guessed.
            </Text>
          )}

          <ProfileCard>
            <SectionTitle index={1} title="Measurements" />
            <ProfileField
              label="Height"
              value={draft.heightCm}
              onChangeText={(value) => change({ heightCm: value })}
              error={errors.heightCm}
              hint="Centimetres. Leave blank to clear."
              keyboardType="decimal-pad"
              unitLabel="cm"
            />
            <ProfileField
              label="Weight"
              value={draft.weightKg}
              onChangeText={(value) => change({ weightKg: value })}
              error={errors.weightKg}
              hint="Stored in kg. Leave blank to clear."
              keyboardType="decimal-pad"
              unitLabel={weightUnit}
            />
            <ProfileField
              label="Target weight"
              value={draft.targetWeightKg}
              onChangeText={(value) => change({ targetWeightKg: value })}
              error={errors.targetWeightKg}
              hint="Optional. Leave blank to clear."
              keyboardType="decimal-pad"
              unitLabel={weightUnit}
            />
          </ProfileCard>

          <ProfileCard>
            <SectionTitle index={2} title="Health notes" />
            <Text variant="caption" tone="muted" style={styles.privacyNote}>
              Private to your account. Only you can read these notes.
            </Text>
            <ProfileField
              label="Injuries"
              value={draft.injuries}
              onChangeText={(value) => change({ injuries: value })}
              error={errors.injuries}
              hint="Optional. Leave blank to clear."
              multiline
            />
            <ProfileField
              label="Illnesses"
              value={draft.illnesses}
              onChangeText={(value) => change({ illnesses: value })}
              error={errors.illnesses}
              hint="Optional. Leave blank to clear."
              multiline
            />
            <ProfileField
              label="Physical limitations"
              value={draft.physicalLimitations}
              onChangeText={(value) => change({ physicalLimitations: value })}
              error={errors.physicalLimitations}
              hint="Optional. Leave blank to clear."
              multiline
            />
            <ProfileField
              label="Additional health info"
              value={draft.additionalHealthInfo}
              onChangeText={(value) => change({ additionalHealthInfo: value })}
              error={errors.additionalHealthInfo}
              hint="Optional. Leave blank to clear."
              multiline
            />
          </ProfileCard>

          {dirty ? (
            <Text variant="caption" tone="muted">
              Unsaved changes
            </Text>
          ) : null}
          <View style={styles.actions}>
            <ProfileActionButton
              title="Save changes"
              onPress={() => void submit()}
              loading={saving}
              disabled={saving || !dirty}
            />
            <ProfileActionButton
              title="Discard"
              variant="secondary"
              onPress={confirmDiscard}
              disabled={saving || !dirty}
            />
          </View>
        </View>
      ) : null}
    </ProfileScreenShell>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing[4] },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  privacyNote: { marginBottom: spacing[3] },
  actions: { gap: spacing[3] },
});
