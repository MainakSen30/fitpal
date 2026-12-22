import React from "react";
import { Alert, StyleSheet, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { Badge, Button, Heading, Surface, Text } from "../primitives";
import {
  enableOfflineWorkoutAuthorization,
  type OfflineWorkoutProvisioningFailure,
} from "../../lib/offline-workout-authorization-storage";
import { borderWidths, spacing, useTheme } from "../../theme";
import { confirmOfflineRecovery } from "./offline-recovery-confirmation";

type Availability = "checking" | "available" | "unavailable";
type Status = "idle" | "saving" | "saved";

const FAILURE_COPY: Record<OfflineWorkoutProvisioningFailure, string> = {
  "opt-in-required": "Confirm that you want to enable offline recovery.",
  "not-server-authenticated": "Sign in again to enable offline recovery.",
  "email-verification-required": "Verify your email before enabling offline recovery.",
  superseded:
    "Your account changed while saving. Review this workout and try again.",
  "biometric-check-failed":
    "Biometric authentication is unavailable right now. Try again.",
  "biometrics-unavailable":
    "Biometric authentication isn't available on this device.",
  "owner-missing": "This saved workout is not linked to the current account.",
  "owner-storage-error":
    "We couldn't read the saved workout owner on this device. Try again.",
  "draft-missing": "There is no saved workout to protect right now.",
  "draft-corrupt":
    "The saved workout could not be read safely. Nothing was changed.",
  "draft-storage-error":
    "We couldn't read the saved workout on this device. Try again.",
  "identity-mismatch": "This saved workout belongs to a different account.",
  "workout-mismatch": "The saved workout no longer matches this session.",
  "completed-finalized": "This finished workout has nothing left to recover.",
  "ambiguous-draft-workout":
    "The saved workout is ambiguous, so it cannot be protected.",
  "invalid-draft":
    "This saved workout cannot be protected for offline recovery.",
  "invalid-clock": "The device time looks incorrect. Check it and try again.",
  "write-failed":
    "We couldn't save offline recovery on this device. Try again.",
  "cleanup-failed":
    "We couldn't confirm offline recovery was turned off. Try again before leaving this device.",
  "write-auth-cancelled":
    "Biometric authentication was cancelled. No new recovery was saved.",
  "write-biometric-unavailable":
    "Biometric authentication isn't available right now. No new recovery was saved.",
};

/**
 * Small explicit opt-in surface. Rendered only when a recoverable saved
 * workout exists. It never enables offline access; it only provisions the
 * biometric-protected recovery record for a later phase.
 */
export function OfflineRecoveryCard({ readOnly }: { readOnly: boolean }) {
  const { colors } = useTheme();
  const [availability, setAvailability] =
    React.useState<Availability>("checking");
  const [status, setStatus] = React.useState<Status>("idle");
  const [failure, setFailure] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      setAvailability(
        SecureStore.canUseBiometricAuthentication()
          ? "available"
          : "unavailable",
      );
    } catch {
      setAvailability("unavailable");
    }
  }, []);

  const save = async () => {
    setStatus("saving");
    setFailure(null);
    try {
      const result = await enableOfflineWorkoutAuthorization();
      if (result.ok) {
        setStatus("saved");
        return;
      }
      setFailure(FAILURE_COPY[result.reason]);
    } catch {
      setFailure(
        "We couldn't save offline recovery on this device. Try again.",
      );
    }
    setStatus("idle");
  };

  const confirm = () => {
    confirmOfflineRecovery(
      (title, message, buttons) => Alert.alert(title, message, buttons),
      () => void save(),
    );
  };

  if (status === "saved") {
    return (
      <Surface style={styles.card}>
        <Badge label="Saved" tone="primary" />
        <Heading variant="item">Offline recovery is saved</Heading>
        <Text variant="bodySmall" tone="secondary">
          Protected for 7 days. Offline access is not available in this version
          yet.
        </Text>
      </Surface>
    );
  }

  const unavailable = availability === "unavailable";
  const saving = status === "saving";

  return (
    <Surface style={styles.card}>
      <View style={styles.head}>
        <Heading variant="item">Offline recovery</Heading>
        <Badge label="On-device" tone="neutral" />
      </View>
      <Text variant="bodySmall" tone="secondary">
        Save this workout so you can reopen it after a restart. Unlocking uses
        your device biometrics. Your workout draft stays on this device and is
        not encrypted by this setting.
        {readOnly
          ? " This finished workout can only be reopened read-only."
          : ""}
      </Text>
      {unavailable ? (
        <Text variant="bodySmall" style={{ color: colors.stateDangerText }}>
          Biometric authentication isn&apos;t available on this device, so
          offline recovery can&apos;t be enabled.
        </Text>
      ) : (
        <Text variant="caption" tone="muted">
          {availability === "checking"
            ? "Checking device biometrics…"
            : "Offline access is not available in this version yet."}
        </Text>
      )}
      {failure ? (
        <Text
          accessibilityRole="alert"
          variant="bodySmall"
          style={[
            styles.error,
            { borderLeftColor: colors.accentSecondary },
          ]}
        >
          {failure}
        </Text>
      ) : null}
      <Button
        title={saving ? "Saving" : "Enable offline recovery"}
        variant="secondary"
        onPress={confirm}
        loading={saving}
        disabled={saving || unavailable || availability === "checking"}
        fullWidth
      />
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing[3] },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[3],
  },
  error: {
    borderLeftWidth: borderWidths.control,
    paddingLeft: spacing[3],
  },
});
