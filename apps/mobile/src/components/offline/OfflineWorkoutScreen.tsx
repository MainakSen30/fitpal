import React from "react";
import { AppState, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppBackground } from "../ui/AppBackground";
import { GlassCard } from "../ui/GlassCard";
import { PrimaryButton } from "../ui/PrimaryButton";
import { unlockOfflineWorkoutAuthorizationFromStorage } from "../../lib/offline-workout-authorization-storage";
import {
  createOfflineRecoverySession,
  type OfflineRecoveryDenial,
} from "../../lib/offline-recovery-session";
import { createOfflineDraftReadController } from "../../lib/offline-recovery-read";
import { createWorkoutMutationCoordinator } from "../../lib/workout-mutation-coordinator";
import { createWorkoutDraftStorage } from "../../lib/workout-draft-storage";
import { describeRejectedOperations } from "../../lib/workout-draft-projection";
import type { WorkoutDraftDocument } from "../../lib/workout-draft-storage";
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
  "legacy-authorization-record":
    "This saved unlock needs to be set up again after signing in.",
  "revocation-state-missing":
    "This saved unlock is no longer available. Sign in to save it again.",
  "revocation-state-invalid": "The saved unlock could not be verified safely.",
  "revocation-state-unreadable":
    "We couldn't verify the saved unlock on this device.",
  "revocation-state-revoked":
    "This saved unlock was removed. Sign in to save it again.",
  "revocation-in-progress":
    "This saved unlock is being removed. Sign in again if needed.",
  "authorization-epoch-mismatch":
    "This saved unlock is no longer valid. Sign in to save it again.",
  "authorization-generation-mismatch":
    "This saved unlock is no longer valid. Sign in to save it again.",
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

const READ_ERROR_COPY: Record<string, string> = {
  "offline-authorization-required":
    "Unlock is required before viewing this workout.",
  "offline-authorization-invalid": "Unlock expired. Lock and try again.",
  "draft-missing": "No saved workout draft is available on this device.",
  "draft-corrupt": "The saved workout could not be read safely.",
  "draft-storage-error": "We couldn't read the saved workout on this device.",
  "storage-read-error": "We couldn't read the saved workout on this device.",
  "owner-mismatch": "The saved workout belongs to a different account.",
  "workout-mismatch": "The saved workout no longer matches the saved unlock.",
  "no-owner": "No saved workout owner is linked on this device.",
};

function formatSavedAt(savedAt: number): string | null {
  if (!Number.isFinite(savedAt) || savedAt <= 0) return null;
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString();
}

function formatSetDetail(reps: number | null, weightKg: string | null): string {
  const weight = weightKg == null ? null : Number(weightKg);
  const parts = [
    weight == null || Number.isNaN(weight) ? null : `${weight} kg`,
    reps == null ? null : `${reps} reps`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" × ") : "No target";
}

function ReadOnlyWorkoutContent({
  document,
  readOnly,
}: {
  document: WorkoutDraftDocument;
  readOnly: boolean;
}) {
  const snapshot = document.workoutSnapshot;
  if (!snapshot) {
    return (
      <Text style={styles.message}>
        The saved workout snapshot is unavailable.
      </Text>
    );
  }

  const savedAt = formatSavedAt(document.savedAt);
  const pending = document.pendingOperations.length;
  const rejected = describeRejectedOperations(
    document.pendingOperations.filter((op) => op.state === "server_rejected"),
  );
  const statusLabel =
    snapshot.workout.status === "completed" ? "Completed" : "In progress";

  return (
    <View style={styles.workout} testID="offline-workout-content">
      <View style={styles.metaRow}>
        <Text style={styles.metaPill}>{statusLabel}</Text>
        {readOnly ? <Text style={styles.metaPill}>Read-only</Text> : null}
        {pending > 0 ? (
          <Text style={styles.metaPill}>
            {pending} pending change{pending === 1 ? "" : "s"}
          </Text>
        ) : null}
      </View>

      <Text style={styles.workoutName}>
        {snapshot.workout.name?.trim() || "Saved workout"}
      </Text>
      {savedAt ? (
        <Text style={styles.savedAt}>Saved on this device {savedAt}</Text>
      ) : null}
      <Text style={styles.note}>
        This is the saved local copy. It is read-only and is not synced while
        offline.
      </Text>

      {rejected.length > 0 ? (
        <View style={styles.notice}>
          <Text accessibilityRole="alert" style={styles.noticeTitle}>
            Server rejected saved changes
          </Text>
          <Text style={styles.noticeBody}>
            {rejected.join(", ")}. These changes are still stored on this device
            and are not applied.
          </Text>
        </View>
      ) : null}

      {snapshot.exercises.length === 0 ? (
        <Text style={styles.message}>
          No exercises were saved for this workout.
        </Text>
      ) : (
        snapshot.exercises.map((exercise) => (
          <View key={exercise.id} style={styles.exerciseCard}>
            <View style={styles.exerciseHead}>
              <Text style={styles.exercisePosition}>
                {String(exercise.position + 1).padStart(2, "0")}
              </Text>
              <Text style={styles.exerciseName}>
                {exercise.exerciseNameSnapshot}
              </Text>
              <Text style={styles.exerciseMeta}>
                {exercise.sets.length} set
                {exercise.sets.length === 1 ? "" : "s"}
              </Text>
            </View>
            {exercise.sets.length === 0 ? (
              <Text style={styles.setEmpty}>
                No sets saved for this exercise.
              </Text>
            ) : (
              exercise.sets.map((set) => (
                <View
                  key={set.id}
                  accessibilityLabel={`Set ${set.setNumber}: ${formatSetDetail(set.reps, set.weightKg)}. ${
                    set.completed ? "Completed" : "Not completed"
                  }`}
                  style={styles.setRow}
                >
                  <Text style={styles.setIndex}>{set.setNumber}</Text>
                  <Text
                    style={[
                      styles.setDetail,
                      set.completed && styles.setDetailDone,
                    ]}
                  >
                    {formatSetDetail(set.reps, set.weightKg)}
                  </Text>
                  <Text
                    style={[
                      styles.setState,
                      set.completed && styles.setStateDone,
                    ]}
                  >
                    {set.completed ? "Done" : "Not done"}
                  </Text>
                </View>
              ))
            )}
          </View>
        ))
      )}
    </View>
  );
}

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
  // Read-only coordinator: no API client, no session mutation, no capability
  // by default. It receives only the live in-memory capability from this screen.
  const [coordinator] = React.useState(() =>
    createWorkoutMutationCoordinator({
      storage: createWorkoutDraftStorage(),
      api: {
        updateWorkoutSet: async () => {
          throw new Error("offline-recovery-read-only");
        },
        addWorkoutSet: async () => {
          throw new Error("offline-recovery-read-only");
        },
        completeWorkout: async () => {
          throw new Error("offline-recovery-read-only");
        },
      },
      now: () => Date.now(),
      generateId: () => "00000000-0000-0000-0000-000000000000",
      getConnectivity: () => "offline",
      getServerUserId: () => null,
      isServerAuthenticated: () => false,
      getRestrictedCapability: () => {
        const current = session.getState();
        return current.status === "unlocked" ? current.capability : null;
      },
    }),
  );
  const [reader] = React.useState(() =>
    createOfflineDraftReadController({ session, coordinator }),
  );

  const state = React.useSyncExternalStore(
    session.subscribe,
    session.getState,
    session.getState,
  );
  const readState = React.useSyncExternalStore(
    reader.subscribe,
    reader.getState,
    reader.getState,
  );

  React.useEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      session.handleAppStateChange,
    );
    return () => {
      subscription.remove();
      reader.cancel();
      session.lock();
    };
  }, [session, reader]);

  React.useEffect(() => {
    if (state.status !== "unlocked") {
      reader.cancel();
      return;
    }
    reader.start();
  }, [state, reader]);

  const unlocked = state.status === "unlocked";
  const unlocking = state.status === "unlocking";
  const showContent = unlocked && readState.status === "ready";

  return (
    <SafeAreaView style={styles.safe}>
      <AppBackground />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <GlassCard accent style={styles.card}>
          <Text style={styles.eyebrow}>Offline mode</Text>
          <Text style={styles.title}>Saved workout</Text>

          {!unlocked ? (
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
          ) : (
            <>
              <Text style={styles.message}>
                Access is limited to this saved workout.
                {state.readOnly
                  ? " This finished workout is read-only."
                  : " Read-only while offline."}
              </Text>
              {readState.status === "loading" ? (
                <Text style={styles.note}>Loading the saved workout…</Text>
              ) : null}
              {readState.status === "error" ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {READ_ERROR_COPY[readState.reason] ??
                    "The saved workout could not be opened."}
                </Text>
              ) : null}
              {showContent ? (
                <ReadOnlyWorkoutContent
                  document={readState.document}
                  readOnly={state.readOnly}
                />
              ) : null}
              <PrimaryButton
                title="Lock"
                variant="glass"
                onPress={() => {
                  reader.cancel();
                  session.lock();
                }}
                style={styles.button}
              />
              {onRetry ? (
                <PrimaryButton
                  title="Try Again"
                  variant="glass"
                  onPress={() => {
                    reader.cancel();
                    session.lock();
                    onRetry();
                  }}
                  style={styles.button}
                />
              ) : null}
            </>
          )}
        </GlassCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  card: { padding: spacing.lg, gap: spacing.sm, ...glow.card },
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
  message: { color: colors.textMuted, fontSize: 15, lineHeight: 21 },
  note: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.error, fontSize: 13, lineHeight: 18 },
  button: { marginTop: spacing.sm, borderRadius: radii.xl },
  workout: { marginTop: spacing.sm, gap: spacing.sm },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  metaPill: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "600",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: "rgba(255,255,255,0.06)",
    overflow: "hidden",
  },
  workoutName: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  savedAt: { color: colors.textFaint, fontSize: 12, lineHeight: 17 },
  notice: {
    gap: 4,
    padding: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: "rgba(239,68,68,0.08)",
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.18)",
  },
  noticeTitle: { color: colors.error, fontSize: 13, fontWeight: "600" },
  noticeBody: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  exerciseCard: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
  },
  exerciseHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  exercisePosition: {
    color: colors.brand400,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  exerciseName: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: "600",
  },
  exerciseMeta: {
    color: colors.textFaint,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  setEmpty: { color: colors.textMuted, fontSize: 13 },
  setRow: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  setIndex: {
    width: 18,
    color: colors.textFaint,
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  setDetail: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 14,
    fontVariant: ["tabular-nums"],
  },
  setDetailDone: { color: colors.textMuted },
  setState: { color: colors.textFaint, fontSize: 12 },
  setStateDone: { color: colors.success },
});
