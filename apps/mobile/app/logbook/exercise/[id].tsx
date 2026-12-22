import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronRight, Minus } from 'lucide-react-native';
import { Badge, Divider, Heading, Screen, Surface, Text } from '../../../src/components/primitives';
import {
  SectionHeading,
  TrainingEmptyState,
  TrainingErrorState,
  TrainingSkeleton,
} from '../../../src/components/training/TrainingUI';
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
import { borderWidths, spacing, useTheme } from '../../../src/theme';

const METRICS: ChartMetric[] = ['topWeight', 'volume', 'reps'];

const COMPARISON_LABELS: Record<ComparisonTone, string> = {
  improved: 'Better',
  steady: 'Matched',
  mixed: 'Trade-off',
  insufficient: 'Not comparable',
};

const COMPARISON_TONES: Record<ComparisonTone, 'primary' | 'tertiary' | 'highlight' | 'neutral'> = {
  improved: 'primary',
  steady: 'tertiary',
  mixed: 'highlight',
  insufficient: 'neutral',
};

export default function ExerciseHistoryScreen() {
  const router = useRouter();
  const { colors } = useTheme();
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

  const trendTone =
    trend.kind === 'improving'
      ? 'primary'
      : trend.kind === 'declining'
        ? 'secondary'
        : trend.kind === 'maintaining'
          ? 'tertiary'
          : 'neutral';

  return (
    <Screen contentContainerStyle={styles.scrollContent}>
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
          <TrainingSkeleton height={110} label="Loading trend" />
          <TrainingSkeleton height={160} label="Loading comparison" />
          <TrainingSkeleton height={180} label="Loading progress chart" />
        </View>
      ) : performanceQuery.isError && !data ? (
        <Surface>
          <TrainingErrorState
            message={logbookErrorMessage(performanceQuery.error)}
            onRetry={() => void performanceQuery.refetch()}
          />
        </Surface>
      ) : sessions.length === 0 ? (
        <Surface>
          <TrainingEmptyState
            title="No completed sessions yet"
            description="This exercise has no completed sets in your logbook. Finish a session with it to start the history."
            actionLabel="Go to workout"
            onAction={() => router.push('/(tabs)/workout')}
          />
        </Surface>
      ) : (
        <View style={styles.stack}>
          <Surface style={styles.card}>
            <View style={styles.trendHead}>
              <Text variant="label" tone="muted">
                Trend
              </Text>
              <Badge label={trend.label} tone={trendTone} />
            </View>
            <Text variant="bodySmall" tone="secondary">
              {trend.detail}
            </Text>
          </Surface>

          <Surface style={styles.card}>
            <View style={styles.trendHead}>
              <Text variant="label" tone="muted">
                Latest vs previous
              </Text>
              {comparison ? (
                <Badge
                  label={COMPARISON_LABELS[comparison.tone]}
                  tone={COMPARISON_TONES[comparison.tone]}
                />
              ) : null}
            </View>
            {comparison ? (
              <>
                <Heading variant="subtitle">{comparison.headline}</Heading>
                <Text variant="bodySmall" tone="secondary">
                  {comparison.detail}
                </Text>
              </>
            ) : (
              <>
                <Heading variant="subtitle">One session logged</Heading>
                <Text variant="bodySmall" tone="secondary">
                  Complete this exercise again to compare like-for-like.
                </Text>
              </>
            )}
          </Surface>

          <Surface style={styles.card}>
            <SectionHeading title="Progress" />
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
          </Surface>

          <View style={styles.sessions}>
            <SectionHeading title="Sessions" />
            {sessions.map((session, index) => {
              const sessionSummary = summarizeSession(session);
              return (
                <Surface key={`${session.workoutId}:${session.completedAt}`} style={styles.sessionCard}>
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
                    <Text variant="label" tone="muted">
                      {String(index + 1).padStart(2, '0')}
                    </Text>
                    <View style={styles.sessionHeadText}>
                      <Text variant="item">
                        {formatShortDate(session.completedAt, data?.timezone ?? timezone)}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {session.workoutName ?? 'Workout'}
                      </Text>
                    </View>
                    <View style={styles.sessionMetrics}>
                      <Text variant="caption" tone="primary">
                        {sessionSummary.topWeightKg !== null
                          ? setSummary(sessionSummary.topReps, sessionSummary.topWeightKg, unit)
                          : `${sessionSummary.totalReps} reps`}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {sessionSummary.volumeKg > 0
                          ? formatVolume(sessionSummary.volumeKg, unit)
                          : 'No external load'}
                      </Text>
                    </View>
                    <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.8} />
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
                      style={[styles.setRow, { borderTopColor: colors.divider }]}
                    >
                      <Text variant="label" tone="muted" style={styles.setNumber}>
                        {set.setNumber}
                      </Text>
                      <Text
                        variant="bodySmall"
                        tone={set.completed ? 'primary' : 'muted'}
                        style={styles.setDetail}
                      >
                        {setSummary(set.reps, set.weightKg, unit)}
                      </Text>
                      {set.completed ? (
                        <Check size={15} color={colors.accentPrimary} strokeWidth={2.5} />
                      ) : (
                        <Minus size={15} color={colors.textMuted} strokeWidth={1.8} />
                      )}
                    </View>
                  ))}
                </Surface>
              );
            })}
            {sessions.length === 50 ? (
              <Text variant="caption" tone="muted">
                Showing the 50 most recent sessions.
              </Text>
            ) : null}
          </View>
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
  card: {
    gap: spacing[3],
  },
  trendHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  metricRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  sessions: {
    gap: spacing[3],
    marginTop: spacing[2],
  },
  sessionCard: {
    gap: spacing[2],
  },
  sessionHead: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  sessionHeadText: {
    flex: 1,
    gap: spacing[1],
  },
  sessionMetrics: {
    alignItems: 'flex-end',
    gap: spacing[1],
  },
  setRow: {
    minHeight: 44,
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
  pressed: {
    opacity: 0.7,
  },
  bottomSpacer: {
    height: 120,
  },
});
