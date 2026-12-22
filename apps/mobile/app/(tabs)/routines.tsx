import { useCallback, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { RoutineAddButton, RoutineCard } from '../../src/components/routines/RoutinesUI';
import { Button, Divider, Heading, Screen, Surface, Text } from '../../src/components/primitives';
import {
  SectionHeading,
  TrainingEmptyState,
  TrainingErrorState,
  TrainingNotice,
  TrainingSkeleton,
} from '../../src/components/training/TrainingUI';
import { dashboardKeys, startRoutineWorkout } from '../../src/lib/dashboard';
import {
  deleteRoutine,
  fetchRoutines,
  routineErrorMessage,
  routineKeys,
  type Routine,
} from '../../src/lib/routines';
import {
  deviceTimezone,
  exerciseTargetSummary,
  fetchWeeklyPlan,
  totalPlannedSets,
  weekdayLabel,
  weeklyPlanErrorMessage,
  weeklyPlanKeys,
} from '../../src/lib/weekly-plan';
import { useConnectivity } from '../../src/lib/connectivity';
import { useSessionSnapshot } from '../../src/lib/session';
import { borderWidths, spacing, useTheme } from '../../src/theme';

export default function RoutinesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const connectivity = useConnectivity();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = sessionState.status === 'authenticated' && userId !== 'anonymous';
  const [timezone] = useState(deviceTimezone);

  const planQuery = useQuery({
    queryKey: weeklyPlanKeys.current(userId, timezone),
    queryFn: () => fetchWeeklyPlan(timezone),
    enabled,
    staleTime: 30_000,
  });
  const listQuery = useQuery({
    queryKey: routineKeys.list(userId),
    queryFn: fetchRoutines,
    enabled,
    staleTime: 30_000,
  });

  const response = planQuery.data;
  const plan = response?.plan ?? null;
  const routines = listQuery.data ?? [];
  const planRoutineIds = new Set(
    plan?.days.flatMap((day) => (day.routine ? [day.routine.id] : [])) ?? [],
  );
  const unassigned = routines.filter((routine) => !planRoutineIds.has(routine.id));

  const deleteMutation = useMutation({
    mutationFn: deleteRoutine,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: routineKeys.list(userId) });
      void queryClient.invalidateQueries({ queryKey: weeklyPlanKeys.all(userId) });
      void queryClient.invalidateQueries({ queryKey: dashboardKeys.routines(userId) });
    },
    onError: (error) => Alert.alert('Unable to delete routine', routineErrorMessage(error)),
  });

  const startMutation = useMutation({
    mutationFn: startRoutineWorkout,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: dashboardKeys.workouts(userId) });
      void queryClient.invalidateQueries({ queryKey: weeklyPlanKeys.all(userId) });
      router.push('/(tabs)/workout');
    },
    onError: (error) => Alert.alert('Unable to start workout', routineErrorMessage(error)),
  });

  const refresh = useCallback(async () => {
    await Promise.all([planQuery.refetch(), listQuery.refetch()]);
  }, [planQuery.refetch, listQuery.refetch]);

  const confirmDelete = (routine: Routine) => {
    Alert.alert('Delete routine?', `Remove ${routine.name} and its exercise list.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteMutation.mutate(routine.id),
      },
    ]);
  };

  const openBuilder = () => router.push('/weekly-plan-builder');
  const planFailed = planQuery.isError && planQuery.data === undefined;
  const listFailed = listQuery.isError && listQuery.data === undefined;
  const staleRefreshFailed =
    (planQuery.isError && planQuery.data !== undefined) ||
    (listQuery.isError && listQuery.data !== undefined);

  return (
    <Screen
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{
        keyboardShouldPersistTaps: 'handled',
        refreshControl: (
          <RefreshControl
            refreshing={planQuery.isFetching || listQuery.isFetching}
            onRefresh={() => void refresh()}
            tintColor={colors.textSecondary}
            colors={[colors.accentPrimary]}
            progressBackgroundColor={colors.surface1}
          />
        ),
      }}
    >
      <View style={styles.header}>
        <Text variant="label" tone="muted">
          Training
        </Text>
        <Heading variant="display">Weekly plan</Heading>
        <Text variant="body" tone="secondary">
          Your week, one session at a time. Plan the days you can repeat, then train what is on today.
        </Text>
        {plan ? (
          <Text variant="caption" tone="muted">
            {plan.trainingDays} workout day{plan.trainingDays === 1 ? '' : 's'} ·{' '}
            {7 - plan.trainingDays} rest day{7 - plan.trainingDays === 1 ? '' : 's'}
          </Text>
        ) : null}
      </View>

      {connectivity === 'offline' ? (
        <View style={styles.notice}>
          <TrainingNotice
            tone="info"
            title="Offline"
            message="Showing saved routines. Creating, editing or starting a workout needs a connection."
          />
        </View>
      ) : null}

      {staleRefreshFailed ? (
        <View style={styles.notice}>
          <TrainingNotice
            tone="danger"
            title="Refresh failed"
            message="Showing saved data."
            actionLabel="Try again"
            onAction={() => void refresh()}
          />
        </View>
      ) : null}

      {planQuery.isPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={92} label="Loading weekly plan" />
          <TrainingSkeleton height={280} label="Loading training days" />
        </View>
      ) : planFailed ? (
        <Surface>
          <TrainingErrorState
            message={weeklyPlanErrorMessage(planQuery.error)}
            onRetry={() => void planQuery.refetch()}
          />
        </Surface>
      ) : !plan ? (
        <Surface>
          <TrainingEmptyState
            title="Build your week"
            description="Choose how many days you can train, set the rest, and give each workout its exercises."
            actionLabel="Create weekly plan"
            onAction={openBuilder}
          />
        </Surface>
      ) : (
        <View style={styles.stack}>
          <Surface padded={false} style={styles.planCard}>
            {plan.days.map((day, index) => {
              const today = response?.todayWeekday === day.weekday;
              return (
                <View key={day.weekday}>
                  {index > 0 ? <Divider /> : null}
                  <View
                    accessible
                    accessibilityLabel={`${weekdayLabel(day.weekday, true)}: ${
                      day.routine
                        ? `${day.routine.name}, ${day.routine.exercises.length} exercises, ${totalPlannedSets(day.routine)} planned sets`
                        : 'Rest day'
                    }${today ? ', today' : ''}`}
                    style={[
                      styles.ledgerRow,
                      {
                        borderLeftColor: today ? colors.accentPrimary : 'transparent',
                        backgroundColor: today ? colors.surface2 : colors.surface1,
                      },
                    ]}
                  >
                    <View style={styles.ledgerDay}>
                      <Text variant="label" tone={today ? 'primary' : 'muted'}>
                        {weekdayLabel(day.weekday)}
                      </Text>
                      {today ? (
                        <Text variant="caption" tone="primary">
                          Today
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.ledgerMain}>
                      {day.routine ? (
                        <>
                          <Heading variant="item">{day.routine.name}</Heading>
                          <Text variant="caption" tone="muted">
                            {day.routine.exercises.length} exercise
                            {day.routine.exercises.length === 1 ? '' : 's'} ·{' '}
                            {totalPlannedSets(day.routine)} planned sets
                          </Text>
                          <Text variant="bodySmall" tone="muted" numberOfLines={2}>
                            {day.routine.exercises
                              .map((exercise) => {
                                const targets = exerciseTargetSummary(exercise);
                                return targets ? `${exercise.name} ${targets}` : exercise.name;
                              })
                              .join(' · ')}
                          </Text>
                        </>
                      ) : (
                        <Text variant="body" tone="muted">
                          Rest day
                        </Text>
                      )}
                    </View>
                  </View>
                </View>
              );
            })}
          </Surface>
          <Button title="Edit weekly plan" onPress={openBuilder} fullWidth />
        </View>
      )}

      <View style={styles.routineSection}>
        <SectionHeading title={plan ? 'Outside your plan' : 'Saved routines'} />
        {plan ? (
          <Text variant="bodySmall" tone="muted">
            These routines stay saved but are not scheduled.
          </Text>
        ) : null}

        {listQuery.isPending ? (
          <TrainingSkeleton height={120} label="Loading routines" />
        ) : listFailed ? (
          <Surface>
            <TrainingErrorState
              message={routineErrorMessage(listQuery.error)}
              onRetry={() => void listQuery.refetch()}
            />
          </Surface>
        ) : unassigned.length === 0 ? (
          plan ? (
            <Text variant="bodySmall" tone="muted">
              Every saved routine is scheduled this week.
            </Text>
          ) : (
            <Surface>
              <TrainingEmptyState
                title="No saved routines"
                description="Build the weekly plan to create your first workout routines."
                actionLabel="Create weekly plan"
                onAction={openBuilder}
              />
            </Surface>
          )
        ) : (
          <View style={styles.list}>
            {unassigned.map((routine, index) => (
              <RoutineCard
                key={routine.id}
                index={index}
                name={routine.name}
                onOpen={() => router.push({ pathname: '/routine/[id]', params: { id: routine.id } })}
                onEdit={() => router.push({ pathname: '/routine-builder', params: { id: routine.id } })}
                onDelete={() => confirmDelete(routine)}
                onStart={() => startMutation.mutate(routine.id)}
                starting={startMutation.isPending && startMutation.variables === routine.id}
              />
            ))}
          </View>
        )}
      </View>

      <View style={styles.bottomSpacer} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  header: {
    marginTop: spacing[4],
    marginBottom: spacing[6],
    gap: spacing[2],
  },
  notice: {
    marginBottom: spacing[4],
  },
  stack: {
    gap: spacing[4],
  },
  planCard: {
    paddingVertical: spacing[1],
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[3],
    paddingVertical: spacing[4],
    paddingHorizontal: spacing[4],
    borderLeftWidth: borderWidths.card,
  },
  ledgerDay: {
    width: 48,
    gap: spacing[1],
  },
  ledgerMain: {
    flex: 1,
    gap: spacing[1],
  },
  routineSection: {
    marginTop: spacing[8],
    gap: spacing[3],
  },
  list: {
    gap: spacing[4],
  },
  bottomSpacer: {
    height: 160,
  },
});
