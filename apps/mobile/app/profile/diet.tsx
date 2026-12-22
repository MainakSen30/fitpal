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
import { useNutritionQuery, useProfileDraft } from '../../src/components/profile/useProfileData';
import { Text } from '../../src/components/primitives';
import {
  draftFromNutrition,
  nutritionInputFromDraft,
  profileErrorMessage,
  profileKeys,
  saveNutritionPreferences,
  validateNutritionDraft,
  type NutritionDraft,
} from '../../src/lib/profile';
import { spacing } from '../../src/theme';

const SUGGESTIONS = ['High protein', 'Vegetarian', 'Vegan', 'Dairy free', 'No shellfish'];

export default function DietProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useNutritionQuery();
  const { draft, setDraft, reset, dirty } = useProfileDraft(query.data, draftFromNutrition);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function change(patch: Partial<NutritionDraft>) {
    if (!draft) return;
    setDraft({ ...draft, ...patch });
    setErrors({});
    setFormError(null);
    setSuccess(null);
  }

  function addSuggestion(value: string) {
    if (!draft) return;
    const items = draft.dietaryPreferences
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (items.includes(value)) return;
    change({ dietaryPreferences: [...items, value].join(', ') });
  }

  function discard() {
    reset();
    setErrors({});
    setFormError(null);
    setSuccess(null);
  }

  function confirmDiscard() {
    if (!dirty) return;
    Alert.alert('Discard changes?', 'Your unsaved dietary edits will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: discard },
    ]);
  }

  async function submit() {
    if (!draft) return;
    const nextErrors = validateNutritionDraft(draft);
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
      const saved = await saveNutritionPreferences(nutritionInputFromDraft(draft));
      if (query.userId) {
        queryClient.setQueryData(profileKeys.nutrition(query.userId), saved);
        await queryClient.invalidateQueries({ queryKey: profileKeys.nutrition(query.userId) });
      }
      setSuccess('Dietary preferences saved.');
    } catch (error) {
      setFormError(profileErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ProfileScreenShell
      eyebrow="PROFILE · DIET"
      title="Dietary preferences"
      description="Separate each preference with a comma. FitPal keeps them with your nutrition settings."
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
          {!query.data?.dietaryPreferences?.length ? (
            <Text variant="bodySmall" tone="muted">
              No dietary preferences recorded yet.
            </Text>
          ) : null}

          <ProfileCard>
            <SectionTitle index={1} title="Preferences" />
            <ProfileField
              label="Dietary preferences"
              value={draft.dietaryPreferences}
              onChangeText={(value) => change({ dietaryPreferences: value })}
              error={errors.dietaryPreferences}
              hint="Up to 20 short items, separated by commas. Leave blank to clear."
              multiline
            />
            <SectionTitle index={2} title="Quick add" />
            <View style={styles.chips}>
              {SUGGESTIONS.map((item) => (
                <ChoiceChip
                  key={item}
                  label={item}
                  active={draft.dietaryPreferences
                    .split(',')
                    .map((value) => value.trim())
                    .includes(item)}
                  onPress={() => addSuggestion(item)}
                />
              ))}
            </View>
          </ProfileCard>

          {dirty ? (
            <Text variant="caption" tone="muted" style={styles.dirty}>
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  dirty: { marginTop: spacing[2] },
  actions: { gap: spacing[3] },
});
