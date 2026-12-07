import { StyleSheet, Text, View } from 'react-native';
import { brand, spacing } from '../../theme/tokens';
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
import {
  DashboardActionButton,
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSectionHeader,
  DashboardSkeleton,
} from './DashboardUI';

type SectionProps = {
  isPending: boolean;
  isError: boolean;
  errorMessage: string | null;
  onRetry: () => void;
};

function NextWorkoutLine({ next }: { next: WeeklyPlanDay | null }) {
  if (!next?.routine) return null;
  return (
    <View style={styles.nextRow}>
      <Text style={styles.nextLabel}>Next</Text>
      <Text style={styles.nextValue}>
        {weekdayLabel(next.weekday, true)} · {next.routine.name}
      </Text>
    </View>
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
      <DashboardCard style={styles.hero}>
        <Text style={styles.eyebrow}>Session in progress</Text>
        <Text style={styles.heroTitle}>{active.name ?? 'Workout in progress'}</Text>
        <Text style={styles.heroDescription}>Pick up where you left off and keep logging sets.</Text>
        <View style={styles.heroActions}>
          <DashboardActionButton title="Resume workout" onPress={onResume} />
          <DashboardActionButton title="View weekly plan" onPress={onBuildPlan} variant="secondary" />
        </View>
      </DashboardCard>
    );
  }

  if (state.isPending) return <DashboardSkeleton height={196} />;
  if (state.isError && !planResponse) {
    return (
      <DashboardCard>
        <DashboardErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
      </DashboardCard>
    );
  }

  if (!planResponse?.plan || !schedule) {
    return (
      <DashboardCard style={styles.hero}>
        <Text style={styles.eyebrow}>Weekly plan</Text>
        <Text style={styles.heroTitle}>Plan your training week</Text>
        <Text style={styles.heroDescription}>
          Choose your workout days, set the rest, and build each session before the week starts.
        </Text>
        <View style={styles.heroActions}>
          <DashboardActionButton title="Build weekly plan" onPress={onBuildPlan} />
        </View>
      </DashboardCard>
    );
  }

  const routine = schedule.today.routine;
  if (!routine) {
    return (
      <DashboardCard style={styles.hero}>
        <Text style={styles.eyebrow}>Rest day</Text>
        <Text style={styles.heroTitle}>Recovery is part of the plan</Text>
        <Text style={styles.heroDescription}>No workout is scheduled today. Come back for the next session.</Text>
        <NextWorkoutLine next={schedule.nextWorkout} />
        <View style={styles.heroActions}>
          <DashboardActionButton title="View weekly plan" onPress={onBuildPlan} variant="secondary" />
        </View>
      </DashboardCard>
    );
  }

  const detail = `${routine.exercises.length} exercise${routine.exercises.length === 1 ? '' : 's'} · ${totalPlannedSets(routine)} planned sets`;

  if (schedule.completedToday) {
    return (
      <DashboardCard style={styles.hero}>
        <Text style={styles.eyebrow}>Completed today</Text>
        <Text style={styles.heroTitle}>{routine.name}</Text>
        <Text style={styles.heroDescription}>{detail}. Today&apos;s session is done.</Text>
        <NextWorkoutLine next={schedule.nextWorkout} />
        <View style={styles.heroActions}>
          <DashboardActionButton title="View weekly plan" onPress={onBuildPlan} variant="secondary" />
        </View>
      </DashboardCard>
    );
  }

  return (
    <DashboardCard style={styles.hero}>
      <Text style={styles.eyebrow}>Today · {weekdayLabel(schedule.today.weekday, true)}</Text>
      <Text style={styles.heroTitle}>{routine.name}</Text>
      <Text style={styles.heroDescription}>{detail}</Text>
      <View style={styles.heroActions}>
        <DashboardActionButton
          title="Start workout"
          onPress={() => onStart(routine.id)}
          loading={starting}
          disabled={starting}
        />
        <DashboardActionButton title="View weekly plan" onPress={onBuildPlan} variant="secondary" />
      </View>
    </DashboardCard>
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
  if (state.isPending) return <DashboardSkeleton height={168} />;
  if (state.isError && !progress) {
    return (
      <DashboardCard>
        <DashboardErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
      </DashboardCard>
    );
  }
  if (!progress) return null;

  return (
    <DashboardCard>
      <View style={styles.weekHeader}>
        <Text style={styles.cardTitle}>This week</Text>
        <Text style={styles.weekCount}>{progress.current.activeDays} / 7 days</Text>
      </View>
      <View style={styles.weekRow}>
        {days.map((day) => (
          <View key={day.key} style={styles.dayColumn}>
            <Text style={[styles.dayLabel, day.isToday && styles.dayLabelToday]}>{day.label}</Text>
            <View style={[styles.dayDot, day.completed && styles.dayDotDone, day.isToday && styles.dayDotToday]} />
          </View>
        ))}
      </View>
      <View style={styles.weekFooter}>
        <Text style={styles.weekFooterText}>{progress.current.completedWorkouts} completed workouts</Text>
      </View>
    </DashboardCard>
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
  if (state.isPending) return <DashboardSkeleton height={104} />;
  if (state.isError && !progress) {
    return (
      <DashboardCard>
        <DashboardErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
      </DashboardCard>
    );
  }
  if (!progress) return null;

  if (progress.current.completedWorkouts === 0 && progress.previous.completedWorkouts === 0) {
    return (
      <DashboardCard>
        <DashboardEmptyState
          title="No completed workouts yet"
          description="Finish a scheduled session and your totals will appear here."
          actionLabel="Plan your week"
          onAction={onPlan}
        />
      </DashboardCard>
    );
  }

  const stats = [
    { label: 'Completed', value: String(progress.current.completedWorkouts) },
    { label: 'Training days', value: String(progress.current.activeDays) },
    { label: 'Sets', value: String(progress.current.totalSets) },
  ];

  return (
    <DashboardCard>
      <View style={styles.statsRow}>
        {stats.map((stat) => (
          <View key={stat.label} style={styles.stat}>
            <Text style={styles.statValue}>{stat.value}</Text>
            <Text style={styles.statLabel}>{stat.label}</Text>
          </View>
        ))}
      </View>
    </DashboardCard>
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
    <View>
      <DashboardSectionHeader title="Recent workouts" actionLabel="See all" onAction={onViewAll} />
      {state.isPending ? (
        <DashboardSkeleton height={104} />
      ) : state.isError && workouts.length === 0 ? (
        <DashboardCard>
          <DashboardErrorState message={state.errorMessage ?? 'Try again.'} onRetry={state.onRetry} />
        </DashboardCard>
      ) : workouts.length === 0 ? (
        <DashboardCard>
          <DashboardEmptyState
            title="Your history starts here"
            description="Completed sessions will show up with their date and duration."
            actionLabel="Plan your week"
            onAction={onPlan}
          />
        </DashboardCard>
      ) : (
        <DashboardCard style={styles.listCard}>
          {workouts.map((workout, index) => (
            <View key={workout.id} style={[styles.row, index > 0 && styles.rowDivider]}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{workout.name ?? 'Workout'}</Text>
                <Text style={styles.rowMeta}>
                  {formatWorkoutDate(workout.completedAt ?? workout.startedAt, timezone)} ·{' '}
                  {formatDuration(workout.startedAt, workout.completedAt) ?? '—'}
                </Text>
              </View>
            </View>
          ))}
        </DashboardCard>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: brand.wine950,
  },
  eyebrow: {
    color: brand.clay,
    fontSize: 13,
    fontWeight: '500',
  },
  heroTitle: {
    color: brand.cream100,
    fontSize: 22,
    fontWeight: '500',
    letterSpacing: -0.4,
    marginTop: 12,
  },
  heroDescription: {
    color: brand.cream300,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
  },
  heroActions: {
    gap: 12,
    marginTop: 24,
  },
  nextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  nextLabel: {
    color: brand.cream400,
    fontSize: 12,
  },
  nextValue: {
    flex: 1,
    color: brand.cream200,
    fontSize: 13,
  },
  cardTitle: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '600',
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekCount: {
    color: brand.cream300,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 24,
  },
  dayColumn: {
    alignItems: 'center',
    gap: 12,
  },
  dayLabel: {
    color: brand.cream400,
    fontSize: 12,
  },
  dayLabelToday: {
    color: brand.cream100,
  },
  dayDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
  },
  dayDotDone: {
    backgroundColor: brand.clay,
    borderColor: brand.clay,
  },
  dayDotToday: {
    borderColor: brand.cream200,
  },
  weekFooter: {
    marginTop: 24,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  weekFooterText: {
    color: brand.cream400,
    fontSize: 13,
  },
  statsRow: {
    flexDirection: 'row',
  },
  stat: {
    flex: 1,
  },
  statValue: {
    color: brand.cream100,
    fontSize: 24,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    color: brand.cream400,
    fontSize: 12,
    marginTop: 4,
  },
  listCard: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  row: {
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '500',
  },
  rowMeta: {
    color: brand.cream400,
    fontSize: 12,
    marginTop: 4,
  },
});
