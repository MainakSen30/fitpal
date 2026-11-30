import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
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
import { brand, spacing } from '../../src/theme/tokens';
import { DashboardHeader, DashboardSectionHeader } from '../../src/components/dashboard/DashboardUI';
import {
  ProgressOverview,
  RecentWorkouts,
  TodayScheduleCard,
  WeeklyActivityCard,
} from '../../src/components/dashboard/DashboardSections';

type SectionQuery = { isError: boolean; data: unknown; error: unknown };

const hasFailed = (query: SectionQuery) => query.isError && query.data === undefined;
const failureMessage = (query: SectionQuery) => (query.isError ? dashboardErrorMessage(query.error) : null);

export default function HomeScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={workoutsQuery.isFetching || weeklyQuery.isFetching || planQuery.isFetching}
            onRefresh={() => void refresh()}
            tintColor={brand.cream300}
          />
        }
      >
        <DashboardHeader
          greeting={greeting}
          name={firstName(sessionState.user?.name)}
          onProfile={() => router.push('/(tabs)/profile')}
        />

        {staleRefreshFailed ? (
          <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.refreshNotice}>
            <Text style={styles.refreshNoticeText}>Refresh failed. Try again</Text>
          </Pressable>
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
          <DashboardSectionHeader title="Progress" />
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
      </ScrollView>
    </SafeAreaView>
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
  refreshNotice: {
    marginBottom: spacing.md,
  },
  refreshNoticeText: {
    color: brand.clay,
    fontSize: 13,
  },
  section: {
    marginBottom: spacing.xl,
  },
  bottomSpacer: {
    height: 120,
  },
});
