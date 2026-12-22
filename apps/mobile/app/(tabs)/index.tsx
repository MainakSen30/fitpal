import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { UserRound } from 'lucide-react-native';
import {
  buildWeekActivity,
  dashboardErrorMessage,
  dashboardKeys,
  fetchWeeklyProgress,
  fetchWorkouts,
  firstName,
  greetingForHour,
  selectActiveWorkout,
  selectRecentWorkouts,
  startRoutineWorkout,
} from '../../src/lib/dashboard';
import {
  deviceTimezone,
  fetchWeeklyPlan,
  selectTodaySchedule,
  weeklyPlanKeys,
} from '../../src/lib/weekly-plan';
import { useSessionSnapshot } from '../../src/lib/session';
import { useConnectivity } from '../../src/lib/connectivity';
import { Heading, Screen, Text } from '../../src/components/primitives';
import {
  ProgressOverview,
  RecentWorkouts,
  TodayScheduleCard,
  WeeklyActivityCard,
} from '../../src/components/dashboard/DashboardSections';
import { TrainingNotice } from '../../src/components/training/TrainingUI';
import { borderWidths, radii, spacing, useTheme } from '../../src/theme';

type SectionQuery = { isError: boolean; data: unknown; error: unknown };

const hasFailed = (query: SectionQuery) => query.isError && query.data === undefined;
const failureMessage = (query: SectionQuery) => (query.isError ? dashboardErrorMessage(query.error) : null);

export default function HomeScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const connectivity = useConnectivity();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id;
  const enabled = sessionState.status === 'authenticated' && Boolean(userId);
  const greeting = useMemo(() => greetingForHour(new Date().getHours()), []);
  const [timezone] = useState(deviceTimezone);

  const previousUserId = useRef<string | undefined>(userId);
  useEffect(() => {
    if (previousUserId.current && previousUserId.current !== userId) {
      queryClient.removeQueries({ queryKey: ['dashboard', previousUserId.current] });
      queryClient.removeQueries({ queryKey: weeklyPlanKeys.all(previousUserId.current) });
    }
    previousUserId.current = userId;
  }, [userId, queryClient]);

  const workoutsQuery = useQuery({
    queryKey: dashboardKeys.workouts(userId ?? 'anonymous'),
    queryFn: fetchWorkouts,
    enabled,
    staleTime: 30_000,
  });
  const weeklyQuery = useQuery({
    queryKey: dashboardKeys.weekly(userId ?? 'anonymous'),
    queryFn: fetchWeeklyProgress,
    enabled,
    staleTime: 30_000,
  });
  const planQuery = useQuery({
    queryKey: weeklyPlanKeys.current(userId ?? 'anonymous', timezone),
    queryFn: () => fetchWeeklyPlan(timezone),
    enabled,
    staleTime: 30_000,
  });

  const onError = useCallback((error: unknown) => {
    Alert.alert('Unable to start workout', dashboardErrorMessage(error));
  }, []);

  const startMutation = useMutation({
    mutationFn: startRoutineWorkout,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: dashboardKeys.workouts(userId ?? 'anonymous') });
      void queryClient.invalidateQueries({ queryKey: weeklyPlanKeys.all(userId ?? 'anonymous') });
      router.push('/(tabs)/workout');
    },
    onError,
  });

  const refresh = useCallback(async () => {
    await Promise.all([workoutsQuery.refetch(), weeklyQuery.refetch(), planQuery.refetch()]);
  }, [workoutsQuery.refetch, weeklyQuery.refetch, planQuery.refetch]);

  const workouts = workoutsQuery.data ?? [];
  const progress = weeklyQuery.data;
  const planResponse = planQuery.data;
  const activeWorkout = useMemo(() => selectActiveWorkout(workouts), [workouts]);
  const recentWorkouts = useMemo(() => selectRecentWorkouts(workouts), [workouts]);
  const schedule = useMemo(
    () =>
      planResponse?.plan
        ? selectTodaySchedule(
            planResponse.plan,
            planResponse.todayWeekday,
            planResponse.todayDate,
            planResponse.timezone,
            workouts,
          )
        : null,
    [planResponse, workouts],
  );
  const days = useMemo(
    () => (progress ? buildWeekActivity(progress, workouts) : []),
    [progress, workouts],
  );
  const displayTimezone = planResponse?.timezone ?? progress?.timezone ?? timezone;
  const staleRefreshFailed = [workoutsQuery, weeklyQuery, planQuery].some(
    (query) => query.isError && query.data !== undefined,
  );
  const openPlan = () => router.push('/(tabs)/routines');

  return (
    <Screen
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={workoutsQuery.isFetching || weeklyQuery.isFetching || planQuery.isFetching}
            onRefresh={() => void refresh()}
            tintColor={colors.textSecondary}
            colors={[colors.accentPrimary]}
            progressBackgroundColor={colors.surface1}
          />
        ),
      }}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text variant="label" tone="muted">
            {greeting}
          </Text>
          <Heading variant="display" numberOfLines={1} adjustsFontSizeToFit>
            {firstName(sessionState.user?.name) ?? 'Trainee'}
          </Heading>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open profile"
          hitSlop={8}
          onPress={() => router.push('/(tabs)/profile')}
          style={({ pressed }) => [
            styles.avatar,
            { borderColor: colors.borderStrong, backgroundColor: colors.surface1 },
            pressed && styles.pressed,
          ]}
        >
          <UserRound size={20} color={colors.textPrimary} strokeWidth={1.8} />
        </Pressable>
      </View>

      {connectivity === 'offline' ? (
        <View style={styles.notice}>
          <TrainingNotice
            tone="info"
            title="Offline"
            message="Showing saved data. Starting or finishing a session needs a connection."
          />
        </View>
      ) : null}

      {staleRefreshFailed ? (
        <View style={styles.notice}>
          <TrainingNotice
            tone="danger"
            title="Refresh failed"
            message="Showing the last loaded training data."
            actionLabel="Try again"
            onAction={() => void refresh()}
          />
        </View>
      ) : null}

      <View style={styles.section}>
        <TodayScheduleCard
          planResponse={planResponse}
          schedule={schedule}
          activeWorkout={activeWorkout}
          starting={startMutation.isPending}
          isPending={planQuery.isPending}
          isError={hasFailed(planQuery)}
          errorMessage={failureMessage(planQuery)}
          onRetry={() => void planQuery.refetch()}
          onStart={(routineId) => startMutation.mutate(routineId)}
          onResume={() => router.push('/(tabs)/workout')}
          onBuildPlan={openPlan}
        />
      </View>

      <View style={styles.section}>
        <WeeklyActivityCard
          progress={progress}
          days={days}
          isPending={weeklyQuery.isPending}
          isError={hasFailed(weeklyQuery)}
          errorMessage={failureMessage(weeklyQuery)}
          onRetry={() => void weeklyQuery.refetch()}
        />
      </View>

      <View style={styles.section}>
        <ProgressOverview
          progress={progress}
          isPending={weeklyQuery.isPending}
          isError={hasFailed(weeklyQuery)}
          errorMessage={failureMessage(weeklyQuery)}
          onRetry={() => void weeklyQuery.refetch()}
          onPlan={openPlan}
        />
      </View>

      <View style={styles.section}>
        <RecentWorkouts
          workouts={recentWorkouts}
          timezone={displayTimezone}
          onViewAll={() => router.push('/(tabs)/logbook')}
          onPlan={openPlan}
          isPending={workoutsQuery.isPending}
          isError={hasFailed(workoutsQuery)}
          errorMessage={failureMessage(workoutsQuery)}
          onRetry={() => void workoutsQuery.refetch()}
        />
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[4],
    marginTop: spacing[4],
    marginBottom: spacing[6],
  },
  headerText: {
    flex: 1,
    gap: spacing[1],
  },
  avatar: {
    width: 48,
    height: 48,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  notice: {
    marginBottom: spacing[4],
  },
  section: {
    marginBottom: spacing[6],
  },
  bottomSpacer: {
    height: 120,
  },
});
