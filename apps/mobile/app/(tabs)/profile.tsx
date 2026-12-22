import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import {
  Avatar,
  FeedbackBanner,
  MetricCard,
  ProfileActionButton,
  ProfileCard,
  ProfileRow,
  ProfileScreenShell,
  SectionTitle,
} from '../../src/components/profile/ProfileUI';
import { Badge, Heading, Text } from '../../src/components/primitives';
import { useNutritionQuery, useProfileLogout, useProfileQuery } from '../../src/components/profile/useProfileData';
import { calculateAge, calculateBmi, displayWeight, goalLabel } from '../../src/lib/profile';
import { spacing, useTheme } from '../../src/theme';

const valueOrNotSet = (value: string | null | undefined) => value?.trim() || 'Not set';

export default function ProfileScreen() {
  const { colors } = useTheme();
  const profileQuery = useProfileQuery();
  const nutritionQuery = useNutritionQuery();
  const { confirm: confirmLogout, busy: logoutBusy } = useProfileLogout();
  const profile = profileQuery.data;
  const nutrition = nutritionQuery.data;
  const age = profile ? calculateAge(profile.dateOfBirth) : null;
  const bmi = profile ? calculateBmi(profile.weightKg, profile.heightCm) : null;

  return (
    <ProfileScreenShell
      eyebrow="Profile"
      title="Your notebook"
      description="Identity, body context, goals and account control in one place."
      loading={profileQuery.isPending}
      error={profileQuery.message}
      onRetry={() => {
        if (profileQuery.userId) void profileQuery.refetch();
      }}
      refreshing={profileQuery.isFetching}
      onRefresh={() => {
        if (!profileQuery.userId) return;
        void profileQuery.refetch();
        void nutritionQuery.refetch();
      }}
    >
      {profile ? (
        <View style={styles.stack}>
          <ProfileCard shadow="lg" style={styles.identityCard}>
            <View style={styles.identityTop}>
              <Avatar name={profile.name} uri={profile.avatarUrl} />
              <View style={styles.identityText}>
                <Heading variant="title" numberOfLines={2}>
                  {profile.name}
                </Heading>
                <Text variant="bodySmall" tone="secondary" numberOfLines={1}>
                  {profile.email}
                </Text>
                <Badge
                  label={profile.emailVerified ? 'Email verified' : 'Email not verified'}
                  tone={profile.emailVerified ? 'primary' : 'highlight'}
                />
              </View>
            </View>
            <View style={[styles.goalLine, { borderTopColor: colors.divider }]}>
              <Text variant="label" tone="muted">
                Current goal
              </Text>
              <Text variant="item">
                {nutrition
                  ? goalLabel(nutrition.nutritionGoal)
                  : nutritionQuery.isPending
                    ? 'Loading…'
                    : 'Not set'}
              </Text>
            </View>
          </ProfileCard>

          {nutritionQuery.message ? (
            <View style={styles.feedback}>
              <FeedbackBanner message={nutritionQuery.message} />
              <ProfileActionButton
                title="Retry goals"
                variant="secondary"
                onPress={() => void nutritionQuery.refetch()}
              />
            </View>
          ) : null}

          <View style={styles.section}>
            <SectionTitle index={1} title="Identity & body" />
            <ProfileCard>
              <ProfileRow
                label="Name"
                value={valueOrNotSet(profile.name)}
                onPress={() => router.push('/profile/personal')}
              />
              <ProfileRow
                label="Date of birth"
                value={age == null ? valueOrNotSet(profile.dateOfBirth) : `${profile.dateOfBirth} · ${age} years`}
                onPress={() => router.push('/profile/personal')}
              />
              <ProfileRow
                label="Biological sex"
                value={valueOrNotSet(profile.biologicalSex)}
                onPress={() => router.push('/profile/personal')}
              />
              <ProfileRow
                label="Height"
                value={profile.heightCm == null ? 'Not set' : `${profile.heightCm} cm`}
                onPress={() => router.push('/profile/health')}
              />
              <ProfileRow
                label="Weight"
                value={displayWeight(profile.weightKg, profile.unitSystem)}
                onPress={() => router.push('/profile/health')}
              />
              <ProfileRow
                label="Target weight"
                value={displayWeight(profile.targetWeightKg, profile.unitSystem)}
                onPress={() => router.push('/profile/health')}
              />
            </ProfileCard>
            {bmi != null || age != null ? (
              <View style={styles.metrics}>
                {bmi != null ? (
                  <MetricCard label="BMI" value={String(bmi)} note="From your saved height and weight" />
                ) : null}
                {age != null ? (
                  <MetricCard label="Age" value={String(age)} note="From your saved date of birth" />
                ) : null}
              </View>
            ) : null}
          </View>

          <View style={styles.section}>
            <SectionTitle index={2} title="Goals & nutrition" />
            <ProfileCard>
              <ProfileRow
                label="Fitness goal"
                value={nutrition ? goalLabel(nutrition.nutritionGoal) : 'Not set'}
                onPress={() => router.push('/profile/goals')}
              />
              <ProfileRow
                label="Dietary preferences"
                value={nutrition?.dietaryPreferences?.length ? nutrition.dietaryPreferences.join(', ') : 'Not set'}
                onPress={() => router.push('/profile/diet')}
              />
              <ProfileRow
                label="Budget"
                value={
                  nutrition?.budgetAmount && nutrition.budgetPeriod
                    ? `${nutrition.currencyCode ?? ''} ${nutrition.budgetAmount} / ${nutrition.budgetPeriod}`
                    : 'Not set'
                }
                onPress={() => router.push('/profile/goals')}
              />
            </ProfileCard>
          </View>

          <View style={styles.section}>
            <SectionTitle index={3} title="App & account" />
            <ProfileCard>
              <ProfileRow
                label="Preferences"
                value={`${profile.unitSystem === 'imperial' ? 'Imperial · lb' : 'Metric · kg'} · ${profile.timezone}`}
                onPress={() => router.push('/profile/preferences')}
              />
              <ProfileRow
                label="Account & security"
                value={profile.phoneVerified ? 'Phone verified' : valueOrNotSet(profile.phone)}
                onPress={() => router.push('/profile/security')}
              />
              <ProfileRow
                label="About"
                value="FitPal · version 1.0.0"
                onPress={() => router.push('/profile/security')}
              />
            </ProfileCard>
          </View>

          <ProfileActionButton
            title={logoutBusy ? 'Signing out…' : 'Sign out'}
            variant="secondary"
            loading={logoutBusy}
            disabled={logoutBusy}
            onPress={confirmLogout}
          />

          <View style={styles.bottomSpacer} />
        </View>
      ) : null}
    </ProfileScreenShell>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing[6],
  },
  identityCard: {
    gap: spacing[4],
  },
  identityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
  },
  identityText: {
    flex: 1,
    gap: spacing[2],
    alignItems: 'flex-start',
  },
  goalLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing[3],
    paddingTop: spacing[4],
    borderTopWidth: 1,
  },
  feedback: {
    gap: spacing[2],
  },
  section: {
    gap: spacing[3],
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[3],
  },
  bottomSpacer: {
    height: 96,
  },
});
