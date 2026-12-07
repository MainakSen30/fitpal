import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronRight, Minus } from 'lucide-react-native';
import {
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSectionHeader,
  DashboardSkeleton,
} from '../../../src/components/dashboard/DashboardUI';
import {
  LogbookChip,
  LogbookHeader,
  MiniBarChart,
  setSummary,
} from '../../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../../src/lib/weekly-plan';
import {
  CHART_METRIC_LABELS,
  buildExerciseChart,
  classifyTrend,
  compareSessions,
  fetchExercisePerformance,
  formatShortDate,
  formatVolume,
  logbookErrorMessage,
  logbookKeys,
  summarizeSession,
  type ChartMetric,
  type ComparisonTone,
} from '../../../src/lib/logbook';
import { useSessionSnapshot } from '../../../src/lib/session';
import { brand, spacing } from '../../../src/theme/tokens';

const METRICS: ChartMetric[] = ['topWeight', 'volume', 'reps'];

const COMPARISON_LABELS: Record<ComparisonTone, string> = {
  improved: 'Better',
  steady: 'Matched',
  mixed: 'Trade-off',
  insufficient: 'Not comparable',
};

export default function ExerciseHistoryScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = sessionState.status === 'authenticated' && userId !== 'anonymous';
  const [timezone] = useState(deviceTimezone);
  const [metric, setMetric] = useState<ChartMetric>('topWeight');

  const performanceQuery = useQuery({
    queryKey: logbookKeys.performance(userId, id ?? 'none'),
    queryFn: () => fetchExercisePerformance(id as string, timezone),
    enabled: enabled && Boolean(id),
    staleTime: 30_000,
  });

  const data = performanceQuery.data;
  const sessions = data?.sessions ?? [];
  const unit = data?.weightUnit ?? 'kg';

  const chart = useMemo(
    () =>
      data
        ? buildExerciseChart(data.sessions, metric, data.weightUnit, data.timezone)
        : null,
    [data, metric],
  );
  const comparison = useMemo(
    () =>
      sessions.length >= 2 ? compareSessions(sessions[0], sessions[1], unit) : null,
    [sessions, unit],
  );
  const trend = useMemo(() => classifyTrend(sessions, unit), [sessions, unit]);
  const summary = useMemo(() => {
    if (sessions.length === 0) return null;
    const latest = sessions[0];
    return {
      latestDate: data ? formatShortDate(latest.completedAt, data.timezone) : '',
    };
  }, [sessions, data]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <LogbookHeader
          eyebrow="Exercise history"
          title={data?.exercise.name ?? 'Exercise'}
          description={
            summary
              ? `${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} · latest ${summary.latestDate}`
              : 'Completed sessions only.'
          }
          onBack={() => router.back()}
        />

        {performanceQuery.isPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={110} />
            <DashboardSkeleton height={160} />
            <DashboardSkeleton height={180} />
          </View>
        ) : performanceQuery.isError && !data ? (
          <DashboardCard>
            <DashboardErrorState
              message={logbookErrorMessage(performanceQuery.error)}
              onRetry={() => void performanceQuery.refetch()}
            />
          </DashboardCard>
        ) : sessions.length === 0 ? (
          <DashboardCard>
            <DashboardEmptyState
              title="No completed sessions yet"
              description="This exercise has no completed sets in your logbook. Finish a session with it to start the history."
              actionLabel="Go to workout"
              onAction={() => router.push('/(tabs)/workout')}
            />
          </DashboardCard>
        ) : (
          <View style={styles.stack}>
            <DashboardCard>
              <View style={styles.trendHead}>
                <Text style={styles.cardEyebrow}>Trend</Text>
                <Text style={[styles.trendLabel, trend.kind === 'improving' && styles.trendUp]}>
                  {trend.label}
                </Text>
              </View>
              <Text style={styles.cardDetail}>{trend.detail}</Text>
            </DashboardCard>

            <DashboardCard>
              <View style={styles.trendHead}>
                <Text style={styles.cardEyebrow}>Latest vs previous</Text>
                {comparison ? (
                  <Text style={styles.comparisonBadge}>
                    {COMPARISON_LABELS[comparison.tone]}
                  </Text>
                ) : null}
              </View>
              {comparison ? (
                <>
                  <Text style={styles.comparisonHeadline}>{comparison.headline}</Text>
                  <Text style={styles.cardDetail}>{comparison.detail}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.comparisonHeadline}>One session logged</Text>
                  <Text style={styles.cardDetail}>
                    Complete this exercise again to compare like-for-like.
                  </Text>
                </>
              )}
            </DashboardCard>

            <DashboardCard>
              <DashboardSectionHeader title="Progress" />
              <View style={styles.metricRow}>
                {METRICS.map((option) => (
                  <LogbookChip
                    key={option}
                    label={CHART_METRIC_LABELS[option]}
                    active={metric === option}
                    onPress={() => setMetric(option)}
                    accessibilityLabel={`Chart ${CHART_METRIC_LABELS[option]}`}
                  />
                ))}
              </View>
              {chart ? <MiniBarChart series={chart} /> : null}
            </DashboardCard>

            <View>
              <DashboardSectionHeader title="Sessions" />
              <View style={styles.stack}>
                {sessions.map((session) => {
                  const sessionSummary = summarizeSession(session);
                  return (
                    <DashboardCard key={`${session.workoutId}:${session.completedAt}`}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`View the ${
                          session.workoutName ?? 'workout'
                        } session from ${formatShortDate(
                          session.completedAt,
                          data?.timezone ?? timezone,
                        )}`}
                        onPress={() => router.push(`/logbook/${session.workoutId}`)}
                        style={({ pressed }) => [styles.sessionHead, pressed && styles.pressed]}
                      >
                        <View style={styles.sessionHeadText}>
                          <Text style={styles.sessionDate}>
                            {formatShortDate(session.completedAt, data?.timezone ?? timezone)}
                          </Text>
                          <Text style={styles.sessionName}>{session.workoutName ?? 'Workout'}</Text>
                        </View>
                        <View style={styles.sessionMetrics}>
                          <Text style={styles.sessionMetric}>
                            {sessionSummary.topWeightKg !== null
                              ? setSummary(
                                  sessionSummary.topReps,
                                  sessionSummary.topWeightKg,
                                  unit,
                                )
                              : `${sessionSummary.totalReps} reps`}
                          </Text>
                          <Text style={styles.sessionVolume}>
                            {sessionSummary.volumeKg > 0
                              ? formatVolume(sessionSummary.volumeKg, unit)
                              : 'No external load'}
                          </Text>
                        </View>
                        <ChevronRight size={16} color={brand.cream400} strokeWidth={1.8} />
                      </Pressable>

                      {session.sets.map((set) => (
                        <View
                          key={set.setNumber}
                          accessible
                          accessibilityLabel={`Set ${set.setNumber}. ${setSummary(
                            set.reps,
                            set.weightKg,
                            unit,
                          )}. ${set.completed ? 'Completed' : 'Not completed'}.`}
                          style={styles.setRow}
                        >
                          <Text style={styles.setNumber}>{set.setNumber}</Text>
                          <Text style={[styles.setDetail, !set.completed && styles.setDetailSkipped]}>
                            {setSummary(set.reps, set.weightKg, unit)}
                          </Text>
                          {set.completed ? (
                            <Check size={15} color={brand.clay} strokeWidth={2} />
                          ) : (
                            <Minus size={15} color={brand.cream400} strokeWidth={1.8} />
                          )}
                        </View>
                      ))}
                    </DashboardCard>
                  );
                })}
              </View>
              {sessions.length === 50 ? (
                <Text style={styles.limitNote}>Showing the 50 most recent sessions.</Text>
              ) : null}
            </View>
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
  trendHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  cardEyebrow: {
    color: brand.cream400,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  trendLabel: {
    color: brand.cream100,
    fontSize: 14,
    fontWeight: '500',
  },
  trendUp: {
    color: brand.clay,
  },
  cardDetail: {
    color: brand.cream300,
    fontSize: 13,
    lineHeight: 20,
  },
  comparisonHeadline: {
    color: brand.cream100,
    fontSize: 16,
    fontWeight: '500',
    marginBottom: spacing.xs,
  },
  comparisonBadge: {
    color: brand.clay,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  metricRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  sessionHead: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  sessionHeadText: {
    flex: 1,
    gap: 2,
  },
  sessionDate: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '500',
  },
  sessionName: {
    color: brand.cream400,
    fontSize: 12,
  },
  sessionMetrics: {
    alignItems: 'flex-end',
    gap: 2,
  },
  sessionMetric: {
    color: brand.clay,
    fontSize: 13,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  sessionVolume: {
    color: brand.cream400,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  setRow: {
    minHeight: 40,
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
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  setDetailSkipped: {
    color: brand.cream400,
  },
  limitNote: {
    color: brand.cream400,
    fontSize: 11,
    marginTop: spacing.md,
  },
  pressed: {
    opacity: 0.78,
  },
  bottomSpacer: {
    height: 120,
  },
});
