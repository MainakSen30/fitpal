import React from "react";
import { Alert, StyleSheet, Text } from "react-native";
import * as SecureStore from "expo-secure-store";
import { DashboardActionButton, DashboardCard } from "../dashboard/DashboardUI";
import {
  enableOfflineWorkoutAuthorization,
  type OfflineWorkoutProvisioningFailure,
} from "../../lib/offline-workout-authorization-storage";
import { brand, spacing } from "../../theme/tokens";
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
      <DashboardCard style={styles.card}>
        <Text style={styles.title}>Offline recovery is saved</Text>
        <Text style={styles.body}>
          Protected for 7 days. Offline access is not available in this version
          yet.
        </Text>
      </DashboardCard>
    );
  }

  const unavailable = availability === "unavailable";
  const saving = status === "saving";

  return (
    <DashboardCard style={styles.card}>
      <Text style={styles.title}>Offline recovery</Text>
      <Text style={styles.body}>
        Save this workout so you can reopen it after a restart. Unlocking uses
        your device biometrics. Your workout draft stays on this device and is
        not encrypted by this setting.
        {readOnly
          ? " This finished workout can only be reopened read-only."
          : ""}
      </Text>
      {unavailable ? (
        <Text style={styles.warning}>
          Biometric authentication isn&apos;t available on this device, so
          offline recovery can&apos;t be enabled.
        </Text>
      ) : (
        <Text style={styles.note}>
          {availability === "checking"
            ? "Checking device biometrics…"
            : "Offline access is not available in this version yet."}
        </Text>
      )}
      {failure ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {failure}
        </Text>
      ) : null}
      <DashboardActionButton
        title={saving ? "Saving" : "Enable offline recovery"}
        variant="secondary"
        onPress={confirm}
        loading={saving}
        disabled={saving || unavailable || availability === "checking"}
        style={styles.action}
      />
    </DashboardCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  title: { color: brand.cream100, fontSize: 15, fontWeight: "600" },
  body: { color: brand.cream300, fontSize: 13, lineHeight: 20 },
  note: { color: brand.cream400, fontSize: 12, lineHeight: 18 },
  warning: { color: brand.clay, fontSize: 12, lineHeight: 18 },
  error: { color: brand.clay, fontSize: 12, lineHeight: 18 },
  action: { marginTop: spacing.xs },
});
