import type React from 'react';
import { StyleSheet, View } from 'react-native';
import { Play } from 'lucide-react-native';
import { Button, Divider, Heading, Metric, Surface, Text } from '../primitives';
import { borderWidths, radii, spacing, useTheme } from '../../theme';
import {
  formatDuration,
  formatWorkoutDate,
  type ActivityDay,
  type DashboardWorkout,
  type WeeklyProgress,
} from '../../lib/dashboard';
import {
  totalPlannedSets,
  weekdayLabel,
  type TodaySchedule,
  type WeeklyPlanDay,
  type WeeklyPlanResponse,
} from '../../lib/weekly-plan';
import { SectionHeading, TrainingEmptyState, TrainingErrorState, TrainingSkeleton } from '../training/TrainingUI';

type SectionProps = {
  isPending: boolean;
  isError: boolean;
  errorMessage: string | null;
  onRetry: () => void;
};

function NextWorkoutLine({ next }: { next: WeeklyPlanDay | null }) {
  const { colors } = useTheme();
  if (!next?.routine) return null;
  return (
    <View style={[styles.nextRow, { borderTopColor: colors.divider }]}>
      <Text variant="label" tone="muted">
        Next
      </Text>
      <Text variant="bodySmall" tone="secondary" style={styles.nextValue}>
        {weekdayLabel(next.weekday, true)} · {next.routine.name}
      </Text>
    </View>
  );
}

function Hero({
  eyebrow,
  title,
  description,
  tone = 'primary',
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  tone?: 'primary' | 'highlight' | 'quiet';
  children?: React.ReactNode;
}) {
  const { colors } = useTheme();
  const background =
    tone === 'primary'
      ? colors.accentPrimary
      : tone === 'highlight'
        ? colors.accentHighlight
        : colors.surface2;
  const foreground = tone === 'quiet' ? colors.textPrimary : colors.onAccentPrimary;

  return (
    <Surface padded={false} shadow="lg">
      <View
        style={[
          styles.heroBanner,
          {
            backgroundColor: background,
            borderBottomColor: colors.borderStrong,
          },
        ]}
      >
        <Text variant="label" style={{ color: foreground }}>
          {eyebrow}
        </Text>
        <Heading variant="headline" style={[styles.heroTitle, { color: foreground }]}>
          {title}
        </Heading>
        <Text variant="body" style={{ color: foreground }}>
          {description}
        </Text>
      </View>
      {children ? <View style={styles.heroBody}>{children}</View> : null}
    </Surface>
  );
}

export function TodayScheduleCard({
  planResponse,
  schedule,
  activeWorkout,
  starting,
  onStart,
  onResume,
  onBuildPlan,
  ...state
}: SectionProps & {
  planResponse: WeeklyPlanResponse | undefined;
  schedule: TodaySchedule | null;
  activeWorkout: DashboardWorkout | null;
  starting: boolean;
  onStart: (routineId: string) => void;
  onResume: () => void;
  onBuildPlan: () => void;
}) {
  const active = activeWorkout ?? schedule?.activeWorkout ?? null;
  if (active) {
    return (
      <Hero
        eyebrow="Session in progress"
        title={active.name ?? 'Workout in progress'}
        description="Pick up where you left off and keep logging sets."
      >
        <Button
          title="Resume workout"
          onPress={onResume}
          fullWidth
          icon={<Play size={18} color="currentColor" strokeWidth={2} />}
        />
        <Button title="View weekly plan" variant="secondary" onPress={onBuildPlan} fullWidth />
      </Hero>
    );
  }

  if (state.isPending) return <TrainingSkeleton height={220} label="Loading today's session" />;
  if (state.isError && !planResponse) {
    return (
      <Surface>
        <TrainingErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
      </Surface>
    );
  }

  if (!planResponse?.plan || !schedule) {
    return (
      <Hero
        eyebrow="Weekly plan"
        title="Plan your training week"
        description="Choose your workout days, set the rest, and build each session before the week starts."
      >
        <Button title="Build weekly plan" onPress={onBuildPlan} fullWidth />
      </Hero>
    );
  }

  const routine = schedule.today.routine;
  if (!routine) {
    return (
      <Hero
        eyebrow="Rest day"
        tone="highlight"
        title="Recovery is part of the plan"
        description="No workout is scheduled today. Come back for the next session."
      >
        <NextWorkoutLine next={schedule.nextWorkout} />
        <Button title="View weekly plan" variant="secondary" onPress={onBuildPlan} fullWidth />
      </Hero>
    );
  }

  const detail = `${routine.exercises.length} exercise${routine.exercises.length === 1 ? '' : 's'} · ${totalPlannedSets(routine)} planned sets`;

  if (schedule.completedToday) {
    return (
      <Hero
        eyebrow="Completed today"
        tone="quiet"
        title={routine.name}
        description={`${detail}. Today's session is done.`}
      >
        <NextWorkoutLine next={schedule.nextWorkout} />
        <Button title="View weekly plan" variant="secondary" onPress={onBuildPlan} fullWidth />
      </Hero>
    );
  }

  return (
    <Hero
      eyebrow={`Today · ${weekdayLabel(schedule.today.weekday, true)}`}
      title={routine.name}
      description={detail}
    >
      <Button
        title="Start workout"
        onPress={() => onStart(routine.id)}
        loading={starting}
        disabled={starting}
        fullWidth
      />
      <Button title="View weekly plan" variant="secondary" onPress={onBuildPlan} fullWidth />
    </Hero>
  );
}

export function WeeklyActivityCard({
  progress,
  days,
  ...state
}: SectionProps & {
  progress: WeeklyProgress | undefined;
  days: ActivityDay[];
}) {
  const { colors } = useTheme();
  if (state.isPending) return <TrainingSkeleton height={180} label="Loading weekly activity" />;
  if (state.isError && !progress) {
    return (
      <Surface>
        <TrainingErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
      </Surface>
    );
  }
  if (!progress) return null;

  return (
    <Surface style={styles.card}>
      <View style={styles.weekHeader}>
        <Heading variant="subtitle">This week</Heading>
        <Text variant="label" tone="muted">
          {progress.current.activeDays} / 7 days
        </Text>
      </View>
      <View style={styles.weekRow}>
        {days.map((day) => (
          <View key={day.key} style={styles.dayColumn}>
            <Text variant="caption" tone={day.isToday ? 'primary' : 'muted'}>
              {day.label}
            </Text>
            <View
              accessibilityLabel={`${day.label}: ${day.completed ? 'trained' : 'no workout'}${day.isToday ? ', today' : ''}`}
              style={[
                styles.dayCell,
                {
                  backgroundColor: day.completed ? colors.accentPrimary : colors.surface2,
                  borderColor: day.isToday ? colors.borderStrong : colors.borderSubtle,
                },
              ]}
            />
          </View>
        ))}
      </View>
      <Divider />
      <Text variant="bodySmall" tone="secondary">
        {progress.current.completedWorkouts} completed workout
        {progress.current.completedWorkouts === 1 ? '' : 's'}
      </Text>
    </Surface>
  );
}

export function ProgressOverview({
  progress,
  onPlan,
  ...state
}: SectionProps & {
  progress: WeeklyProgress | undefined;
  onPlan: () => void;
}) {
  if (state.isPending) return <TrainingSkeleton height={120} label="Loading progress" />;
  if (state.isError && !progress) {
    return (
      <Surface>
        <TrainingErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
      </Surface>
    );
  }
  if (!progress) return null;

  if (progress.current.completedWorkouts === 0 && progress.previous.completedWorkouts === 0) {
    return (
      <Surface>
        <TrainingEmptyState
          title="No completed workouts yet"
          description="Finish a scheduled session and your totals will appear here."
          actionLabel="Plan your week"
          onAction={onPlan}
        />
      </Surface>
    );
  }

  const change = progress.comparison.workoutsChange;
  const comparison =
    change > 0
      ? `${change} more than last week`
      : change < 0
        ? `${Math.abs(change)} fewer than last week`
        : 'Same as last week';

  return (
    <Surface style={styles.card}>
      <View style={styles.statsRow}>
        <Metric label="Completed" value={String(progress.current.completedWorkouts)} />
        <Metric label="Training days" value={String(progress.current.activeDays)} />
        <Metric label="Sets" value={String(progress.current.totalSets)} />
      </View>
      <Divider />
      <Text variant="bodySmall" tone="muted">
        {comparison}
      </Text>
    </Surface>
  );
}

export function RecentWorkouts({
  workouts,
  timezone,
  onViewAll,
  onPlan,
  ...state
}: SectionProps & {
  workouts: DashboardWorkout[];
  timezone: string;
  onViewAll: () => void;
  onPlan: () => void;
}) {
  return (
    <View style={styles.recent}>
      <SectionHeading title="Recent workouts" actionLabel="See all" onAction={onViewAll} />
      {state.isPending ? (
        <TrainingSkeleton height={120} label="Loading recent workouts" />
      ) : state.isError && workouts.length === 0 ? (
        <Surface>
          <TrainingErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
        </Surface>
      ) : workouts.length === 0 ? (
        <Surface>
          <TrainingEmptyState
            title="Your history starts here"
            description="Completed sessions will show up with their date and duration."
            actionLabel="Plan your week"
            onAction={onPlan}
          />
        </Surface>
      ) : (
        <Surface padded={false} style={styles.listCard}>
          {workouts.map((workout, index) => (
            <View key={workout.id}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.row}>
                <Text variant="label" tone="muted" style={styles.rowIndex}>
                  {String(index + 1).padStart(2, '0')}
                </Text>
                <View style={styles.rowText}>
                  <Text variant="item">{workout.name ?? 'Workout'}</Text>
                  <Text variant="caption" tone="muted">
                    {formatWorkoutDate(workout.completedAt ?? workout.startedAt, timezone)} ·{' '}
                    {formatDuration(workout.startedAt, workout.completedAt) ?? '—'}
                  </Text>
                </View>
              </View>
            </View>
          ))}
        </Surface>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heroBanner: {
    padding: spacing[5],
    gap: spacing[2],
    borderBottomWidth: borderWidths.card,
  },
  heroTitle: {
    marginTop: spacing[1],
  },
  heroBody: {
    padding: spacing[4],
    gap: spacing[3],
  },
  nextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingTop: spacing[3],
    borderTopWidth: borderWidths.hairline,
  },
  nextValue: {
    flex: 1,
  },
  card: {
    gap: spacing[4],
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  weekRow: {
    flexDirection: 'row',
    gap: spacing[1],
  },
  dayColumn: {
    flex: 1,
    alignItems: 'center',
    gap: spacing[1],
  },
  dayCell: {
    width: '100%',
    aspectRatio: 1,
    borderWidth: borderWidths.chip,
    borderRadius: radii.data,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing[4],
  },
  recent: {
    gap: spacing[3],
  },
  listCard: {
    paddingVertical: spacing[1],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    minHeight: 60,
  },
  rowIndex: {
    width: 24,
  },
  rowText: {
    flex: 1,
    gap: spacing[1],
  },
});
