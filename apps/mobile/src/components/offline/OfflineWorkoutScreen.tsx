import React from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Badge, Button, Heading, Screen, Surface, Text } from "../primitives";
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
import {
  borderWidths,
  componentSizes,
  radii,
  spacing,
  useTheme,
} from "../../theme";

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
    "Sign in online to re-enable offline workout recovery.",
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
  const { colors } = useTheme();
  const snapshot = document.workoutSnapshot;
  if (!snapshot) {
    return (
      <Text variant="bodySmall" tone="secondary">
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
        <Badge label={statusLabel} tone="neutral" />
        {readOnly ? <Badge label="Read-only" tone="highlight" /> : null}
        {pending > 0 ? (
          <Badge
            label={`${pending} pending change${pending === 1 ? "" : "s"}`}
            tone="primary"
          />
        ) : null}
      </View>

      <Heading variant="subtitle">
        {snapshot.workout.name?.trim() || "Saved workout"}
      </Heading>
      {savedAt ? (
        <Text variant="caption" tone="muted">
          Saved on this device {savedAt}
        </Text>
      ) : null}
      <Text variant="bodySmall" tone="secondary">
        This is the saved local copy. It is read-only and is not synced while
        offline.
      </Text>

      {rejected.length > 0 ? (
        <View
          style={[
            styles.notice,
            {
              borderLeftColor: colors.accentSecondary,
              backgroundColor: colors.surface2,
            },
          ]}
        >
          <Text accessibilityRole="alert" variant="label" tone="primary">
            Server rejected saved changes
          </Text>
          <Text variant="bodySmall" tone="secondary">
            {rejected.join(", ")}. These changes are still stored on this device
            and are not applied.
          </Text>
        </View>
      ) : null}

      {snapshot.exercises.length === 0 ? (
        <Text variant="bodySmall" tone="secondary">
          No exercises were saved for this workout.
        </Text>
      ) : (
        snapshot.exercises.map((exercise) => (
          <View
            key={exercise.id}
            style={[
              styles.exerciseCard,
              { borderTopColor: colors.borderStrong },
            ]}
          >
            <View style={styles.exerciseHead}>
              <Text variant="label" tone="muted">
                {String(exercise.position + 1).padStart(2, "0")}
              </Text>
              <Text variant="item" style={styles.exerciseName}>
                {exercise.exerciseNameSnapshot}
              </Text>
              <Text variant="caption" tone="muted">
                {exercise.sets.length} set
                {exercise.sets.length === 1 ? "" : "s"}
              </Text>
            </View>
            {exercise.sets.length === 0 ? (
              <Text variant="bodySmall" tone="secondary">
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
                  <Text variant="caption" tone="muted" style={styles.setIndex}>
                    {set.setNumber}
                  </Text>
                  <Text
                    variant="bodySmall"
                    tone={set.completed ? "muted" : "primary"}
                    style={styles.setDetail}
                  >
                    {formatSetDetail(set.reps, set.weightKg)}
                  </Text>
                  <Text
                    variant="caption"
                    style={{
                      color: set.completed
                        ? colors.stateSuccess
                        : colors.textMuted,
                    }}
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
  const { colors } = useTheme();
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
    <Screen contentContainerStyle={styles.scrollContent}>
      <Surface style={styles.card} shadow="lg">
        <Text variant="label" tone="muted">
          Offline mode
        </Text>
        <Heading variant="title">Saved workout</Heading>

        {!unlocked ? (
          <>
            <Text variant="body" tone="secondary">
              {onRetry
                ? "We could not check your saved sign-in. You can retry, or unlock the saved workout on this device."
                : "Unlock the saved workout on this device with biometrics. No server session is created."}
            </Text>
            {state.status === "denied" ? (
              <Text
                accessibilityRole="alert"
                variant="bodySmall"
                tone="primary"
                style={[
                  styles.error,
                  { borderLeftColor: colors.accentSecondary },
                ]}
              >
                {UNLOCK_ERROR_COPY[state.reason]}
              </Text>
            ) : null}
            <View style={styles.actions}>
              <Button
                title={unlocking ? "Unlocking" : "Unlock saved workout"}
                loading={unlocking}
                disabled={unlocking}
                onPress={() => void session.unlock()}
                fullWidth
              />
              {onRetry ? (
                <Button
                  title="Try Again"
                  variant="secondary"
                  onPress={onRetry}
                  fullWidth
                />
              ) : null}
            </View>
          </>
        ) : (
          <>
            <Text variant="body" tone="secondary">
              Access is limited to this saved workout.
              {state.readOnly
                ? " This finished workout is read-only."
                : " Read-only while offline."}
            </Text>
            {readState.status === "loading" ? (
              <Text variant="bodySmall" tone="muted">
                Loading the saved workout…
              </Text>
            ) : null}
            {readState.status === "error" ? (
              <Text
                accessibilityRole="alert"
                variant="bodySmall"
                tone="primary"
                style={[
                  styles.error,
                  { borderLeftColor: colors.accentSecondary },
                ]}
              >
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
            <View style={styles.actions}>
              <Button
                title="Lock"
                variant="secondary"
                onPress={() => {
                  reader.cancel();
                  session.lock();
                }}
                fullWidth
              />
              {onRetry ? (
                <Button
                  title="Try Again"
                  variant="secondary"
                  onPress={() => {
                    reader.cancel();
                    session.lock();
                    onRetry();
                  }}
                  fullWidth
                />
              ) : null}
            </View>
          </>
        )}
      </Surface>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: spacing[6],
  },
  card: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    padding: spacing[5],
    gap: spacing[3],
  },
  actions: {
    gap: spacing[3],
    marginTop: spacing[2],
  },
  error: {
    borderLeftWidth: borderWidths.control,
    paddingLeft: spacing[3],
  },
  workout: {
    marginTop: spacing[2],
    gap: spacing[3],
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[2],
  },
  notice: {
    gap: spacing[1],
    padding: spacing[3],
    borderLeftWidth: borderWidths.card,
    borderRadius: radii.none,
  },
  exerciseCard: {
    gap: spacing[2],
    paddingTop: spacing[3],
    borderTopWidth: borderWidths.hairline,
  },
  exerciseHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
  },
  exerciseName: {
    flex: 1,
  },
  setRow: {
    minHeight: componentSizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
  },
  setIndex: {
    width: 20,
  },
  setDetail: {
    flex: 1,
  },
});
