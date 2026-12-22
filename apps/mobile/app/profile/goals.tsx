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
  type BudgetPeriod,
  type NutritionDraft,
  type NutritionGoal,
} from '../../src/lib/profile';
import { spacing, useTheme } from '../../src/theme';

const GOALS: { value: NutritionGoal; label: string }[] = [
  { value: 'cutting', label: 'Cutting' },
  { value: 'bulking', label: 'Bulking' },
  { value: 'maintaining', label: 'Maintaining' },
  { value: 'undecided', label: 'Undecided' },
];

const PERIODS: { value: BudgetPeriod | ''; label: string }[] = [
  { value: '', label: 'No budget' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

export default function GoalsProfileScreen() {
  const router = useRouter();
  const { colors } = useTheme();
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

  function discard() {
    reset();
    setErrors({});
    setFormError(null);
    setSuccess(null);
  }

  function confirmDiscard() {
    if (!dirty) return;
    Alert.alert('Discard changes?', 'Your unsaved goal and budget edits will be lost.', [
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
      setSuccess('Goal and budget saved.');
    } catch (error) {
      setFormError(profileErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  const hasGoalOrBudget =
    query.data && (query.data.nutritionGoal !== 'undecided' || query.data.budgetAmount != null);

  return (
    <ProfileScreenShell
      eyebrow="PROFILE · GOALS"
      title="Goal & budget"
      description="The same goal and budget FitPal uses across nutrition."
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
          {!hasGoalOrBudget ? (
            <Text variant="bodySmall" tone="muted">
              No goal or budget recorded yet. Choose what fits this block.
            </Text>
          ) : null}

          <ProfileCard>
            <SectionTitle index={1} title="Fitness goal" />
            <View style={styles.chips}>
              {GOALS.map((goal) => (
                <ChoiceChip
                  key={goal.value}
                  label={goal.label}
                  active={draft.nutritionGoal === goal.value}
                  onPress={() => change({ nutritionGoal: goal.value })}
                />
              ))}
            </View>
            {errors.nutritionGoal ? (
              <Text variant="bodySmall" style={{ color: colors.accentSecondary }}>
                {errors.nutritionGoal}
              </Text>
            ) : null}
          </ProfileCard>

          <ProfileCard>
            <SectionTitle index={2} title="Budget" />
            <View style={styles.chips}>
              {PERIODS.map((period) => (
                <ChoiceChip
                  key={period.value || 'none'}
                  label={period.label}
                  active={draft.budgetPeriod === period.value}
                  onPress={() => change({ budgetPeriod: period.value })}
                />
              ))}
            </View>
            {errors.budgetPeriod ? (
              <Text variant="bodySmall" style={{ color: colors.accentSecondary }}>
                {errors.budgetPeriod}
              </Text>
            ) : null}
            <ProfileField
              label="Amount"
              value={draft.budgetAmount}
              onChangeText={(value) => change({ budgetAmount: value })}
              error={errors.budgetAmount}
              hint="Leave blank with no budget."
              keyboardType="decimal-pad"
            />
            <ProfileField
              label="Currency"
              value={draft.currencyCode}
              onChangeText={(value) => change({ currencyCode: value.toUpperCase() })}
              error={errors.currencyCode}
              hint="Three-letter code, for example USD."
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2], marginBottom: spacing[3] },
  actions: { gap: spacing[3] },
});
