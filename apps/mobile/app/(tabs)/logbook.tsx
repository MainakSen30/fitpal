import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight, Dumbbell, Search, Trophy } from 'lucide-react-native';
import {
  DashboardActionButton,
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSectionHeader,
  DashboardSkeleton,
} from '../../src/components/dashboard/DashboardUI';
import {
  ExerciseFilterModal,
  LogbookChip,
  LogbookHeader,
  MiniBarChart,
  RecordRow,
  StatTile,
} from '../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../src/lib/weekly-plan';
import { useSessionSnapshot } from '../../src/lib/session';
import {
  DATE_FILTER_LABELS,
  buildVolumeChart,
  dateFilterRange,
  fetchLogbookExercises,
  fetchLogbookHistory,
  fetchLogbookOverview,
  fetchPersonalRecords,
  formatVolume,
  groupWorkoutsByDay,
  logbookErrorMessage,
  logbookKeys,
  sortRecordsByRecency,
  type DateFilter,
  type HistoryFilters,
} from '../../src/lib/logbook';
import { brand, radii, spacing } from '../../src/theme/tokens';

const DATE_FILTERS: DateFilter[] = ['all', '30d', '90d', 'year'];

export default function LogbookScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id;
  const enabled = sessionState.status === 'authenticated' && Boolean(userId);
  const [timezone] = useState(deviceTimezone);
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [exerciseId, setExerciseId] = useState<string | undefined>();
  const [filterOpen, setFilterOpen] = useState(false);

  const previousUserId = useRef<string | undefined>(userId);
  useEffect(() => {
    if (previousUserId.current && previousUserId.current !== userId) {
      queryClient.removeQueries({ queryKey: logbookKeys.all(previousUserId.current) });
    }
    previousUserId.current = userId;
  }, [userId, queryClient]);

  const filters = useMemo<HistoryFilters>(() => {
    const range = dateFilterRange(dateFilter, new Date(), timezone);
    return exerciseId ? { ...range, exerciseId } : range;
  }, [dateFilter, exerciseId, timezone]);

  const overviewQuery = useQuery({
    queryKey: logbookKeys.overview(userId ?? 'anonymous', timezone),
    queryFn: () => fetchLogbookOverview(timezone),
    enabled,
    staleTime: 30_000,
  });
  const recordsQuery = useQuery({
    queryKey: logbookKeys.records(userId ?? 'anonymous', timezone),
    queryFn: () => fetchPersonalRecords(timezone),
    enabled,
    staleTime: 30_000,
  });
  const exercisesQuery = useQuery({
    queryKey: logbookKeys.exercises(userId ?? 'anonymous', timezone),
    queryFn: () => fetchLogbookExercises(timezone),
    enabled,
    staleTime: 30_000,
  });
  const historyQuery = useInfiniteQuery({
    queryKey: logbookKeys.history(userId ?? 'anonymous', timezone, filters),
    queryFn: ({ pageParam }) =>
      fetchLogbookHistory({ timezone, limit: 20, cursor: pageParam, ...filters }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled,
    staleTime: 30_000,
  });

  const overview = overviewQuery.data;
  const records = recordsQuery.data?.records ?? [];
  const exercises = exercisesQuery.data?.exercises ?? [];
  const historyPages = historyQuery.data?.pages;
  const workouts = useMemo(
    () => (historyPages ? historyPages.flatMap((page) => page.workouts) : []),
    [historyPages],
  );
  const unit = overview?.weightUnit ?? historyPages?.[0]?.weightUnit ?? 'kg';
  const groups = useMemo(
    () => groupWorkoutsByDay(workouts, timezone),
    [workouts, timezone],
  );
  const recentRecords = useMemo(() => sortRecordsByRecency(records, 4), [records]);
  const volumeSeries = useMemo(
    () => (overview ? buildVolumeChart(overview.weeks, overview.weightUnit) : null),
    [overview],
  );
  const historyFailed = historyQuery.isError && historyPages === undefined;
  const historyStale = historyQuery.isError && historyPages !== undefined;
  const hasActiveFilters = dateFilter !== 'all' || exerciseId !== undefined;
  const selectedExercise = exercises.find((exercise) => exercise.id === exerciseId)?.name;

  const refresh = useCallback(async () => {
    await Promise.all([
      overviewQuery.refetch(),
      recordsQuery.refetch(),
      exercisesQuery.refetch(),
      historyQuery.refetch(),
    ]);
  }, [overviewQuery.refetch, recordsQuery.refetch, exercisesQuery.refetch, historyQuery.refetch]);

  const clearFilters = () => {
    setDateFilter('all');
    setExerciseId(undefined);
  };

  const openExercise = (id: string) => router.push(`/logbook/exercise/${id}`);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={historyQuery.isRefetching && !historyQuery.isFetchingNextPage}
            onRefresh={() => void refresh()}
            tintColor={brand.cream300}
          />
        }
      >
        <LogbookHeader
          eyebrow="Logbook"
          title="Your training, in full."
          description="Actual sets, careful comparisons, and records you earned — never estimates of workouts you did not finish."
        />

        {overviewQuery.isPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={132} />
            <DashboardSkeleton height={140} />
          </View>
        ) : overviewQuery.isError && !overview ? (
          <DashboardCard>
            <DashboardErrorState
              message={logbookErrorMessage(overviewQuery.error)}
              onRetry={() => void overviewQuery.refetch()}
            />
          </DashboardCard>
        ) : overview ? (
          <View style={styles.stack}>
            <DashboardCard>
              <DashboardSectionHeader title="Since you started" />
              {overview.totals.completedWorkouts === 0 ? (
                <Text style={styles.mutedText}>
                  Finish a session and FitPal will build this summary from the sets you completed.
                </Text>
              ) : (
                <View style={styles.statGrid}>
                  <StatTile
                    label="Sessions"
                    value={String(overview.totals.completedWorkouts)}
                  />
                  <StatTile label="Training days" value={String(overview.totals.activeDays)} />
                  <StatTile label="Sets completed" value={String(overview.totals.completedSets)} />
                  <StatTile
                    label="Volume lifted"
                    value={formatVolume(overview.totals.totalVolumeKg, overview.weightUnit)}
                  />
                </View>
              )}
            </DashboardCard>

            {overview.totals.totalVolumeKg > 0 && volumeSeries ? (
              <DashboardCard>
                <DashboardSectionHeader title="Training volume" />
                <Text style={styles.cardHint}>Last 8 weeks, completed sets only.</Text>
                <MiniBarChart series={volumeSeries} />
              </DashboardCard>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <DashboardSectionHeader
            title="Personal records"
            actionLabel={records.length > 0 ? 'All records' : undefined}
            onAction={records.length > 0 ? () => router.push('/logbook/records') : undefined}
          />
          {recordsQuery.isPending ? (
            <DashboardSkeleton height={120} />
          ) : recordsQuery.isError && records.length === 0 ? (
            <DashboardCard>
              <DashboardErrorState
                message={logbookErrorMessage(recordsQuery.error)}
                onRetry={() => void recordsQuery.refetch()}
              />
            </DashboardCard>
          ) : recentRecords.length === 0 ? (
            <DashboardCard>
              <View style={styles.inlineEmpty}>
                <Trophy size={18} color={brand.clay} strokeWidth={1.8} />
                <Text style={styles.mutedText}>
                  Records appear when you complete weighted sets or unweighted rep sets.
                </Text>
              </View>
            </DashboardCard>
          ) : (
            <DashboardCard style={styles.listCard}>
              {recentRecords.map((record) => (
                <RecordRow
                  key={`${record.exerciseId ?? record.exerciseName}:${record.recordType}:${record.workoutId}`}
                  record={record}
                  unit={unit}
                  timezone={overview?.timezone ?? timezone}
                  onPress={
                    record.exerciseId ? () => openExercise(record.exerciseId as string) : undefined
                  }
                />
              ))}
            </DashboardCard>
          )}
        </View>

        <View style={styles.section}>
          <DashboardSectionHeader
            title="Exercise progress"
            actionLabel={exercises.length > 0 ? 'Browse all' : undefined}
            onAction={exercises.length > 0 ? () => router.push('/logbook/exercises') : undefined}
          />
          {exercisesQuery.isPending ? (
            <DashboardSkeleton height={64} />
          ) : exercisesQuery.isError && exercises.length === 0 ? (
            <DashboardCard>
              <DashboardErrorState
                message={logbookErrorMessage(exercisesQuery.error)}
                onRetry={() => void exercisesQuery.refetch()}
              />
            </DashboardCard>
          ) : exercises.length === 0 ? (
            <DashboardCard>
              <View style={styles.inlineEmpty}>
                <Dumbbell size={18} color={brand.clay} strokeWidth={1.8} />
                <Text style={styles.mutedText}>
                  Exercises you complete will get their own history, trend, and chart.
                </Text>
              </View>
            </DashboardCard>
          ) : (
            <View style={styles.chipWrap}>
              {exercises.slice(0, 6).map((exercise) => (
                <LogbookChip
                  key={exercise.id}
                  label={exercise.name}
                  onPress={() => openExercise(exercise.id)}
                />
              ))}
              {exercises.length > 6 ? (
                <LogbookChip label="See all" onPress={() => router.push('/logbook/exercises')} />
              ) : null}
            </View>
          )}
        </View>

        <View style={styles.section}>
          <DashboardSectionHeader title="History" />
          <View style={styles.filterRow}>
            {DATE_FILTERS.map((filter) => (
              <LogbookChip
                key={filter}
                label={DATE_FILTER_LABELS[filter]}
                active={dateFilter === filter}
                onPress={() => setDateFilter(filter)}
                accessibilityLabel={`Show ${DATE_FILTER_LABELS[filter]}`}
              />
            ))}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                selectedExercise ? `Filtered by ${selectedExercise}` : 'Filter by exercise'
              }
              onPress={() => setFilterOpen(true)}
              style={({ pressed }) => [
                styles.exerciseFilter,
                exerciseId && styles.exerciseFilterActive,
                pressed && styles.pressed,
              ]}
            >
              <Search size={13} color={exerciseId ? brand.wine950 : brand.cream300} strokeWidth={2} />
              <Text
                style={[styles.exerciseFilterText, exerciseId && styles.exerciseFilterTextActive]}
                numberOfLines={1}
              >
                {selectedExercise ?? 'Exercise'}
              </Text>
            </Pressable>
            {hasActiveFilters ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear all history filters"
                onPress={clearFilters}
                hitSlop={8}
              >
                <Text style={styles.clearFilters}>Clear</Text>
              </Pressable>
            ) : null}
          </View>

          {historyStale ? (
            <Text style={styles.staleNotice}>
              Could not refresh. Showing the history already loaded.
            </Text>
          ) : null}

          {historyQuery.isPending ? (
            <View style={styles.stack}>
              <DashboardSkeleton height={84} />
              <DashboardSkeleton height={84} />
              <DashboardSkeleton height={84} />
            </View>
          ) : historyFailed ? (
            <DashboardCard>
              <DashboardErrorState
                message={logbookErrorMessage(historyQuery.error)}
                onRetry={() => void historyQuery.refetch()}
              />
            </DashboardCard>
          ) : workouts.length === 0 ? (
            <DashboardCard>
              <DashboardEmptyState
                title={hasActiveFilters ? 'No sessions match' : 'Your logbook starts here'}
                description={
                  hasActiveFilters
                    ? 'Try a wider date range or choose another exercise.'
                    : 'Finish a session and every completed set will be saved here.'
                }
                actionLabel={hasActiveFilters ? 'Clear filters' : 'Go to workout'}
                onAction={hasActiveFilters ? clearFilters : () => router.push('/(tabs)/workout')}
              />
            </DashboardCard>
          ) : (
            <View style={styles.historyGroups}>
              {groups.map((group) => (
                <View key={group.key} style={styles.historyGroup}>
                  <Text style={styles.dayLabel}>{group.label}</Text>
                  <DashboardCard style={styles.listCard}>
                    {group.workouts.map((workout) => (
                      <Pressable
                        key={workout.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${workout.name ?? 'Workout'}, ${workout.completedSetCount} completed sets, ${formatVolume(
                          workout.totalVolumeKg,
                          unit,
                        )}. View session.`}
                        onPress={() => router.push(`/logbook/${workout.id}`)}
                        style={({ pressed }) => [styles.historyRow, pressed && styles.pressed]}
                      >
                        <View style={styles.historyText}>
                          <Text style={styles.historyName}>{workout.name ?? 'Workout'}</Text>
                          <Text style={styles.historyMeta}>
                            {workout.exerciseCount}{' '}
                            {workout.exerciseCount === 1 ? 'exercise' : 'exercises'} ·{' '}
                            {workout.completedSetCount}{' '}
                            {workout.completedSetCount === 1 ? 'completed set' : 'completed sets'}
                          </Text>
                        </View>
                        <Text style={styles.historyVolume}>
                          {workout.totalVolumeKg > 0
                            ? formatVolume(workout.totalVolumeKg, unit)
                            : 'No external load'}
                        </Text>
                        <ChevronRight size={16} color={brand.cream400} strokeWidth={1.8} />
                      </Pressable>
                    ))}
                  </DashboardCard>
                </View>
              ))}

              {historyQuery.hasNextPage ? (
                <DashboardActionButton
                  title={historyQuery.isFetchingNextPage ? 'Loading' : 'Load older sessions'}
                  variant="secondary"
                  loading={historyQuery.isFetchingNextPage}
                  onPress={() => void historyQuery.fetchNextPage()}
                />
              ) : null}
            </View>
          )}

          {historyQuery.isFetching && !historyQuery.isPending && !historyQuery.isFetchingNextPage ? (
            <View style={styles.refreshing}>
              <ActivityIndicator color={brand.clay} />
            </View>
          ) : null}
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <ExerciseFilterModal
        visible={filterOpen}
        exercises={exercises}
        selectedId={exerciseId}
        onSelect={setExerciseId}
        onClose={() => setFilterOpen(false)}
      />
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
  stack: {
    gap: spacing.md,
  },
  section: {
    marginTop: spacing.xl,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: spacing.lg,
    columnGap: spacing.md,
  },
  cardHint: {
    color: brand.cream400,
    fontSize: 12,
    lineHeight: 18,
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
  },
  mutedText: {
    color: brand.cream400,
    fontSize: 13,
    lineHeight: 20,
    flex: 1,
  },
  inlineEmpty: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  listCard: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  exerciseFilter: {
    minHeight: 36,
    maxWidth: 170,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: brand.hairline,
  },
  exerciseFilterActive: {
    backgroundColor: brand.cream100,
    borderColor: brand.cream100,
  },
  exerciseFilterText: {
    color: brand.cream300,
    fontSize: 12,
    fontWeight: '500',
  },
  exerciseFilterTextActive: {
    color: brand.wine950,
  },
  clearFilters: {
    color: brand.clay,
    fontSize: 12,
    fontWeight: '500',
  },
  staleNotice: {
    color: brand.cream400,
    fontSize: 12,
    marginBottom: spacing.md,
  },
  historyGroups: {
    gap: spacing.lg,
  },
  historyGroup: {
    gap: spacing.sm,
  },
  dayLabel: {
    color: brand.cream400,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  historyRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  historyText: {
    flex: 1,
    gap: 3,
  },
  historyName: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '500',
  },
  historyMeta: {
    color: brand.cream400,
    fontSize: 12,
  },
  historyVolume: {
    color: brand.cream300,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.78,
  },
  refreshing: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  bottomSpacer: {
    height: 120,
  },
});
