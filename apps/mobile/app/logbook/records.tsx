import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Heading, Screen, Surface, Text } from '../../src/components/primitives';
import {
  TrainingEmptyState,
  TrainingErrorState,
  TrainingSkeleton,
} from '../../src/components/training/TrainingUI';
import { LogbookHeader, RecordRow } from '../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../src/lib/weekly-plan';
import {
  fetchPersonalRecords,
  groupRecordsByExercise,
  logbookErrorMessage,
  logbookKeys,
} from '../../src/lib/logbook';
import { useSessionSnapshot } from '../../src/lib/session';
import { spacing, useTheme } from '../../src/theme';

export default function PersonalRecordsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = sessionState.status === 'authenticated' && userId !== 'anonymous';
  const [timezone] = useState(deviceTimezone);

  const recordsQuery = useQuery({
    queryKey: logbookKeys.records(userId, timezone),
    queryFn: () => fetchPersonalRecords(timezone),
    enabled,
    staleTime: 30_000,
  });

  const records = recordsQuery.data?.records ?? [];
  const groups = useMemo(() => groupRecordsByExercise(records), [records]);
  const unit = recordsQuery.data?.weightUnit ?? 'kg';
  const responseTimezone = recordsQuery.data?.timezone ?? timezone;

  return (
    <Screen contentContainerStyle={styles.scrollContent}>
      <LogbookHeader
        eyebrow="Records"
        title="Your best, on record."
        description="Every record comes from a completed set in your saved workout history."
        onBack={() => router.back()}
      />

      {recordsQuery.isPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={160} label="Loading records" />
          <TrainingSkeleton height={160} label="Loading records" />
        </View>
      ) : recordsQuery.isError && records.length === 0 ? (
        <Surface>
          <TrainingErrorState
            message={logbookErrorMessage(recordsQuery.error)}
            onRetry={() => void recordsQuery.refetch()}
          />
        </Surface>
      ) : groups.length === 0 ? (
        <Surface>
          <TrainingEmptyState
            title="No records yet"
            description="Complete weighted sets or unweighted rep sets and your bests will appear here."
            actionLabel="Go to workout"
            onAction={() => router.push('/(tabs)/workout')}
          />
        </Surface>
      ) : (
        <View style={styles.stack}>
          {groups.map((group, index) => {
            const header = (
              <View style={styles.groupHead}>
                <Text variant="label" tone="muted" style={styles.groupIndex}>
                  {String(index + 1).padStart(2, '0')}
                </Text>
                <Heading variant="item" style={styles.groupName}>
                  {group.exerciseName}
                </Heading>
                {group.exerciseId ? (
                  <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.8} />
                ) : null}
              </View>
            );

            return (
              <Surface key={group.exerciseId ?? group.exerciseName} style={styles.groupCard}>
                {group.exerciseId ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`View history for ${group.exerciseName}`}
                    onPress={() => router.push(`/logbook/exercise/${group.exerciseId}`)}
                    style={({ pressed }) => [pressed && styles.pressed]}
                  >
                    {header}
                  </Pressable>
                ) : (
                  header
                )}
                {group.records.map((record) => (
                  <RecordRow
                    key={record.recordType}
                    record={record}
                    unit={unit}
                    timezone={responseTimezone}
                  />
                ))}
              </Surface>
            );
          })}

          <Text variant="caption" tone="muted" style={styles.footnote}>
            Estimated 1RM uses Epley (weight × (1 + reps ÷ 30)) on completed sets of 1–12 reps. It
            is an estimate, not a tested max. Rep records only count sets at 90% or more of your
            heaviest recorded weight. Unweighted exercises are compared by reps.
          </Text>
        </View>
      )}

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
  groupCard: {
    gap: spacing[2],
  },
  groupHead: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  groupIndex: {
    width: 24,
  },
  groupName: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  footnote: {
    marginTop: spacing[2],
  },
  bottomSpacer: {
    height: 80,
  },
});
