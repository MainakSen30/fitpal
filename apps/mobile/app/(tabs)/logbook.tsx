import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight, Dumbbell, Search, Trophy } from 'lucide-react-native';
import { Button, Divider, Screen, Surface, Text } from '../../src/components/primitives';
import {
  SectionHeading,
  TrainingEmptyState,
  TrainingErrorState,
  TrainingNotice,
  TrainingSkeleton,
} from '../../src/components/training/TrainingUI';
import {
  ExerciseFilterModal,
  LogbookChip,
  LogbookHeader,
  MiniBarChart,
  RecordRow,
  StatTile,
} from '../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../src/lib/weekly-plan';
import { useConnectivity } from '../../src/lib/connectivity';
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
import { borderWidths, componentSizes, radii, spacing, useTheme } from '../../src/theme';

const DATE_FILTERS: DateFilter[] = ['all', '30d', '90d', 'year'];

export default function LogbookScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const connectivity = useConnectivity();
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
    <Screen
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={historyQuery.isRefetching && !historyQuery.isFetchingNextPage}
            onRefresh={() => void refresh()}
            tintColor={colors.textSecondary}
            colors={[colors.accentPrimary]}
            progressBackgroundColor={colors.surface1}
          />
        ),
      }}
    >
      <LogbookHeader
        eyebrow="Logbook"
        title="Your training, in full."
        description="Actual sets, careful comparisons, and records you earned — never estimates of workouts you did not finish."
      />

      {connectivity === 'offline' ? (
        <View style={styles.notice}>
          <TrainingNotice
            tone="info"
            title="Offline"
            message="Showing saved history. New records and sessions need a connection."
          />
        </View>
      ) : null}

      {overviewQuery.isPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={132} label="Loading training summary" />
          <TrainingSkeleton height={140} label="Loading training volume" />
        </View>
      ) : overviewQuery.isError && !overview ? (
        <Surface>
          <TrainingErrorState
            message={logbookErrorMessage(overviewQuery.error)}
            onRetry={() => void overviewQuery.refetch()}
          />
        </Surface>
      ) : overview ? (
        <View style={styles.stack}>
          <Surface style={styles.card}>
            <SectionHeading title="Since you started" />
            {overview.totals.completedWorkouts === 0 ? (
              <Text variant="bodySmall" tone="muted">
                Finish a session and FitPal will build this summary from the sets you completed.
              </Text>
            ) : (
              <View style={styles.statGrid}>
                <StatTile label="Sessions" value={String(overview.totals.completedWorkouts)} />
                <StatTile label="Training days" value={String(overview.totals.activeDays)} />
                <StatTile label="Sets completed" value={String(overview.totals.completedSets)} />
                <StatTile
                  label="Volume lifted"
                  value={formatVolume(overview.totals.totalVolumeKg, overview.weightUnit)}
                />
              </View>
            )}
          </Surface>

          {overview.totals.totalVolumeKg > 0 && volumeSeries ? (
            <Surface style={styles.card}>
              <SectionHeading title="Training volume" />
              <Text variant="bodySmall" tone="muted">
                Last 8 weeks, completed sets only.
              </Text>
              <MiniBarChart series={volumeSeries} />
            </Surface>
          ) : null}
        </View>
      ) : null}

      <View style={styles.section}>
        <SectionHeading
          title="Personal records"
          actionLabel={records.length > 0 ? 'All records' : undefined}
          onAction={records.length > 0 ? () => router.push('/logbook/records') : undefined}
        />
        {recordsQuery.isPending ? (
          <TrainingSkeleton height={120} label="Loading personal records" />
        ) : recordsQuery.isError && records.length === 0 ? (
          <Surface>
            <TrainingErrorState
              message={logbookErrorMessage(recordsQuery.error)}
              onRetry={() => void recordsQuery.refetch()}
            />
          </Surface>
        ) : recentRecords.length === 0 ? (
          <Surface>
            <View style={styles.inlineEmpty}>
              <Trophy size={18} color={colors.accentPrimary} strokeWidth={1.8} />
              <Text variant="bodySmall" tone="muted" style={styles.mutedText}>
                Records appear when you complete weighted sets or unweighted rep sets.
              </Text>
            </View>
          </Surface>
        ) : (
          <Surface style={styles.listCard}>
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
          </Surface>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeading
          title="Exercise progress"
          actionLabel={exercises.length > 0 ? 'Browse all' : undefined}
          onAction={exercises.length > 0 ? () => router.push('/logbook/exercises') : undefined}
        />
        {exercisesQuery.isPending ? (
          <TrainingSkeleton height={64} label="Loading exercises" />
        ) : exercisesQuery.isError && exercises.length === 0 ? (
          <Surface>
            <TrainingErrorState
              message={logbookErrorMessage(exercisesQuery.error)}
              onRetry={() => void exercisesQuery.refetch()}
            />
          </Surface>
        ) : exercises.length === 0 ? (
          <Surface>
            <View style={styles.inlineEmpty}>
              <Dumbbell size={18} color={colors.textMuted} strokeWidth={1.8} />
              <Text variant="bodySmall" tone="muted" style={styles.mutedText}>
                Exercises you complete will get their own history, trend, and chart.
              </Text>
            </View>
          </Surface>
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
        <SectionHeading title="History" />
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
              {
                borderColor: colors.borderStrong,
                backgroundColor: exerciseId ? colors.accentPrimary : colors.surface1,
              },
              pressed && styles.pressed,
            ]}
          >
            <Search
              size={14}
              color={exerciseId ? colors.onAccentPrimary : colors.textSecondary}
              strokeWidth={2}
            />
            <Text
              variant="label"
              numberOfLines={1}
              style={{ color: exerciseId ? colors.onAccentPrimary : colors.textSecondary }}
            >
              {selectedExercise ?? 'Exercise'}
            </Text>
          </Pressable>
          {hasActiveFilters ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear all history filters"
              onPress={clearFilters}
              hitSlop={4}
              style={styles.clearButton}
            >
              <Text variant="label" tone="link">
                Clear
              </Text>
            </Pressable>
          ) : null}
        </View>

        {historyStale ? (
          <View style={styles.notice}>
            <TrainingNotice
              tone="danger"
              title="Could not refresh"
              message="Showing the history already loaded."
              actionLabel="Try again"
              onAction={() => void historyQuery.refetch()}
            />
          </View>
        ) : null}

        {historyQuery.isPending ? (
          <View style={styles.stack}>
            <TrainingSkeleton height={84} label="Loading history" />
            <TrainingSkeleton height={84} label="Loading history" />
            <TrainingSkeleton height={84} label="Loading history" />
          </View>
        ) : historyFailed ? (
          <Surface>
            <TrainingErrorState
              message={logbookErrorMessage(historyQuery.error)}
              onRetry={() => void historyQuery.refetch()}
            />
          </Surface>
        ) : workouts.length === 0 ? (
          <Surface>
            <TrainingEmptyState
              title={hasActiveFilters ? 'No sessions match' : 'Your logbook starts here'}
              description={
                hasActiveFilters
                  ? 'Try a wider date range or choose another exercise.'
                  : 'Finish a session and every completed set will be saved here.'
              }
              actionLabel={hasActiveFilters ? 'Clear filters' : 'Go to workout'}
              onAction={hasActiveFilters ? clearFilters : () => router.push('/(tabs)/workout')}
            />
          </Surface>
        ) : (
          <View style={styles.historyGroups}>
            {groups.map((group) => (
              <View key={group.key} style={styles.historyGroup}>
                <Text variant="label" tone="muted">
                  {group.label}
                </Text>
                <Surface padded={false}>
                  {group.workouts.map((workout, index) => (
                    <View key={workout.id}>
                      {index > 0 ? <Divider /> : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${workout.name ?? 'Workout'}, ${workout.completedSetCount} completed sets, ${formatVolume(
                          workout.totalVolumeKg,
                          unit,
                        )}. View session.`}
                        onPress={() => router.push(`/logbook/${workout.id}`)}
                        style={({ pressed }) => [styles.historyRow, pressed && styles.pressed]}
                      >
                        <Text variant="label" tone="muted" style={styles.historyIndex}>
                          {String(index + 1).padStart(2, '0')}
                        </Text>
                        <View style={styles.historyText}>
                          <Text variant="item">{workout.name ?? 'Workout'}</Text>
                          <Text variant="caption" tone="muted">
                            {workout.exerciseCount}{' '}
                            {workout.exerciseCount === 1 ? 'exercise' : 'exercises'} ·{' '}
                            {workout.completedSetCount}{' '}
                            {workout.completedSetCount === 1 ? 'completed set' : 'completed sets'}
                          </Text>
                        </View>
                        <Text variant="caption" tone="secondary" style={styles.historyVolume}>
                          {workout.totalVolumeKg > 0
                            ? formatVolume(workout.totalVolumeKg, unit)
                            : 'No external load'}
                        </Text>
                        <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.8} />
                      </Pressable>
                    </View>
                  ))}
                </Surface>
              </View>
            ))}

            {historyQuery.hasNextPage ? (
              <Button
                title={historyQuery.isFetchingNextPage ? 'Loading' : 'Load older sessions'}
                variant="secondary"
                loading={historyQuery.isFetchingNextPage}
                onPress={() => void historyQuery.fetchNextPage()}
                fullWidth
              />
            ) : null}
          </View>
        )}

        {historyQuery.isFetching && !historyQuery.isPending && !historyQuery.isFetchingNextPage ? (
          <View style={styles.refreshing}>
            <ActivityIndicator color={colors.textSecondary} />
          </View>
        ) : null}
      </View>

      <View style={styles.bottomSpacer} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  stack: {
    gap: spacing[4],
  },
  card: {
    gap: spacing[4],
  },
  section: {
    marginTop: spacing[8],
    gap: spacing[3],
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: spacing[5],
    columnGap: spacing[4],
  },
  mutedText: {
    flex: 1,
  },
  inlineEmpty: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[3],
  },
  listCard: {
    paddingVertical: spacing[2],
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing[2],
  },
  exerciseFilter: {
    minHeight: componentSizes.touchTarget,
    maxWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    paddingHorizontal: spacing[3],
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
  },
  clearButton: {
    minHeight: componentSizes.touchTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing[2],
  },
  notice: {
    marginBottom: spacing[4],
  },
  historyGroups: {
    gap: spacing[5],
  },
  historyGroup: {
    gap: spacing[2],
  },
  historyRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
  },
  historyIndex: {
    width: 24,
  },
  historyText: {
    flex: 1,
    gap: spacing[1],
  },
  historyVolume: {
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.7,
  },
  refreshing: {
    paddingVertical: spacing[4],
    alignItems: 'center',
  },
  bottomSpacer: {
    height: 120,
  },
});
