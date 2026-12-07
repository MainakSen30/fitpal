import React from 'react';
import { Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronRight, Minus } from 'lucide-react-native';
import {
  DashboardCard,
  DashboardErrorState,
  DashboardSkeleton,
} from '../../src/components/dashboard/DashboardUI';
import {
  LogbookHeader,
  StatTile,
  setSummary,
} from '../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../src/lib/weekly-plan';
import {
  fetchLogbookWorkoutDetail,
  formatDuration,
  formatVolume,
  formatWorkoutDate,
  formatWeight,
  logbookErrorMessage,
  logbookKeys,
} from '../../src/lib/logbook';
import { useSessionSnapshot } from '../../src/lib/session';
import { brand, spacing } from '../../src/theme/tokens';

export default function LogbookWorkoutScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = sessionState.status === 'authenticated' && userId !== 'anonymous';
  const [timezone] = React.useState(deviceTimezone);

  const detailQuery = useQuery({
    queryKey: logbookKeys.detail(userId, id ?? 'none'),
    queryFn: () => fetchLogbookWorkoutDetail(id as string, timezone),
    enabled: enabled && Boolean(id),
    staleTime: 30_000,
  });

  const detail = detailQuery.data;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <LogbookHeader
          eyebrow="Session"
          title={detail?.workout.name ?? 'Workout'}
          description={
            detail
              ? `${formatWorkoutDate(detail.workout.completedAt, detail.timezone)} · ${
                  detail.exercises.length
                } ${detail.exercises.length === 1 ? 'exercise' : 'exercises'}`
              : 'The sets you actually completed.'
          }
          onBack={() => router.back()}
        />

        {detailQuery.isPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={140} />
            <DashboardSkeleton height={200} />
          </View>
        ) : detailQuery.isError && !detail ? (
          <DashboardCard>
            <DashboardErrorState
              message={logbookErrorMessage(detailQuery.error)}
              onRetry={() => void detailQuery.refetch()}
            />
          </DashboardCard>
        ) : detail ? (
          <View style={styles.stack}>
            <DashboardCard>
              <View style={styles.statGrid}>
                <StatTile
                  label="Duration"
                  value={formatDuration(detail.workout.durationMinutes) ?? 'Not recorded'}
                />
                <StatTile
                  label="Completed sets"
                  value={String(detail.workout.completedSetCount)}
                />
                <StatTile label="Reps" value={String(detail.workout.totalReps)} />
                <StatTile
                  label="Volume"
                  value={formatVolume(detail.workout.totalVolumeKg, detail.weightUnit)}
                />
              </View>
              <Text style={styles.note}>
                Only completed sets count toward reps and volume. Sets you left unchecked are kept
                in the record but not counted.
              </Text>
            </DashboardCard>

            {detail.exercises.length === 0 ? (
              <DashboardCard>
                <Text style={styles.emptyText}>
                  This session has no saved exercises. Future sessions started from a routine will
                  show each exercise and its sets here.
                </Text>
              </DashboardCard>
            ) : (
              detail.exercises.map((exercise) => {
                const completed = exercise.sets.filter((set) => set.completed).length;
                return (
                  <DashboardCard key={exercise.id}>
                    <Pressable
                      accessibilityRole={exercise.exerciseId ? 'button' : undefined}
                      accessibilityLabel={
                        exercise.exerciseId
                          ? `${exercise.name}. View exercise history.`
                          : undefined
                      }
                      disabled={!exercise.exerciseId}
                      onPress={() =>
                        exercise.exerciseId &&
                        router.push(`/logbook/exercise/${exercise.exerciseId}`)
                      }
                      style={({ pressed }) => [
                        styles.exerciseHead,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.exerciseName}>{exercise.name}</Text>
                      <Text style={styles.exerciseCount}>
                        {completed}/{exercise.sets.length} sets
                      </Text>
                      {exercise.exerciseId ? (
                        <ChevronRight size={16} color={brand.cream400} strokeWidth={1.8} />
                      ) : null}
                    </Pressable>

                    {exercise.sets.length === 0 ? (
                      <Text style={styles.emptyText}>No sets were saved for this exercise.</Text>
                    ) : (
                      exercise.sets.map((set) => (
                        <View
                          key={set.setNumber}
                          accessible
                          accessibilityLabel={`Set ${set.setNumber}. ${setSummary(
                            set.reps,
                            set.weightKg,
                            detail.weightUnit,
                          )}. ${set.completed ? 'Completed' : 'Not completed'}.`}
                          style={styles.setRow}
                        >
                          <Text style={styles.setNumber}>{set.setNumber}</Text>
                          <Text
                            style={[styles.setDetail, !set.completed && styles.setDetailSkipped]}
                          >
                            {set.weightKg !== null && set.weightKg > 0
                              ? `${formatWeight(set.weightKg, detail.weightUnit)} × ${
                                  set.reps ?? '—'
                                }`
                              : set.reps !== null
                                ? `${set.reps} ${set.reps === 1 ? 'rep' : 'reps'}`
                                : 'No reps recorded'}
                          </Text>
                          {set.completed ? (
                            <View style={styles.donePill}>
                              <Check size={12} color={brand.wine950} strokeWidth={2.4} />
                              <Text style={styles.doneText}>Done</Text>
                            </View>
                          ) : (
                            <View style={styles.skippedPill}>
                              <Minus size={12} color={brand.cream400} strokeWidth={2} />
                              <Text style={styles.skippedText}>Not completed</Text>
                            </View>
                          )}
                        </View>
                      ))
                    )}
                  </DashboardCard>
                );
              })
            )}
          </View>
        ) : null}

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
  stack: {
    gap: spacing.md,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: spacing.lg,
    columnGap: spacing.md,
  },
  note: {
    color: brand.cream400,
    fontSize: 12,
    lineHeight: 18,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  emptyText: {
    color: brand.cream400,
    fontSize: 13,
    lineHeight: 20,
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  exerciseName: {
    flex: 1,
    color: brand.cream100,
    fontSize: 16,
    fontWeight: '500',
  },
  exerciseCount: {
    color: brand.cream400,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.78,
  },
  setRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  setNumber: {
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
  setDetailSkipped: {
    color: brand.cream400,
  },
  donePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: brand.clay,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  doneText: {
    color: brand.wine950,
    fontSize: 10,
    fontWeight: '600',
  },
  skippedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: brand.hairline,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  skippedText: {
    color: brand.cream400,
    fontSize: 10,
  },
  bottomSpacer: {
    height: 120,
  },
});
