import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Circle, CircleCheck } from 'lucide-react-native';
import {
  DashboardActionButton,
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSkeleton,
} from '../../src/components/dashboard/DashboardUI';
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
import { brand, radii, spacing } from '../../src/theme/tokens';

export default function WorkoutScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const restTimer = useRestTimer();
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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={workoutsQuery.isFetching || detailQuery.isFetching || draftQuery.isFetching}
            onRefresh={() => void refresh()}
            tintColor={brand.cream300}
          />
        }
      >
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Session</Text>
          <Text style={styles.title}>{activeWorkout?.name ?? 'Train today'}</Text>
          <Text style={styles.description}>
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
          <Text style={styles.notice}>Could not refresh. Showing the last loaded session.</Text>
        ) : null}

        {(workoutsQuery.isPending || projectionPending) && !activeWorkout ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={92} />
            <DashboardSkeleton height={180} />
          </View>
        ) : workoutsFailed && !activeWorkout ? (
          <DashboardCard>
            <DashboardErrorState
              message={dashboardErrorMessage(workoutsQuery.error)}
              onRetry={() => void workoutsQuery.refetch()}
            />
          </DashboardCard>
        ) : !activeWorkout ? (
          <DashboardCard>
            <DashboardEmptyState
              title="No active session"
              description="Start today's workout from the dashboard or open your weekly plan."
              actionLabel="View weekly plan"
              onAction={() => router.push('/(tabs)/routines')}
            />
          </DashboardCard>
        ) : detailQuery.isPending || projectionPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={92} />
            <DashboardSkeleton height={180} />
          </View>
        ) : detailFailed && !displayedDetail ? (
          <DashboardCard>
            <DashboardErrorState
              message={dashboardErrorMessage(detailQuery.error)}
              onRetry={() => void detailQuery.refetch()}
            />
          </DashboardCard>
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
      </ScrollView>
    </SafeAreaView>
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

  return (
    <View style={styles.stack}>
      <RestTimerCard />

      <DashboardCard>
        <Text style={styles.progressText}>
          {progress.completed} of {progress.total} sets complete
        </Text>
      </DashboardCard>

      {exercises.length === 0 ? (
        <DashboardCard>
          <DashboardEmptyState
            title="No exercises in this session"
            description="This session was started without a routine. Finish it and start again from your weekly plan."
            actionLabel="Finish workout"
            onAction={onFinish}
          />
        </DashboardCard>
      ) : (
        exercises.map((exercise) => {
          const adding = pendingAddExerciseId === exercise.id;
          return (
            <DashboardCard key={exercise.id} style={styles.exerciseCard}>
              <View style={styles.exerciseHead}>
                <Text style={styles.exercisePosition}>{String(exercise.position + 1).padStart(2, '0')}</Text>
                <Text style={styles.exerciseName}>{exercise.exerciseNameSnapshot}</Text>
                <Text style={styles.exerciseMeta}>
                  {exercise.sets.length} set{exercise.sets.length === 1 ? '' : 's'}
                </Text>
              </View>

              {exercise.sets.length === 0 ? (
                <Text style={styles.noSets}>No sets planned for this exercise.</Text>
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
                      style={({ pressed }) => [styles.setRow, pressed && styles.pressed]}
                    >
                      <Text style={styles.setIndex}>{set.setNumber}</Text>
                      <Text style={[styles.setDetail, set.completed && styles.setDetailDone]}>
                        {workoutSetSummary(set)}
                      </Text>
                      {pending ? (
                        <ActivityIndicator size="small" color={brand.clay} />
                      ) : set.completed ? (
                        <CircleCheck size={22} color={brand.clay} strokeWidth={1.8} />
                      ) : (
                        <Circle size={22} color={brand.cream400} strokeWidth={1.6} />
                      )}
                    </Pressable>
                  );
                })
              )}

              <DashboardActionButton
                title={adding ? 'Adding set' : 'Add set'}
                variant="secondary"
                onPress={() => onAddSet(exercise)}
                loading={adding}
                disabled={busyWithSets}
                style={styles.addSet}
              />
            </DashboardCard>
          );
        })
      )}

      {exercises.length > 0 ? (
        <DashboardActionButton
          title="Finish workout"
          onPress={onFinish}
          loading={completing}
          disabled={busyWithSets || completing}
        />
      ) : null}
    </View>
  );
}

function RejectedOperationsNotice({ operations }: { operations: WorkoutDraftOperation[] }) {
  if (operations.length === 0) return null;
  const descriptions = describeRejectedOperations(operations);
  const multiple = operations.length > 1;
  return (
    <DashboardCard style={styles.rejectionCard}>
      <Text accessibilityRole="alert" style={styles.rejectionTitle}>
        {multiple ? 'Server rejected saved changes' : 'Server rejected a saved change'}
      </Text>
      <Text style={styles.rejectionBody}>
        {descriptions.join(', ')} {multiple ? 'were' : 'was'} rejected by the server.{' '}
        {multiple ? 'They are' : 'It is'} still stored on this device and{' '}
        {multiple ? 'have' : 'has'} not been applied successfully. This workout is paused until the
        issue is resolved.
      </Text>
    </DashboardCard>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: brand.wine900,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
  },
  header: {
    marginTop: spacing.lg,
    marginBottom: spacing.xl,
  },
  eyebrow: {
    color: brand.clay,
    fontSize: 12,
    fontWeight: '500',
    marginBottom: spacing.sm,
  },
  title: {
    color: brand.cream100,
    fontSize: 26,
    fontWeight: '500',
    letterSpacing: -0.4,
  },
  description: {
    color: brand.cream300,
    fontSize: 14,
    lineHeight: 21,
    marginTop: spacing.sm,
  },
  notice: {
    color: brand.cream400,
    fontSize: 12,
    marginBottom: spacing.md,
  },
  offlineSection: {
    marginBottom: spacing.md,
  },
  stack: {
    gap: spacing.md,
  },
  progressText: {
    color: brand.cream300,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  exerciseCard: {
    gap: spacing.sm,
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  exercisePosition: {
    color: brand.clay,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  exerciseName: {
    flex: 1,
    color: brand.cream100,
    fontSize: 16,
    fontWeight: '500',
  },
  exerciseMeta: {
    color: brand.cream400,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  noSets: {
    color: brand.cream400,
    fontSize: 13,
  },
  setRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  pressed: {
    opacity: 0.78,
  },
  setIndex: {
    width: 20,
    color: brand.cream400,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  setDetail: {
    flex: 1,
    color: brand.cream100,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  setDetailDone: {
    color: brand.cream300,
    textDecorationLine: 'line-through',
  },
  addSet: {
    minHeight: 44,
    marginTop: spacing.sm,
  },
  rejectionCard: {
    gap: spacing.sm,
    borderColor: brand.clay,
  },
  rejectionTitle: {
    color: brand.clay,
    fontSize: 15,
    fontWeight: '600',
  },
  rejectionBody: {
    color: brand.cream300,
    fontSize: 13,
    lineHeight: 20,
  },
  bottomSpacer: {
    height: 120,
  },
});
