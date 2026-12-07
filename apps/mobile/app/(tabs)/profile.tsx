import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { LogOut } from 'lucide-react-native';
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
import { useNutritionQuery, useProfileLogout, useProfileQuery } from '../../src/components/profile/useProfileData';
import { calculateAge, calculateBmi, displayWeight, goalLabel } from '../../src/lib/profile';
import { brand, spacing } from '../../src/theme/tokens';

const valueOrNotSet = (value: string | null | undefined) => value?.trim() || 'Not set';

export default function ProfileScreen() {
  const profileQuery = useProfileQuery();
  const nutritionQuery = useNutritionQuery();
  const { confirm: confirmLogout, busy: logoutBusy } = useProfileLogout();
  const profile = profileQuery.data;
  const nutrition = nutritionQuery.data;
  const age = profile ? calculateAge(profile.dateOfBirth) : null;
  const bmi = profile ? calculateBmi(profile.weightKg, profile.heightCm) : null;

  return (
    <ProfileScreenShell
      eyebrow="PROFILE"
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
          <ProfileCard style={styles.identityCard}>
            <View style={styles.identityTop}>
              <Avatar name={profile.name} uri={profile.avatarUrl} />
              <View style={styles.identityText}>
                <Text style={styles.identityName}>{profile.name}</Text>
                <Text style={styles.identityEmail}>{profile.email}</Text>
                <Text style={styles.identityStatus}>
                  {profile.emailVerified ? 'Email verified' : 'Email not verified'}
                </Text>
              </View>
            </View>
            <View style={styles.goalLine}>
              <Text style={styles.goalCaption}>CURRENT GOAL</Text>
              <Text style={styles.goalValue}>
                {nutrition ? goalLabel(nutrition.nutritionGoal) : nutritionQuery.isPending ? 'Loading…' : 'Not set'}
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
            <SectionTitle title="Identity & body" />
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
            <SectionTitle title="Goals & nutrition" />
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
            <SectionTitle title="App & account" />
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
              <ProfileRow label="About" value="FitPal · version 1.0.0" onPress={() => router.push('/profile/security')} />
            </ProfileCard>
          </View>

          <ProfileActionButton
            title="Sign out"
            variant="secondary"
            loading={logoutBusy}
            disabled={logoutBusy}
            onPress={confirmLogout}
          />
        </View>
      ) : null}
    </ProfileScreenShell>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.xl },
  identityCard: { paddingVertical: spacing.lg },
  identityTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  identityText: { flex: 1, gap: 4 },
  identityName: { color: brand.cream100, fontSize: 20, fontWeight: '500' },
  identityEmail: { color: brand.cream300, fontSize: 13 },
  identityStatus: { color: brand.cream400, fontSize: 12 },
  goalLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: brand.divider,
  },
  goalCaption: { color: brand.clay, fontSize: 11, letterSpacing: 1.2 },
  goalValue: { color: brand.cream100, fontSize: 15, fontWeight: '500' },
  feedback: { gap: spacing.sm },
  section: { gap: spacing.sm },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
