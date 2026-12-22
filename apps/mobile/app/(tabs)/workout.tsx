import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { Badge, Button, Heading, Progress, Screen, Surface, Text } from '../../src/components/primitives';
import {
  TrainingEmptyState,
  TrainingErrorState,
  TrainingNotice,
  TrainingSkeleton,
} from '../../src/components/training/TrainingUI';
import { RestTimerCard } from '../../src/components/rest-timer';
import { OfflineRecoveryCard } from '../../src/components/workout/OfflineRecoveryCard';
import { useRestTimer } from '../../src/lib/rest-timer-provider';
import { findWorkoutSetContext, shouldStartRestTimerAfterSetMutation } from '../../src/lib/workout-rest-timer';
import {
  dashboardErrorMessage,
  dashboardKeys,
  fetchWorkouts,
  formatWorkoutDate,
  selectActiveWorkout,
} from '../../src/lib/dashboard';
import {
  fetchWorkout,
  workoutErrorMessage,
  workoutKeys,
  workoutProgress,
  workoutSetSummary,
  type WorkoutDetail,
  type WorkoutExercise,
} from '../../src/lib/workout';
import { createDefaultWorkoutMutationCoordinator } from '../../src/lib/workout-mutation-coordinator';
import {
  createWorkoutDraftStorage,
  type WorkoutDraftOperation,
} from '../../src/lib/workout-draft-storage';
import {
  describeRejectedOperations,
  draftForWorkout,
  isServerConfirmedOutcome,
  loadWorkoutDraftForProjection,
  projectWorkoutDetail,
  recoverableDraftWorkout,
  workoutDraftProjectionKeys,
} from '../../src/lib/workout-draft-projection';
import { useConnectivity } from '../../src/lib/connectivity';
import { deviceTimezone, weeklyPlanKeys } from '../../src/lib/weekly-plan';
import { logbookKeys } from '../../src/lib/logbook';
import { useSessionSnapshot } from '../../src/lib/session';
import { resolveOfflineWorkoutRecovery } from '../../src/lib/offline-workout-authorization';
import { borderWidths, componentSizes, radii, spacing, useTheme } from '../../src/theme';

export default function WorkoutScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const restTimer = useRestTimer();
  const { colors } = useTheme();
  const sessionState = useSessionSnapshot();
  const connectivity = useConnectivity();
  const connectivityRef = React.useRef(connectivity);
  connectivityRef.current = connectivity;
  const coordinator = React.useMemo(
    () => createDefaultWorkoutMutationCoordinator({ getConnectivity: () => connectivityRef.current }),
    [],
  );
  // Shared read-only source for projecting the persisted draft onto the server query.
  const draftStorage = React.useMemo(() => createWorkoutDraftStorage(), []);
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = sessionState.status === 'authenticated' && userId !== 'anonymous';
  const [timezone] = useState(deviceTimezone);

  const workoutsQuery = useQuery({
    queryKey: dashboardKeys.workouts(userId),
    queryFn: fetchWorkouts,
    enabled,
    staleTime: 15_000,
  });

  const workouts = workoutsQuery.data ?? [];
  const serverActiveWorkout = useMemo(() => selectActiveWorkout(workouts), [workouts]);

  // One draft per user: discover it from the authenticated user scope rather
  // than the server list, so an offline restart can still recover the session.
  const draftQuery = useQuery({
    queryKey: workoutDraftProjectionKeys.draft(userId),
    queryFn: () =>
      loadWorkoutDraftForProjection({
        userId,
        storage: draftStorage,
      }),
    enabled,
    staleTime: 0,
  });
  const persistedDraft = draftQuery.data ?? null;
  const activeWorkout = serverActiveWorkout ?? recoverableDraftWorkout(persistedDraft);
  const activeDraft = useMemo(
    () => draftForWorkout(persistedDraft, activeWorkout?.id ?? null),
    [persistedDraft, activeWorkout],
  );
  // Opt-in is offered only when a saved workout can actually be provisioned.
  const draftRecovery = useMemo(
    () => (persistedDraft ? resolveOfflineWorkoutRecovery(persistedDraft) : null),
    [persistedDraft],
  );

  const detailQuery = useQuery({
    queryKey: workoutKeys.detail(userId, activeWorkout?.id ?? 'none'),
    queryFn: () => {
      if (!activeWorkout) throw new Error('Workout not loaded');
      return fetchWorkout(activeWorkout.id);
    },
    enabled: enabled && Boolean(activeWorkout),
    staleTime: 15_000,
  });
  const detail = detailQuery.data;

  const projection = useMemo(
    () => projectWorkoutDetail(detail ?? null, activeDraft),
    [detail, activeDraft],
  );
  const displayedDetail = projection?.detail ?? null;
  const rejectedOperations = projection?.rejectedOperations ?? [];
  const projectionPending = enabled && draftQuery.isPending;

  const refresh = useCallback(async () => {
    await Promise.all([workoutsQuery.refetch(), draftQuery.refetch()]);
    if (activeWorkout) await detailQuery.refetch();
  }, [workoutsQuery.refetch, draftQuery.refetch, detailQuery.refetch, activeWorkout]);

  const setMutation = useMutation({
    mutationFn: async (variables: {
      setId: string;
      completed: boolean;
      exerciseName?: string;
      setNumber?: number;
    }) => {
      if (!activeWorkout || !displayedDetail) throw new Error('Workout not loaded');
      const outcome = await coordinator.mutate({
        type: 'update-set',
        workoutId: activeWorkout.id,
        setId: variables.setId,
        completed: variables.completed,
        snapshot: { workout: displayedDetail.workout, exercises: displayedDetail.exercises },
      });
      if (outcome.kind === 'rejected') throw outcome;
      return outcome;
    },
    onSuccess: (outcome, variables) => {
      // Only server-confirmed outcomes may enter the server query cache.
      if (activeWorkout && isServerConfirmedOutcome(outcome)) {
        queryClient.setQueryData(workoutKeys.detail(userId, activeWorkout.id), (prev: WorkoutDetail | undefined) =>
          prev ? { ...prev, workout: outcome.snapshot.workout, exercises: outcome.snapshot.exercises } : prev,
        );
        void queryClient.invalidateQueries({ queryKey: workoutKeys.detail(userId, activeWorkout.id) });
      }
      if (
        shouldStartRestTimerAfterSetMutation({
          completed: variables.completed,
          exerciseName: variables.exerciseName,
          setNumber: variables.setNumber,
        })
      ) {
        restTimer.start(undefined, {
          ...(variables.exerciseName ? { exerciseName: variables.exerciseName } : {}),
          ...(typeof variables.setNumber === 'number' ? { setNumber: variables.setNumber } : {}),
        });
      }
    },
    onSettled: () => {
      // Every outcome changes the persisted draft (pending, rejected or confirmed).
      void queryClient.invalidateQueries({ queryKey: workoutDraftProjectionKeys.all(userId) });
    },
    onError: (error) => {
      const rejected = typeof error === 'object' && error !== null && 'kind' in error && (error as { kind?: unknown }).kind === 'rejected'
        ? (error as { reason?: unknown })
        : null;
      const msg = rejected ? String(rejected.reason ?? 'rejected') : workoutErrorMessage(error);
      Alert.alert('Unable to update set', msg);
    },
  });

  const addSetMutation = useMutation({
    mutationFn: async (exercise: WorkoutExercise) => {
      if (!activeWorkout || !displayedDetail) throw new Error('Workout not loaded');
      const last = exercise.sets[exercise.sets.length - 1];
      const outcome = await coordinator.mutate({
        type: 'add-set',
        workoutId: activeWorkout.id,
        workoutExerciseId: exercise.id,
        ...(last?.reps != null ? { reps: last.reps } : {}),
        ...(last?.weightKg != null ? { weightKg: Number(last.weightKg) } : {}),
        snapshot: { workout: displayedDetail.workout, exercises: displayedDetail.exercises },
      });
      if (outcome.kind === 'rejected') throw outcome;
      return outcome;
    },
    onSuccess: (outcome) => {
      if (activeWorkout && isServerConfirmedOutcome(outcome)) {
        queryClient.setQueryData(workoutKeys.detail(userId, activeWorkout.id), (prev: WorkoutDetail | undefined) =>
          prev ? { ...prev, workout: outcome.snapshot.workout, exercises: outcome.snapshot.exercises } : prev,
        );
        void queryClient.invalidateQueries({ queryKey: workoutKeys.detail(userId, activeWorkout.id) });
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: workoutDraftProjectionKeys.all(userId) });
    },
    onError: (error) => {
      const rejected = typeof error === 'object' && error !== null && 'kind' in error && (error as { kind?: unknown }).kind === 'rejected'
        ? (error as { reason?: unknown })
        : null;
      const msg = rejected ? String(rejected.reason ?? 'rejected') : workoutErrorMessage(error);
      Alert.alert('Unable to add set', msg);
    },
  });

  const completeMutation = useMutation({
    mutationFn: async () => {
      if (!activeWorkout || !displayedDetail) throw new Error('Workout not loaded');
      const outcome = await coordinator.mutate({
        type: 'complete-workout',
        workoutId: activeWorkout.id,
        snapshot: { workout: displayedDetail.workout, exercises: displayedDetail.exercises },
      });
      if (outcome.kind === 'rejected') throw outcome;
      return outcome;
    },
    onSuccess: async (outcome) => {
      // Only a server-confirmed completion may leave the screen or refresh server caches.
      if (!isServerConfirmedOutcome(outcome)) {
        Alert.alert(
          'Workout saved on this device',
          'FitPal could not confirm this workout with the server. Your progress is saved locally and nothing is marked finished on the server.',
        );
        return;
      }
      restTimer.skip();
      if (activeWorkout) {
        queryClient.setQueryData(workoutKeys.detail(userId, activeWorkout.id), (prev: WorkoutDetail | undefined) =>
          prev ? { ...prev, workout: outcome.snapshot.workout, exercises: outcome.snapshot.exercises } : prev,
        );
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dashboardKeys.workouts(userId) }),
        queryClient.invalidateQueries({ queryKey: weeklyPlanKeys.all(userId) }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.weekly(userId) }),
        queryClient.invalidateQueries({ queryKey: logbookKeys.all(userId) }),
      ]);
      router.replace('/(tabs)');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: workoutDraftProjectionKeys.all(userId) });
    },
    onError: (error) => {
      const rejected = typeof error === 'object' && error !== null && 'kind' in error && (error as { kind?: unknown }).kind === 'rejected'
        ? (error as { reason?: unknown })
        : null;
      const msg = rejected ? String(rejected.reason ?? 'rejected') : workoutErrorMessage(error);
      Alert.alert('Unable to finish workout', msg);
    },
  });

  const confirmComplete = () => {
    Alert.alert('Finish workout?', 'Your completed sets will be saved to this session.', [
      { text: 'Keep training', style: 'cancel' },
      { text: 'Finish', onPress: () => completeMutation.mutate() },
    ]);
  };

  const busyWithSets = setMutation.isPending || addSetMutation.isPending;
  const workoutsFailed = workoutsQuery.isError && workoutsQuery.data === undefined;
  const detailFailed = detailQuery.isError && detailQuery.data === undefined;
  const staleRefreshFailed =
    (workoutsQuery.isError && workoutsQuery.data !== undefined) ||
    (detailQuery.isError && detailQuery.data !== undefined);

  return (
    <Screen
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={workoutsQuery.isFetching || detailQuery.isFetching || draftQuery.isFetching}
            onRefresh={() => void refresh()}
            tintColor={colors.textSecondary}
            colors={[colors.accentPrimary]}
            progressBackgroundColor={colors.surface1}
          />
        ),
      }}
    >
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text variant="label" tone="muted">
            Session
          </Text>
          {activeWorkout ? <Badge label="In progress" tone="primary" /> : null}
        </View>
        <Heading variant="display" numberOfLines={2}>
          {activeWorkout?.name ?? 'Train today'}
        </Heading>
        <Text variant="bodySmall" tone="secondary">
          {activeWorkout
            ? `Started ${formatWorkoutDate(activeWorkout.startedAt, timezone)}`
            : 'Your next scheduled session will appear here when you start it.'}
        </Text>
      </View>

      {enabled && draftRecovery?.recoverable ? (
        <View style={styles.offlineSection}>
          <OfflineRecoveryCard readOnly={draftRecovery.readOnly} />
        </View>
      ) : null}

      {staleRefreshFailed ? (
        <View style={styles.notice}>
          <TrainingNotice
            tone="neutral"
            title="Could not refresh"
            message="Showing the last loaded session."
            actionLabel="Try again"
            onAction={() => void refresh()}
          />
        </View>
      ) : null}

      {(workoutsQuery.isPending || projectionPending) && !activeWorkout ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={92} label="Loading session list" />
          <TrainingSkeleton height={200} label="Loading session" />
        </View>
      ) : workoutsFailed && !activeWorkout ? (
        <Surface>
          <TrainingErrorState
            message={dashboardErrorMessage(workoutsQuery.error)}
            onRetry={() => void workoutsQuery.refetch()}
          />
        </Surface>
      ) : !activeWorkout ? (
        <View style={styles.emptyWrap}>
          <Surface>
            <TrainingEmptyState
              title="No active session"
              description="Start today's workout from the dashboard or open your weekly plan."
              actionLabel="View weekly plan"
              onAction={() => router.push('/(tabs)/routines')}
            />
          </Surface>
        </View>
      ) : detailQuery.isPending || projectionPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={92} label="Loading workout progress" />
          <TrainingSkeleton height={200} label="Loading exercises" />
        </View>
      ) : detailFailed && !displayedDetail ? (
        <Surface>
          <TrainingErrorState
            message={dashboardErrorMessage(detailQuery.error)}
            onRetry={() => void detailQuery.refetch()}
          />
        </Surface>
      ) : displayedDetail ? (
        <>
          <RejectedOperationsNotice operations={rejectedOperations} />
          <WorkoutLog
            exercises={displayedDetail.exercises}
            busyWithSets={busyWithSets}
            completing={completeMutation.isPending}
            pendingSetId={setMutation.isPending ? setMutation.variables?.setId ?? null : null}
            pendingAddExerciseId={addSetMutation.isPending ? addSetMutation.variables?.id ?? null : null}
            onToggleSet={(setId, completed, context) =>
              setMutation.mutate({
                setId,
                completed,
                ...(context?.exerciseName ? { exerciseName: context.exerciseName } : {}),
                ...(typeof context?.setNumber === 'number' ? { setNumber: context.setNumber } : {}),
              })
            }
            onAddSet={(exercise) => addSetMutation.mutate(exercise)}
            onFinish={confirmComplete}
          />
        </>
      ) : null}

      <View style={styles.bottomSpacer} />
    </Screen>
  );
}

function WorkoutLog({
  exercises,
  busyWithSets,
  completing,
  pendingSetId,
  pendingAddExerciseId,
  onToggleSet,
  onAddSet,
  onFinish,
}: {
  exercises: WorkoutExercise[];
  busyWithSets: boolean;
  completing: boolean;
  pendingSetId: string | null;
  pendingAddExerciseId: string | null;
  onToggleSet: (
    setId: string,
    completed: boolean,
    context?: { exerciseName?: string; setNumber?: number },
  ) => void;
  onAddSet: (exercise: WorkoutExercise) => void;
  onFinish: () => void;
}) {
  const progress = workoutProgress(exercises);
  const ratio = progress.total === 0 ? 0 : progress.completed / progress.total;
  const { colors } = useTheme();

  return (
    <View style={styles.stack}>
      <Surface style={styles.progressCard}>
        <View style={styles.progressHead}>
          <Text variant="label" tone="muted">
            Set progress
          </Text>
          <Text variant="label" tone="primary">
            {progress.completed} / {progress.total}
          </Text>
        </View>
        <Progress
          value={ratio}
          accessibilityLabel={`${progress.completed} of ${progress.total} sets complete`}
        />
      </Surface>

      <RestTimerCard />

      {exercises.length === 0 ? (
        <Surface>
          <TrainingEmptyState
            title="No exercises in this session"
            description="This session was started without a routine. Finish it and start again from your weekly plan."
            actionLabel="Finish workout"
            onAction={onFinish}
          />
        </Surface>
      ) : (
        exercises.map((exercise) => {
          const adding = pendingAddExerciseId === exercise.id;
          return (
            <Surface key={exercise.id} style={styles.exerciseCard}>
              <View style={styles.exerciseHead}>
                <View
                  style={[
                    styles.position,
                    { backgroundColor: colors.accentPrimary, borderColor: colors.borderStrong },
                  ]}
                >
                  <Text variant="label" style={{ color: colors.onAccentPrimary }}>
                    {String(exercise.position + 1).padStart(2, '0')}
                  </Text>
                </View>
                <View style={styles.exerciseTitle}>
                  <Heading variant="item">{exercise.exerciseNameSnapshot}</Heading>
                  <Text variant="caption" tone="muted">
                    {exercise.sets.length} set{exercise.sets.length === 1 ? '' : 's'}
                  </Text>
                </View>
              </View>

              {exercise.sets.length === 0 ? (
                <Text variant="bodySmall" tone="muted">
                  No sets planned for this exercise.
                </Text>
              ) : (
                exercise.sets.map((set) => {
                  const pending = pendingSetId === set.id;
                  return (
                    <Pressable
                      key={set.id}
                      accessibilityRole="checkbox"
                      accessibilityLabel={`Set ${set.setNumber}: ${workoutSetSummary(set)}. ${
                        set.completed ? 'Completed' : 'Not completed'
                      }`}
                      accessibilityState={{ checked: set.completed, disabled: pending }}
                      disabled={pending}
                      onPress={() =>
                        onToggleSet(set.id, !set.completed, {
                          exerciseName: exercise.exerciseNameSnapshot,
                          setNumber: set.setNumber,
                        })
                      }
                      style={({ pressed }) => [
                        styles.setRow,
                        { borderTopColor: colors.divider },
                        set.completed && { backgroundColor: colors.surface2 },
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.setBox,
                          {
                            backgroundColor: set.completed ? colors.accentPrimary : colors.surface1,
                            borderColor: colors.borderStrong,
                          },
                        ]}
                      >
                        {pending ? (
                          <ActivityIndicator size="small" color={colors.textPrimary} />
                        ) : set.completed ? (
                          <Check size={18} color={colors.onAccentPrimary} strokeWidth={2.5} />
                        ) : (
                          <Text variant="label" tone="muted">
                            {set.setNumber}
                          </Text>
                        )}
                      </View>
                      <View style={styles.setText}>
                        <Text variant="body" tone={set.completed ? 'muted' : 'primary'}>
                          {workoutSetSummary(set)}
                        </Text>
                        <Text variant="caption" tone="muted">
                          Set {set.setNumber}
                          {set.completed ? ' · done' : ''}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              )}

              <Button
                title={adding ? 'Adding set' : 'Add set'}
                variant="secondary"
                onPress={() => onAddSet(exercise)}
                loading={adding}
                disabled={busyWithSets}
                style={styles.addSet}
                fullWidth
              />
            </Surface>
          );
        })
      )}

      {exercises.length > 0 ? (
        <Button
          title="Finish workout"
          onPress={onFinish}
          loading={completing}
          disabled={busyWithSets || completing}
          fullWidth
        />
      ) : null}
    </View>
  );
}

function RejectedOperationsNotice({ operations }: { operations: WorkoutDraftOperation[] }) {
  const { colors } = useTheme();
  if (operations.length === 0) return null;
  const descriptions = describeRejectedOperations(operations);
  const multiple = operations.length > 1;
  return (
    <Surface
      style={[
        styles.rejectionCard,
        { borderLeftWidth: borderWidths.card, borderLeftColor: colors.accentSecondary },
      ]}
    >
      <Text accessibilityRole="alert" variant="label" tone="primary">
        {multiple ? 'Server rejected saved changes' : 'Server rejected a saved change'}
      </Text>
      <Text variant="bodySmall" tone="secondary">
        {descriptions.join(', ')} {multiple ? 'were' : 'was'} rejected by the server.{' '}
        {multiple ? 'They are' : 'It is'} still stored on this device and{' '}
        {multiple ? 'have' : 'has'} not been applied successfully. This workout is paused until the
        issue is resolved.
      </Text>
    </Surface>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  header: {
    marginTop: spacing[4],
    marginBottom: spacing[5],
    gap: spacing[2],
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  notice: {
    marginBottom: spacing[4],
  },
  offlineSection: {
    marginBottom: spacing[4],
  },
  stack: {
    gap: spacing[4],
  },
  emptyWrap: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingBottom: spacing[10],
  },
  progressCard: {
    gap: spacing[3],
  },
  progressHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  exerciseCard: {
    gap: spacing[3],
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  position: {
    width: 40,
    height: 40,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exerciseTitle: {
    flex: 1,
    gap: spacing[1],
  },
  setRow: {
    minHeight: componentSizes.controlHeight.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderTopWidth: borderWidths.hairline,
    paddingHorizontal: spacing[2],
    borderRadius: radii.none,
  },
  pressed: {
    opacity: 0.7,
  },
  setBox: {
    width: 36,
    height: 36,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setText: {
    flex: 1,
    gap: spacing[1],
  },
  addSet: {
    marginTop: spacing[1],
  },
  rejectionCard: {
    gap: spacing[2],
    marginBottom: spacing[4],
  },
  bottomSpacer: {
    height: 120,
  },
});
