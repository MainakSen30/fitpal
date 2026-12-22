import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChoiceChip,
  FeedbackBanner,
  ProfileActionButton,
  ProfileCard,
  ProfileField,
  ProfileScreenShell,
  SectionTitle,
} from '../../src/components/profile/ProfileUI';
import { useProfileDraft, useProfileQuery } from '../../src/components/profile/useProfileData';
import { Text } from '../../src/components/primitives';
import { session } from '../../src/lib/session';
import {
  draftFromProfile,
  profileErrorMessage,
  profileKeys,
  profilePatchFromDraft,
  updateProfile,
  validateProfileDraft,
  type BiologicalSex,
  type ProfileDraft,
} from '../../src/lib/profile';
import { spacing, useTheme } from '../../src/theme';

export default function PersonalProfileScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const query = useProfileQuery();
  const { draft, setDraft, reset, dirty } = useProfileDraft(query.data, draftFromProfile);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
    Alert.alert('Discard changes?', 'Your unsaved identity edits will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: discard },
    ]);
  }

  async function submit() {
    if (!draft || !query.data) return;
    const nextErrors = validateProfileDraft(draft, query.data.unitSystem);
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
      const saved = await updateProfile(profilePatchFromDraft(draft, query.data.unitSystem));
      if (query.userId) {
        queryClient.setQueryData(profileKeys.detail(query.userId), saved);
        await queryClient.invalidateQueries({ queryKey: profileKeys.detail(query.userId) });
      }
      const token = session.currentToken();
      const currentUser = session.getSnapshot().user;
      if (token && currentUser) session.establish(token, { ...currentUser, name: saved.name });
      setSuccess('Identity saved.');
    } catch (error) {
      setFormError(profileErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ProfileScreenShell
      eyebrow="PROFILE · IDENTITY"
      title="Personal details"
      description="The name FitPal uses and the date that drives your age-based estimates."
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
          <ProfileCard>
            <SectionTitle index={1} title="Identity" />
            <ProfileField
              label="Name"
              value={draft.name}
              onChangeText={(value) => change({ name: value })}
              error={errors.name}
              hint="Shown across your FitPal notebook."
            />
            <ProfileField
              label="Date of birth"
              value={draft.dateOfBirth}
              onChangeText={(value) => change({ dateOfBirth: value })}
              error={errors.dateOfBirth}
              hint="DD-MM-YYYY. Leave blank to clear."
              keyboardType="numbers-and-punctuation"
            />
            <SectionTitle index={2} title="Biological sex" />
            <View style={styles.chips}>
              {(['', 'male', 'female'] as const).map((value) => (
                <ChoiceChip
                  key={value || 'not-set'}
                  label={value === '' ? 'Not set' : value === 'male' ? 'Male' : 'Female'}
                  active={draft.biologicalSex === value}
                  onPress={() => change({ biologicalSex: value as BiologicalSex | '' })}
                />
              ))}
            </View>
            {errors.biologicalSex ? (
              <Text variant="bodySmall" style={{ color: colors.accentSecondary }}>
                {errors.biologicalSex}
              </Text>
            ) : null}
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2], marginBottom: spacing[3] },
  actions: { gap: spacing[3] },
});
