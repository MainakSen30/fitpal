import { useCallback, useState, type ReactNode } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  DashboardActionButton,
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSectionHeader,
  DashboardSkeleton,
  RoutineAddButton,
  RoutineCard,
} from '../../src/components/routines/RoutinesUI';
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
import { useSessionSnapshot } from '../../src/lib/session';
import { brand, spacing } from '../../src/theme/tokens';

export default function RoutinesScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={planQuery.isFetching || listQuery.isFetching}
            onRefresh={() => void refresh()}
            tintColor={brand.cream300}
          />
        }
      >
        <View style={styles.header}>
          <Text style={styles.title}>Weekly plan</Text>
          <Text style={styles.description}>
            Your week, one session at a time. Plan the days you can repeat, then train what is on today.
          </Text>
          {plan ? (
            <Text style={styles.count}>
              {plan.trainingDays} workout day{plan.trainingDays === 1 ? '' : 's'} ·{' '}
              {7 - plan.trainingDays} rest day{7 - plan.trainingDays === 1 ? '' : 's'}
            </Text>
          ) : null}
        </View>

        {staleRefreshFailed ? (
          <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.refreshNotice}>
            <Text style={styles.refreshNoticeText}>Refresh failed. Showing saved data. Try again</Text>
          </Pressable>
        ) : null}

        {planQuery.isPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={92} />
            <DashboardSkeleton height={280} />
          </View>
        ) : planFailed ? (
          <DashboardCardWrap>
            <DashboardErrorState
              message={weeklyPlanErrorMessage(planQuery.error)}
              onRetry={() => void planQuery.refetch()}
            />
          </DashboardCardWrap>
        ) : !plan ? (
          <DashboardCardWrap>
            <DashboardEmptyState
              title="Build your week"
              description="Choose how many days you can train, set the rest, and give each workout its exercises."
              actionLabel="Create weekly plan"
              onAction={openBuilder}
            />
          </DashboardCardWrap>
        ) : (
          <View style={styles.stack}>
            <DashboardCard style={styles.planCard}>
              {plan.days.map((day) => {
                const today = response?.todayWeekday === day.weekday;
                return (
                  <View
                    key={day.weekday}
                    accessible
                    accessibilityLabel={`${weekdayLabel(day.weekday, true)}: ${
                      day.routine
                        ? `${day.routine.name}, ${day.routine.exercises.length} exercises, ${totalPlannedSets(day.routine)} planned sets`
                        : 'Rest day'
                    }${today ? ', today' : ''}`}
                    style={[styles.ledgerRow, today && styles.ledgerRowToday]}
                  >
                    <View style={styles.ledgerDay}>
                      <Text style={[styles.ledgerLabel, today && styles.ledgerLabelToday]}>
                        {weekdayLabel(day.weekday)}
                      </Text>
                      {today ? <Text style={styles.todayTag}>Today</Text> : null}
                    </View>
                    <View style={styles.ledgerMain}>
                      {day.routine ? (
                        <>
                          <Text style={styles.ledgerName}>{day.routine.name}</Text>
                          <Text style={styles.ledgerMeta}>
                            {day.routine.exercises.length} exercise
                            {day.routine.exercises.length === 1 ? '' : 's'} ·{' '}
                            {totalPlannedSets(day.routine)} planned sets
                          </Text>
                          <Text style={styles.ledgerTargets} numberOfLines={2}>
                            {day.routine.exercises
                              .map((exercise) => {
                                const targets = exerciseTargetSummary(exercise);
                                return targets ? `${exercise.name} ${targets}` : exercise.name;
                              })
                              .join(' · ')}
                          </Text>
                        </>
                      ) : (
                        <Text style={styles.restName}>Rest day</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </DashboardCard>
            <DashboardActionButton title="Edit weekly plan" onPress={openBuilder} />
          </View>
        )}

        <View style={styles.routineSection}>
          <DashboardSectionHeader title={plan ? 'Outside your plan' : 'Saved routines'} />
          {plan ? (
            <Text style={styles.sectionNote}>These routines stay saved but are not scheduled.</Text>
          ) : null}

          {listQuery.isPending ? (
            <View style={styles.stack}>
              <DashboardSkeleton height={92} />
            </View>
          ) : listFailed ? (
            <DashboardCardWrap>
              <DashboardErrorState
                message={routineErrorMessage(listQuery.error)}
                onRetry={() => void listQuery.refetch()}
              />
            </DashboardCardWrap>
          ) : unassigned.length === 0 ? (
            plan ? (
              <Text style={styles.sectionNote}>Every saved routine is scheduled this week.</Text>
            ) : (
              <DashboardCardWrap>
                <DashboardEmptyState
                  title="No saved routines"
                  description="Build the weekly plan to create your first workout routines."
                  actionLabel="Create weekly plan"
                  onAction={openBuilder}
                />
              </DashboardCardWrap>
            )
          ) : (
            <View style={styles.list}>
              {unassigned.map((routine) => (
                <RoutineCard
                  key={routine.id}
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
      </ScrollView>
      <RoutineAddButton
        onPress={openBuilder}
        accessibilityLabel={plan ? 'Edit weekly plan' : 'Create weekly plan'}
      />
    </SafeAreaView>
  );
}

function DashboardCardWrap({ children }: { children: ReactNode }) {
  return <View style={styles.stateCard}>{children}</View>;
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
  count: {
    color: brand.cream400,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    marginTop: spacing.md,
  },
  refreshNotice: {
    marginBottom: spacing.md,
  },
  refreshNoticeText: {
    color: brand.clay,
    fontSize: 13,
  },
  stack: {
    gap: spacing.md,
  },
  planCard: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: 'transparent',
  },
  ledgerRowToday: {
    borderLeftColor: brand.clay,
    backgroundColor: brand.wine950,
  },
  ledgerDay: {
    width: 44,
  },
  ledgerLabel: {
    color: brand.cream400,
    fontSize: 12,
    fontWeight: '500',
  },
  ledgerLabelToday: {
    color: brand.clay,
  },
  todayTag: {
    color: brand.clay,
    fontSize: 10,
    marginTop: 2,
  },
  ledgerMain: {
    flex: 1,
  },
  ledgerName: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '500',
  },
  ledgerMeta: {
    color: brand.cream400,
    fontSize: 12,
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  ledgerTargets: {
    color: brand.cream400,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  restName: {
    color: brand.cream400,
    fontSize: 14,
  },
  routineSection: {
    marginTop: spacing.xl,
    gap: spacing.md,
  },
  sectionNote: {
    color: brand.cream400,
    fontSize: 12,
    lineHeight: 18,
  },
  list: {
    gap: spacing.md,
  },
  stateCard: {
    backgroundColor: brand.wine800,
    borderWidth: 1,
    borderColor: brand.hairline,
    borderRadius: 20,
    padding: spacing.lg,
  },
  bottomSpacer: {
    height: 160,
  },
});
