import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight, Minus } from 'lucide-react-native';
import { Badge, Divider, Heading, Screen, Surface, Text } from '../../src/components/primitives';
import {
  TrainingErrorState,
  TrainingSkeleton,
} from '../../src/components/training/TrainingUI';
import { LogbookHeader, StatTile, setSummary } from '../../src/components/logbook/LogbookUI';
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
import { borderWidths, spacing, useTheme } from '../../src/theme';

export default function LogbookWorkoutScreen() {
  const router = useRouter();
  const { colors } = useTheme();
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
    <Screen contentContainerStyle={styles.scrollContent}>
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
          <TrainingSkeleton height={140} label="Loading session summary" />
          <TrainingSkeleton height={200} label="Loading session exercises" />
        </View>
      ) : detailQuery.isError && !detail ? (
        <Surface>
          <TrainingErrorState
            message={logbookErrorMessage(detailQuery.error)}
            onRetry={() => void detailQuery.refetch()}
          />
        </Surface>
      ) : detail ? (
        <View style={styles.stack}>
          <Surface style={styles.card}>
            <Text variant="label" tone="muted">
              Session summary
            </Text>
            <View style={styles.statGrid}>
              <StatTile
                label="Duration"
                value={formatDuration(detail.workout.durationMinutes) ?? 'Not recorded'}
              />
              <StatTile label="Completed sets" value={String(detail.workout.completedSetCount)} />
              <StatTile label="Reps" value={String(detail.workout.totalReps)} />
              <StatTile
                label="Volume"
                value={formatVolume(detail.workout.totalVolumeKg, detail.weightUnit)}
              />
            </View>
            <Divider />
            <Text variant="bodySmall" tone="muted">
              Only completed sets count toward reps and volume. Sets you left unchecked are kept in
              the record but not counted.
            </Text>
          </Surface>

          {detail.exercises.length === 0 ? (
            <Surface>
              <Text variant="bodySmall" tone="muted">
                This session has no saved exercises. Future sessions started from a routine will
                show each exercise and its sets here.
              </Text>
            </Surface>
          ) : (
            detail.exercises.map((exercise, index) => {
              const completed = exercise.sets.filter((set) => set.completed).length;
              return (
                <Surface key={exercise.id} style={styles.exerciseCard}>
                  <Pressable
                    accessibilityRole={exercise.exerciseId ? 'button' : undefined}
                    accessibilityLabel={
                      exercise.exerciseId
                        ? `${exercise.name}. View exercise history.`
                        : undefined
                    }
                    disabled={!exercise.exerciseId}
                    onPress={() =>
                      exercise.exerciseId && router.push(`/logbook/exercise/${exercise.exerciseId}`)
                    }
                    style={({ pressed }) => [styles.exerciseHead, pressed && styles.pressed]}
                  >
                    <View
                      style={[
                        styles.position,
                        { backgroundColor: colors.accentPrimary, borderColor: colors.borderStrong },
                      ]}
                    >
                      <Text variant="label" style={{ color: colors.onAccentPrimary }}>
                        {String(index + 1).padStart(2, '0')}
                      </Text>
                    </View>
                    <Heading variant="item" style={styles.exerciseName}>
                      {exercise.name}
                    </Heading>
                    <Text variant="caption" tone="muted">
                      {completed}/{exercise.sets.length} sets
                    </Text>
                    {exercise.exerciseId ? (
                      <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.8} />
                    ) : null}
                  </Pressable>

                  {exercise.sets.length === 0 ? (
                    <Text variant="bodySmall" tone="muted">
                      No sets were saved for this exercise.
                    </Text>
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
                        style={[styles.setRow, { borderTopColor: colors.divider }]}
                      >
                        <Text variant="label" tone="muted" style={styles.setNumber}>
                          {set.setNumber}
                        </Text>
                        <Text
                          variant="body"
                          tone={set.completed ? 'primary' : 'muted'}
                          style={styles.setDetail}
                        >
                          {set.weightKg !== null && set.weightKg > 0
                            ? `${formatWeight(set.weightKg, detail.weightUnit)} × ${set.reps ?? '—'}`
                            : set.reps !== null
                              ? `${set.reps} ${set.reps === 1 ? 'rep' : 'reps'}`
                              : 'No reps recorded'}
                        </Text>
                        {set.completed ? (
                          <Badge label="Done" tone="primary" />
                        ) : (
                          <View style={[styles.skipped, { borderColor: colors.borderStrong }]}>
                            <Minus size={12} color={colors.textMuted} strokeWidth={2} />
                            <Text variant="caption" tone="muted">
                              Not completed
                            </Text>
                          </View>
                        )}
                      </View>
                    ))
                  )}
                </Surface>
              );
            })
          )}
        </View>
      ) : null}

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
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: spacing[5],
    columnGap: spacing[4],
  },
  exerciseCard: {
    gap: spacing[3],
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: 44,
  },
  position: {
    width: 36,
    height: 36,
    borderWidth: borderWidths.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exerciseName: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  setRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderTopWidth: borderWidths.hairline,
  },
  setNumber: {
    width: 20,
  },
  setDetail: {
    flex: 1,
    fontVariant: ['tabular-nums'],
  },
  skipped: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    borderWidth: borderWidths.hairline,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
  },
  bottomSpacer: {
    height: 120,
  },
});
