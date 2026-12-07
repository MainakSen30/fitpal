import React from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppBackground } from "../ui/AppBackground";
import { GlassCard } from "../ui/GlassCard";
import { PrimaryButton } from "../ui/PrimaryButton";
import { unlockOfflineWorkoutAuthorizationFromStorage } from "../../lib/offline-workout-authorization-storage";
import {
  createOfflineRecoverySession,
  type OfflineRecoveryDenial,
} from "../../lib/offline-recovery-session";
import { colors, glow, radii, spacing } from "../../theme/tokens";

const UNLOCK_ERROR_COPY: Record<OfflineRecoveryDenial, string> = {
  "capability-invalid": "Unlock expired. Try again.",
  superseded: "Unlock was interrupted. Try again.",
  "missing-record": "No saved workout is available on this device.",
  "auth-cancelled-or-rejected": "Biometric authentication was cancelled.",
  "biometric-unavailable":
    "Biometric authentication isn't available right now.",
  "protected-key-invalidated":
    "The saved unlock is no longer valid. Try again.",
  "secure-store-failure":
    "We couldn't unlock the saved workout on this device.",
  "malformed-record": "The saved unlock could not be read safely.",
  "expired-record": "The saved unlock has expired. Sign in to save it again.",
  "clock-rollback": "The device time looks incorrect. Check it and try again.",
  "owner-missing": "No saved workout owner is linked on this device.",
  "owner-storage-error": "We couldn't read the saved workout owner.",
  "draft-missing": "No saved workout draft is available on this device.",
  "draft-corrupt": "The saved workout could not be read safely.",
  "draft-storage-error": "We couldn't read the saved workout on this device.",
  "identity-mismatch": "The saved workout belongs to a different account.",
  "workout-mismatch": "The saved workout no longer matches the saved unlock.",
  "completed-finalized": "This finished workout has nothing left to recover.",
  "ambiguous-draft-workout":
    "The saved workout is ambiguous and cannot be opened.",
  "invalid-draft": "The saved workout cannot be opened offline.",
  "invalid-clock": "The device time looks incorrect. Check it and try again.",
};

/**
 * Restricted offline shell. It never renders tabs, queries or mutation
 * controls, and shows no draft content until the protected unlock has issued a
 * currently valid capability. Locking on background/inactive is immediate.
 */
export function OfflineWorkoutScreen({ onRetry }: { onRetry?: () => void }) {
  const [session] = React.useState(() =>
    createOfflineRecoverySession({
      unlock: unlockOfflineWorkoutAuthorizationFromStorage,
    }),
  );
  const state = React.useSyncExternalStore(
    session.subscribe,
    session.getState,
    session.getState,
  );

  React.useEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      session.handleAppStateChange,
    );
    return () => {
      subscription.remove();
      session.lock();
    };
  }, [session]);

  const unlocked = state.status === "unlocked";
  const unlocking = state.status === "unlocking";

  return (
    <SafeAreaView style={styles.safe}>
      <AppBackground />
      <View style={styles.content}>
        <GlassCard accent style={styles.card}>
          <Text style={styles.eyebrow}>Offline mode</Text>
          <Text style={styles.title}>
            {unlocked ? "Saved workout unlocked" : "Saved workout"}
          </Text>
          {unlocked ? (
            <>
              <Text style={styles.message}>
                Access is limited to this saved workout.
                {state.readOnly ? " This finished workout is read-only." : ""}
              </Text>
              <Text style={styles.note}>
                Editing, replay and sync aren&apos;t available in this version.
                Locking or leaving requires a fresh biometric unlock.
              </Text>
              <PrimaryButton
                title="Lock"
                variant="glass"
                onPress={() => session.lock()}
                style={styles.button}
              />
            </>
          ) : (
            <>
              <Text style={styles.message}>
                {onRetry
                  ? "We could not check your saved sign-in. You can retry, or unlock the saved workout on this device."
                  : "Unlock the saved workout on this device with biometrics. No server session is created."}
              </Text>
              {state.status === "denied" ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {UNLOCK_ERROR_COPY[state.reason]}
                </Text>
              ) : null}
              <PrimaryButton
                title={unlocking ? "Unlocking" : "Unlock saved workout"}
                loading={unlocking}
                disabled={unlocking}
                onPress={() => void session.unlock()}
                style={styles.button}
              />
              {onRetry ? (
                <PrimaryButton
                  title="Try Again"
                  variant="glass"
                  onPress={onRetry}
                  style={styles.button}
                />
              ) : null}
            </>
          )}
        </GlassCard>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  card: {
    padding: spacing.lg,
    gap: spacing.sm,
    ...glow.card,
  },
  eyebrow: {
    color: colors.brand400,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  message: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 21,
  },
  note: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  error: {
    color: colors.error,
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    marginTop: spacing.sm,
    borderRadius: radii.xl,
  },
});
