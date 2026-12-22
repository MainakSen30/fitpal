import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChoiceChip,
  FeedbackBanner,
  ProfileActionButton,
  ProfileCard,
  ProfileField,
  ProfileScreenShell,
  SectionTitle,
} from "../../src/components/profile/ProfileUI";
import { AppearanceControl } from "../../src/components/settings/AppearanceControl";
import { Text } from "../../src/components/primitives";
import {
  useProfileDraft,
  useProfileQuery,
} from "../../src/components/profile/useProfileData";
import {
  isValidTimezone,
  profileErrorMessage,
  profileKeys,
  updatePreferences,
  type Profile,
  type UnitSystem,
} from "../../src/lib/profile";
import { dashboardKeys } from "../../src/lib/dashboard";
import { logbookKeys } from "../../src/lib/logbook";
import { deviceTimezone, weeklyPlanKeys } from "../../src/lib/weekly-plan";
import { spacing } from "../../src/theme";

type PreferencesDraft = { unitSystem: UnitSystem; timezone: string };

const toDraft = (profile: Profile): PreferencesDraft => ({
  unitSystem: profile.unitSystem,
  timezone: profile.timezone,
});

export default function PreferencesProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useProfileQuery();
  const { draft, setDraft, reset, dirty } = useProfileDraft(
    query.data,
    toDraft,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function change(patch: Partial<PreferencesDraft>) {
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
    Alert.alert(
      "Discard changes?",
      "Your unsaved preference edits will be lost.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: discard },
      ],
    );
  }

  async function submit() {
    if (!draft) return;
    const nextErrors: Record<string, string> = {};
    if (!isValidTimezone(draft.timezone))
      nextErrors.timezone = "Choose a valid IANA timezone";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setFormError("Check the highlighted fields and try again.");
      setSuccess(null);
      return;
    }
    setSaving(true);
    setFormError(null);
    setSuccess(null);
    try {
      const saved = await updatePreferences({
        unitSystem: draft.unitSystem,
        timezone: draft.timezone.trim(),
      });
      if (query.userId) {
        queryClient.setQueryData(profileKeys.detail(query.userId), saved);
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: profileKeys.detail(query.userId),
          }),
          queryClient.invalidateQueries({
            queryKey: logbookKeys.all(query.userId),
          }),
          queryClient.invalidateQueries({
            queryKey: dashboardKeys.weekly(query.userId),
          }),
          queryClient.invalidateQueries({
            queryKey: weeklyPlanKeys.all(query.userId),
          }),
        ]);
      }
      setSuccess("Preferences saved.");
    } catch (error) {
      setFormError(profileErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ProfileScreenShell
      eyebrow="PROFILE · PREFERENCES"
      title="App preferences"
      description="Units and timezone are saved to your account, so every device agrees."
      onBack={() => router.back()}
      loading={query.isPending}
      error={query.message}
      onRetry={() => void query.refetch()}
      refreshing={query.isFetching}
      onRefresh={() => void query.refetch()}
    >
      {draft ? (
        <View style={styles.stack}>
          <AppearanceControl />
          {success ? <FeedbackBanner message={success} tone="success" /> : null}
          {formError ? <FeedbackBanner message={formError} /> : null}
          <ProfileCard>
            <SectionTitle index={1} title="Weight units" />
            <View style={styles.chips}>
              <ChoiceChip
                label="Metric · kg"
                active={draft.unitSystem === "metric"}
                onPress={() => change({ unitSystem: "metric" })}
              />
              <ChoiceChip
                label="Imperial · lb"
                active={draft.unitSystem === "imperial"}
                onPress={() => change({ unitSystem: "imperial" })}
              />
            </View>
            <Text variant="caption" tone="muted">
              Body weights are stored in kilograms and converted for display.
            </Text>
          </ProfileCard>

          <ProfileCard>
            <SectionTitle index={2} title="Timezone" />
            <ProfileField
              label="IANA timezone"
              value={draft.timezone}
              onChangeText={(value) => change({ timezone: value })}
              error={errors.timezone}
              hint="For example Europe/London or America/New_York."
            />
            <ProfileActionButton
              title="Use device timezone"
              variant="secondary"
              onPress={() => change({ timezone: deviceTimezone() })}
              disabled={saving}
            />
            <Text variant="caption" tone="muted" style={styles.deviceNote}>
              {`Device reports ${deviceTimezone()}.`}
            </Text>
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
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2],
    marginBottom: spacing[2],
  },
  actions: { gap: spacing[3] },
  deviceNote: { marginTop: spacing[2] },
});
