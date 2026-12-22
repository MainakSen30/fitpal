import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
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
import { Text } from '../../src/components/primitives';
import { deleteAccount, profileErrorMessage } from '../../src/lib/profile';
import { session } from '../../src/lib/session';
import { borderWidths, radii, spacing, useTheme } from '../../src/theme';

const valueOrNotSet = (value: string | null | undefined) => value?.trim() || 'Not set';

export default function SecurityProfileScreen() {
  const router = useRouter();
  const { colors } = useTheme();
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
            <SectionTitle index={1} title="Identity" />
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
            <SectionTitle index={2} title="Password & recovery" />
            <ProfileCard>
              <Text variant="caption" tone="muted">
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
            <SectionTitle index={3} title="About" />
            <ProfileCard>
              <ProfileRow label="App" value="FitPal" />
              <ProfileRow label="Version" value={appVersion} />
              <Text variant="caption" tone="muted">
                Training notebook for Lifters. No unsupported links are shown.
              </Text>
            </ProfileCard>
          </View>

          <View style={styles.section}>
            <SectionTitle index={4} title="Session" />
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
              style={({ pressed }) => [
                styles.deleteButton,
                { borderColor: colors.accentSecondary },
                pressed && styles.pressed,
              ]}
            >
              <Text variant="label" style={{ color: colors.stateDangerText }}>
                {deleting ? 'Deleting account…' : 'Delete account'}
              </Text>
            </Pressable>
            <Text variant="caption" tone="muted">
              Deleting your account permanently removes your FitPal data.
            </Text>
          </View>
        </View>
      ) : null}
    </ProfileScreenShell>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing[6] },
  section: { gap: spacing[3] },
  deleteButton: {
    minHeight: 48,
    borderRadius: radii.none,
    borderWidth: borderWidths.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
});
