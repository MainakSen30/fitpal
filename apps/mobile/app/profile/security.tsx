import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  FeedbackBanner,
  ProfileActionButton,
  ProfileCard,
  ProfileRow,
  ProfileScreenShell,
  SectionTitle,
} from '../../src/components/profile/ProfileUI';
import { useProfileLogout, useProfileQuery } from '../../src/components/profile/useProfileData';
import { deleteAccount, profileErrorMessage } from '../../src/lib/profile';
import { session } from '../../src/lib/session';
import { brand, colors, radii, spacing } from '../../src/theme/tokens';

const valueOrNotSet = (value: string | null | undefined) => value?.trim() || 'Not set';

export default function SecurityProfileScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useProfileQuery();
  const { confirm: confirmLogout, busy: logoutBusy } = useProfileLogout();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profile = query.data;
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  async function removeAccount() {
    setDeleting(true);
    setError(null);
    try {
      await deleteAccount();
      const cleaned = await session.invalidate();
      queryClient.clear();
      if (!cleaned) {
        Alert.alert(
          'Account removed',
          'We could not clear the saved sign-in on this device. Close and reopen FitPal to finish signing out.',
        );
      }
      router.replace('/(auth)/login');
    } catch (cause) {
      setError(profileErrorMessage(cause));
    } finally {
      setDeleting(false);
    }
  }

  function confirmDelete() {
    if (deleting) return;
    Alert.alert(
      'Delete account?',
      'This permanently removes your FitPal account, workouts, plans and nutrition data. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => void removeAccount() },
      ],
    );
  }

  return (
    <ProfileScreenShell
      eyebrow="PROFILE · ACCOUNT"
      title="Account & security"
      description="Verification, recovery and account control."
      onBack={() => router.back()}
      loading={query.isPending}
      error={query.message}
      onRetry={() => void query.refetch()}
      refreshing={query.isFetching}
      onRefresh={() => void query.refetch()}
    >
      {profile ? (
        <View style={styles.stack}>
          {error ? <FeedbackBanner message={error} /> : null}

          <View style={styles.section}>
            <SectionTitle title="Identity" />
            <ProfileCard>
              <ProfileRow label="Email" value={profile.email} />
              <ProfileRow
                label="Email status"
                value={profile.emailVerified ? 'Verified' : 'Not verified'}
              />
              <ProfileRow label="Phone" value={valueOrNotSet(profile.phone)} />
              <ProfileRow
                label="Phone status"
                value={profile.phoneVerified ? 'Verified' : 'Not verified'}
              />
              <ProfileRow
                label="Google sign-in"
                value={profile.googleLinked ? 'Linked' : 'Not linked'}
              />
            </ProfileCard>
          </View>

          <View style={styles.section}>
            <SectionTitle title="Password & recovery" />
            <ProfileCard>
              <Text style={styles.note}>
                Reset your password with a one-time code sent to the verified email on your account.
              </Text>
              <ProfileActionButton
                title="Reset password"
                variant="secondary"
                onPress={() => router.push('/(auth)/forgot-password')}
              />
            </ProfileCard>
          </View>

          <View style={styles.section}>
            <SectionTitle title="About" />
            <ProfileCard>
              <ProfileRow label="App" value="FitPal" />
              <ProfileRow label="Version" value={appVersion} />
              <Text style={styles.note}>Training notebook for Lifters. No unsupported links are shown.</Text>
            </ProfileCard>
          </View>

          <View style={styles.section}>
            <SectionTitle title="Session" />
            <ProfileActionButton
              title="Sign out"
              variant="secondary"
              loading={logoutBusy}
              disabled={logoutBusy || deleting}
              onPress={confirmLogout}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete account"
              accessibilityState={{ disabled: deleting }}
              onPress={confirmDelete}
              disabled={deleting || logoutBusy}
              style={({ pressed }) => [styles.deleteButton, pressed && styles.pressed]}
            >
              <Text style={styles.deleteText}>
                {deleting ? 'Deleting account…' : 'Delete account'}
              </Text>
            </Pressable>
            <Text style={styles.note}>Deleting your account permanently removes your FitPal data.</Text>
          </View>
        </View>
      ) : null}
    </ProfileScreenShell>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.lg },
  section: { gap: spacing.sm },
  note: { color: brand.cream400, fontSize: 12, lineHeight: 18 },
  deleteButton: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteText: { color: colors.error, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.78 },
});
