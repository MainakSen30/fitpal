import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BrandLogo } from '../ui/BrandLogo';
import { ScreenEntrance } from '../ui/ScreenEntrance';
import { Button, Heading, Screen, Text } from '../primitives';
import { spacing } from '../../theme';

/** The existing UI-14 authentication choice, now the signed-out destination. */
export function AuthChoice() {
  const router = useRouter();
  return (
    <Screen contentContainerStyle={styles.content}>
      <ScreenEntrance>
        <View style={styles.header}>
          <BrandLogo size={44} />
          <Text variant="label" tone="muted" style={styles.eyebrow}>
            Welcome
          </Text>
          <Heading variant="display">Your training starts here</Heading>
          <Text variant="body" tone="secondary">
            Track your workouts. Own your progress.
          </Text>
        </View>
      </ScreenEntrance>

      <ScreenEntrance delay={80}>
        <View style={styles.footer}>
          <View style={styles.actions}>
            <Button
              title="Create account"
              onPress={() => router.push('/(auth)/signup')}
              fullWidth
            />
            <Button
              title="Sign in"
              variant="secondary"
              onPress={() => router.push('/(auth)/login')}
              fullWidth
            />
          </View>
          <Text variant="caption" tone="muted" style={styles.hint}>
            Signing in keeps your saved routines and history on every device
          </Text>
        </View>
      </ScreenEntrance>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingTop: spacing[8],
    paddingBottom: spacing[8],
  },
  header: {
    gap: spacing[3],
  },
  eyebrow: {
    marginTop: spacing[4],
  },
  footer: {
    gap: spacing[4],
  },
  actions: {
    gap: spacing[3],
  },
  hint: {
    textAlign: 'center',
  },
});
