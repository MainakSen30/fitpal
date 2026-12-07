import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import {
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSkeleton,
} from '../../src/components/dashboard/DashboardUI';
import { LogbookHeader, RecordRow } from '../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../src/lib/weekly-plan';
import {
  fetchPersonalRecords,
  groupRecordsByExercise,
  logbookErrorMessage,
  logbookKeys,
} from '../../src/lib/logbook';
import { useSessionSnapshot } from '../../src/lib/session';
import { brand, spacing } from '../../src/theme/tokens';

export default function PersonalRecordsScreen() {
  const router = useRouter();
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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <LogbookHeader
          eyebrow="Records"
          title="Your best, on record."
          description="Every record comes from a completed set in your saved workout history."
          onBack={() => router.back()}
        />

        {recordsQuery.isPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={160} />
            <DashboardSkeleton height={160} />
          </View>
        ) : recordsQuery.isError && records.length === 0 ? (
          <DashboardCard>
            <DashboardErrorState
              message={logbookErrorMessage(recordsQuery.error)}
              onRetry={() => void recordsQuery.refetch()}
            />
          </DashboardCard>
        ) : groups.length === 0 ? (
          <DashboardCard>
            <DashboardEmptyState
              title="No records yet"
              description="Complete weighted sets or unweighted rep sets and your bests will appear here."
              actionLabel="Go to workout"
              onAction={() => router.push('/(tabs)/workout')}
            />
          </DashboardCard>
        ) : (
          <View style={styles.stack}>
            {groups.map((group) => {
              const header = (
                <View style={styles.groupHead}>
                  <Text style={styles.groupName}>{group.exerciseName}</Text>
                  {group.exerciseId ? (
                    <ChevronRight size={16} color={brand.cream400} strokeWidth={1.8} />
                  ) : null}
                </View>
              );

              return (
                <DashboardCard key={group.exerciseId ?? group.exerciseName} style={styles.listCard}>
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
                </DashboardCard>
              );
            })}

            <Text style={styles.footnote}>
              Estimated 1RM uses Epley (weight × (1 + reps ÷ 30)) on completed sets of 1–12 reps.
              It is an estimate, not a tested max. Rep records only count sets at 90% or more of
              your heaviest recorded weight. Unweighted exercises are compared by reps.
            </Text>
          </View>
        )}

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
  listCard: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  groupHead: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  groupName: {
    flex: 1,
    color: brand.cream100,
    fontSize: 16,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.78,
  },
  footnote: {
    color: brand.cream400,
    fontSize: 11,
    lineHeight: 17,
    marginTop: spacing.sm,
  },
  bottomSpacer: {
    height: 80,
  },
});
