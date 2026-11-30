import { api } from './api';

export type WeightUnit = 'kg' | 'lb';

export type CompletedWorkout = {
  id: string;
  routineId: string | null;
  name: string | null;
  startedAt: string;
  completedAt: string;
  exerciseCount: number;
  completedSetCount: number;
  totalVolumeKg: number;
};

export type LogbookHistoryResponse = {
  workouts: CompletedWorkout[];
  nextCursor: string | null;
  timezone: string;
  weightUnit: WeightUnit;
};

export type LogbookSet = {
  setNumber: number;
  reps: number | null;
  weightKg: number | null;
  completed: boolean;
};

export type LogbookWorkoutDetail = {
  workout: {
    id: string;
    routineId: string | null;
    name: string | null;
    startedAt: string;
    completedAt: string;
    durationMinutes: number | null;
    exerciseCount: number;
    completedSetCount: number;
    totalReps: number;
    totalVolumeKg: number;
  };
  exercises: {
    id: string;
    exerciseId: string | null;
    name: string;
    position: number;
    sets: LogbookSet[];
  }[];
  timezone: string;
  weightUnit: WeightUnit;
};

export type ExerciseListItem = {
  id: string;
  name: string;
};

export type LogbookExerciseListResponse = {
  exercises: ExerciseListItem[];
  timezone: string;
  weightUnit: WeightUnit;
};

export type ExercisePerformanceSession = {
  workoutId: string;
  workoutName: string | null;
  completedAt: string;
  exerciseName: string;
  sets: LogbookSet[];
  heaviestWeightKg: number | null;
  totalReps: number;
  completedSets: number;
  volumeKg: number;
};

export type ExercisePerformanceResponse = {
  exercise: { id: string; name: string };
  sessions: ExercisePerformanceSession[];
  timezone: string;
  weightUnit: WeightUnit;
};

export type PersonalRecordType =
  | 'heaviest_set'
  | 'highest_reps'
  | 'highest_volume'
  | 'estimated_1rm';

export type PersonalRecord = {
  exerciseId: string | null;
  exerciseName: string;
  recordType: PersonalRecordType;
  value: number;
  unit: 'kg' | 'reps';
  achievedAt: string;
  workoutId: string;
  setNumber: number | null;
  reps: number | null;
  weightKg: number | null;
};

export type PersonalRecordsResponse = {
  records: PersonalRecord[];
  timezone: string;
  weightUnit: WeightUnit;
};

export type OverviewWeek = {
  weekStart: string;
  workouts: number;
  activeDays: number;
  completedSets: number;
  volumeKg: number;
};

export type LogbookOverviewResponse = {
  totals: {
    completedWorkouts: number;
    activeDays: number;
    completedSets: number;
    totalReps: number;
    totalVolumeKg: number;
  };
  weeks: OverviewWeek[];
  timezone: string;
  weightUnit: WeightUnit;
};

export type HistoryFilters = {
  startDate?: string;
  endDate?: string;
  exerciseId?: string;
};

export type DateFilter = 'all' | '30d' | '90d' | 'year';

export const DATE_FILTER_LABELS: Record<DateFilter, string> = {
  all: 'All time',
  '30d': '30 days',
  '90d': '90 days',
  year: 'This year',
};

/** Keys carry the user id so one account's logbook is never shown to another. */
export const logbookKeys = {
  all: (userId: string) => ['logbook', userId] as const,
  history: (userId: string, timezone: string, filters: HistoryFilters) =>
    [...logbookKeys.all(userId), 'history', timezone, filters] as const,
  overview: (userId: string, timezone: string) =>
    [...logbookKeys.all(userId), 'overview', timezone] as const,
  detail: (userId: string, workoutId: string) =>
    [...logbookKeys.all(userId), 'detail', workoutId] as const,
  exercises: (userId: string, timezone: string) =>
    [...logbookKeys.all(userId), 'exercises', timezone] as const,
  performance: (userId: string, exerciseId: string) =>
    [...logbookKeys.all(userId), 'performance', exerciseId] as const,
  records: (userId: string, timezone: string) =>
    [...logbookKeys.all(userId), 'records', timezone] as const,
};

export async function fetchLogbookHistory(params: {
  timezone: string;
  limit?: number;
  cursor?: string;
  startDate?: string;
  endDate?: string;
  exerciseId?: string;
}): Promise<LogbookHistoryResponse> {
  const { data } = await api.get<LogbookHistoryResponse>('/logbook/workouts', { params });
  return data;
}

export async function fetchLogbookOverview(timezone: string): Promise<LogbookOverviewResponse> {
  const { data } = await api.get<LogbookOverviewResponse>('/logbook/overview', {
    params: { timezone },
  });
  return data;
}

export async function fetchLogbookWorkoutDetail(
  workoutId: string,
  timezone: string,
): Promise<LogbookWorkoutDetail> {
  const { data } = await api.get<LogbookWorkoutDetail>(`/logbook/workouts/${workoutId}`, {
    params: { timezone },
  });
  return data;
}

export async function fetchLogbookExercises(timezone: string): Promise<LogbookExerciseListResponse> {
  const { data } = await api.get<LogbookExerciseListResponse>('/logbook/exercises', {
    params: { timezone },
  });
  return data;
}

export async function fetchExercisePerformance(
  exerciseId: string,
  timezone: string,
  limit = 50,
): Promise<ExercisePerformanceResponse> {
  const { data } = await api.get<ExercisePerformanceResponse>(
    `/logbook/exercises/${exerciseId}/performance`,
    { params: { timezone, limit } },
  );
  return data;
}

export async function fetchPersonalRecords(timezone: string): Promise<PersonalRecordsResponse> {
  const { data } = await api.get<PersonalRecordsResponse>('/logbook/personal-records', {
    params: { timezone },
  });
  return data;
}

export function logbookErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 401 || status === 403) return 'Your session ended. Sign in again to continue.';
  if (status === 404) return 'This logbook entry is no longer available.';
  if (status && status >= 500) return 'FitPal is temporarily unavailable. Try again.';
  if (status) return 'We could not load this section. Try again.';
  return "Can't reach FitPal. Check your connection and try again.";
}

const KG_TO_LB = 2.2046226218;

export function toDisplayWeight(weightKg: number, unit: WeightUnit): number {
  return unit === 'lb' ? weightKg * KG_TO_LB : weightKg;
}

function formatNumber(value: number, maximumFractionDigits = 1): string {
  return value.toLocaleString(undefined, { maximumFractionDigits });
}

export function formatWeight(weightKg: number, unit: WeightUnit): string {
  return `${formatNumber(toDisplayWeight(weightKg, unit))} ${unit}`;
}

export function formatVolume(volumeKg: number, unit: WeightUnit): string {
  return formatWeight(volumeKg, unit);
}

export function formatReps(reps: number): string {
  return `${formatNumber(reps, 0)} ${reps === 1 ? 'rep' : 'reps'}`;
}

export function estimate1RM(weightKg: number, reps: number): number | null {
  if (weightKg <= 0 || reps < 1 || reps > 12) return null;
  return Math.round(weightKg * (1 + reps / 30) * 1000) / 1000;
}

export function localDateKey(value: string | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
}

export function dateFilterRange(
  filter: DateFilter,
  now: Date,
  timezone: string,
): Pick<HistoryFilters, 'startDate' | 'endDate'> {
  if (filter === 'all') return {};
  const today = localDateKey(now, timezone);
  if (filter === 'year') return { startDate: `${today.slice(0, 4)}-01-01`, endDate: today };
  const days = filter === '30d' ? 30 : 90;
  return { startDate: addDays(today, -(days - 1)), endDate: today };
}

export type WorkoutDayGroup = {
  key: string;
  label: string;
  workouts: CompletedWorkout[];
};

export function groupWorkoutsByDay(
  workouts: CompletedWorkout[],
  timezone: string,
  now: Date = new Date(),
): WorkoutDayGroup[] {
  const today = localDateKey(now, timezone);
  const yesterday = addDays(today, -1);
  const groups: WorkoutDayGroup[] = [];
  const byKey = new Map<string, WorkoutDayGroup>();

  for (const workout of workouts) {
    const key = localDateKey(workout.completedAt, timezone);
    let group = byKey.get(key);
    if (!group) {
      const label =
        key === today
          ? 'Today'
          : key === yesterday
            ? 'Yesterday'
            : new Intl.DateTimeFormat('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: key.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
                timeZone: timezone,
              }).format(new Date(workout.completedAt));
      group = { key, label, workouts: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.workouts.push(workout);
  }

  return groups;
}

export function formatWorkoutDate(completedAt: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: timezone,
  }).format(new Date(completedAt));
}

export function formatShortDate(completedAt: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: timezone,
  }).format(new Date(completedAt));
}

export function formatDuration(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) return null;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) return `${remainder} min`;
  return remainder === 0 ? `${hours} hr` : `${hours} hr ${remainder} min`;
}

export function filterExercises(exercises: ExerciseListItem[], query: string): ExerciseListItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return exercises;
  return exercises.filter((exercise) => exercise.name.toLowerCase().includes(normalized));
}

export type SessionSummary = {
  completedSets: number;
  weightedSets: number;
  unweightedSets: number;
  topWeightKg: number | null;
  topReps: number;
  totalReps: number;
  volumeKg: number;
};

/** Completed sets only. A completed set without reps still happened but has no measurable work. */
export function summarizeSession(session: ExercisePerformanceSession): SessionSummary {
  let completedSets = 0;
  let weightedSets = 0;
  let unweightedSets = 0;
  let topWeightKg: number | null = null;
  let topReps = 0;
  let totalReps = 0;
  let volumeKg = 0;

  for (const set of session.sets) {
    if (!set.completed) continue;
    completedSets += 1;
    const reps = set.reps ?? 0;
    if (reps <= 0) continue;
    totalReps += reps;
    if (set.weightKg !== null && set.weightKg > 0) {
      weightedSets += 1;
      volumeKg += set.weightKg * reps;
      if (
        topWeightKg === null ||
        set.weightKg > topWeightKg ||
        (set.weightKg === topWeightKg && reps > topReps)
      ) {
        topWeightKg = set.weightKg;
        topReps = reps;
      }
    } else {
      unweightedSets += 1;
    }
  }

  return {
    completedSets,
    weightedSets,
    unweightedSets,
    topWeightKg,
    topReps,
    totalReps,
    volumeKg: Math.round(volumeKg * 1000) / 1000,
  };
}

export type ComparisonTone = 'improved' | 'steady' | 'mixed' | 'insufficient';

export type SessionComparison = {
  tone: ComparisonTone;
  headline: string;
  detail: string;
};

function topSetCopy(summary: SessionSummary, unit: WeightUnit): string {
  if (summary.topWeightKg === null || summary.topReps === 0) return 'unweighted';
  return `${formatWeight(summary.topWeightKg, unit)} × ${summary.topReps}`;
}

function volumeCopy(latest: SessionSummary, previous: SessionSummary, unit: WeightUnit): string {
  return `Session volume ${formatVolume(latest.volumeKg, unit)} vs ${formatVolume(previous.volumeKg, unit)}.`;
}

/**
 * One cautious comparison. A single lighter or shorter session is not called a
 * decline; it is described as a trade-off until more sessions confirm a trend.
 */
export function compareSessions(
  latest: ExercisePerformanceSession,
  previous: ExercisePerformanceSession,
  unit: WeightUnit,
): SessionComparison {
  const current = summarizeSession(latest);
  const prior = summarizeSession(previous);

  if (current.completedSets === 0 || prior.completedSets === 0) {
    return {
      tone: 'insufficient',
      headline: 'Not enough completed sets',
      detail: 'Complete a few sets in both sessions before comparing them.',
    };
  }

  const currentIsWeighted = current.weightedSets > 0;
  const priorIsWeighted = prior.weightedSets > 0;

  if (currentIsWeighted !== priorIsWeighted) {
    return {
      tone: 'insufficient',
      headline: 'Different kinds of sets',
      detail: 'One session used weight and the other was unweighted. There is no like-for-like comparison yet.',
    };
  }

  if (!currentIsWeighted || !priorIsWeighted) {
    if (current.totalReps > prior.totalReps) {
      return {
        tone: 'improved',
        headline: 'More reps than last time',
        detail: `${formatReps(current.totalReps)} vs ${formatReps(prior.totalReps)}.`,
      };
    }
    if (current.totalReps < prior.totalReps) {
      return {
        tone: 'mixed',
        headline: 'Fewer reps than last time',
        detail: `${formatReps(current.totalReps)} vs ${formatReps(prior.totalReps)}. One session is not a trend.`,
      };
    }
    return {
      tone: 'steady',
      headline: 'Same rep count as last time',
      detail: `${formatReps(current.totalReps)} in both sessions.`,
    };
  }

  if (current.topWeightKg === null || prior.topWeightKg === null) {
    return {
      tone: 'insufficient',
      headline: 'Top set not recorded',
      detail: 'Both sessions need a completed weighted set before they can be compared.',
    };
  }

  const currentTop = topSetCopy(current, unit);
  const priorTop = topSetCopy(prior, unit);

  if (current.topWeightKg > prior.topWeightKg) {
    if (current.topReps >= prior.topReps) {
      if (current.volumeKg < prior.volumeKg) {
        return {
          tone: 'mixed',
          headline: 'Heavier top set, lower session volume',
          detail: `${currentTop} vs ${priorTop}. ${volumeCopy(
            current,
            prior,
            unit,
          )} One heavier set did not add total work.`,
        };
      }
      return {
        tone: 'improved',
        headline: 'Heavier top set',
        detail: `${currentTop} vs ${priorTop}. ${volumeCopy(current, prior, unit)}`,
      };
    }
    return {
      tone: 'mixed',
      headline: 'Heavier top set, fewer reps',
      detail: `${currentTop} vs ${priorTop}. A heavier single set is not automatically more total work. ${volumeCopy(
        current,
        prior,
        unit,
      )}`,
    };
  }

  if (current.topWeightKg === prior.topWeightKg) {
    if (current.topReps > prior.topReps) {
      if (current.volumeKg < prior.volumeKg) {
        return {
          tone: 'mixed',
          headline: 'More top-set reps, lower session volume',
          detail: `${currentTop} vs ${priorTop}. ${volumeCopy(
            current,
            prior,
            unit,
          )} The top set improved, but total work fell.`,
        };
      }
      return {
        tone: 'improved',
        headline: 'More reps at the same weight',
        detail: `${currentTop} vs ${priorTop}. ${volumeCopy(current, prior, unit)}`,
      };
    }
    if (current.topReps < prior.topReps) {
      return {
        tone: 'mixed',
        headline: 'Fewer reps at the same weight',
        detail: `${currentTop} vs ${priorTop}. One session is not a trend. ${volumeCopy(
          current,
          prior,
          unit,
        )}`,
      };
    }
    return {
      tone: 'steady',
      headline: 'Matching last session',
      detail: `${currentTop} in both sessions. ${volumeCopy(current, prior, unit)}`,
    };
  }

  if (current.topReps > prior.topReps) {
    return {
      tone: 'mixed',
      headline: 'Lighter top set, more reps',
      detail: `${currentTop} vs ${priorTop}. That is a different stimulus, not a direct strength increase. ${volumeCopy(
        current,
        prior,
        unit,
      )}`,
    };
  }

  return {
    tone: 'mixed',
    headline: 'Lighter top set than last time',
    detail: `${currentTop} vs ${priorTop}. Treat it as one session, not a decline. ${volumeCopy(
      current,
      prior,
      unit,
    )}`,
  };
}

export type TrendKind = 'improving' | 'maintaining' | 'declining' | 'mixed' | 'insufficient';

export type ExerciseTrend = {
  kind: TrendKind;
  label: string;
  detail: string;
};

const TREND_LABELS: Record<TrendKind, string> = {
  improving: 'Improving',
  maintaining: 'Maintaining',
  declining: 'Declining',
  mixed: 'Mixed',
  insufficient: 'Need more sessions',
};

/** Requires three comparable sessions; a decline needs two consecutive drops. */
export function classifyTrend(
  sessions: ExercisePerformanceSession[],
  unit: WeightUnit,
): ExerciseTrend {
  const usable = sessions.filter((session) => summarizeSession(session).completedSets > 0);
  if (usable.length < 3) {
    return {
      kind: 'insufficient',
      label: TREND_LABELS.insufficient,
      detail: 'Log at least three sessions with completed sets to see a trend.',
    };
  }

  const recent = usable.slice(0, 3).reverse();
  const summaries = recent.map(summarizeSession);
  const allWeighted = summaries.every((summary) => summary.weightedSets > 0);
  const allUnweighted = summaries.every(
    (summary) => summary.weightedSets === 0 && summary.unweightedSets > 0,
  );
  if (!allWeighted && !allUnweighted) {
    return {
      kind: 'insufficient',
      label: TREND_LABELS.insufficient,
      detail: 'These sessions mix weighted and unweighted sets, so they are not directly comparable.',
    };
  }

  if (allUnweighted) {
    const reps = summaries.map((summary) => summary.totalReps);
    const [first, second, third] = reps;
    const deltaOne = second - first;
    const deltaTwo = third - second;
    const format = reps.map((value) => formatReps(value)).join(' → ');
    if (deltaOne > 1 && deltaTwo > 1) {
      return {
        kind: 'improving',
        label: TREND_LABELS.improving,
        detail: `Total reps rose across the last three sessions: ${format}.`,
      };
    }
    if (deltaOne < -1 && deltaTwo < -1) {
      return {
        kind: 'declining',
        label: TREND_LABELS.declining,
        detail: `Total reps fell across the last three sessions: ${format}.`,
      };
    }
    if (Math.max(...reps) - Math.min(...reps) <= 1) {
      return {
        kind: 'maintaining',
        label: TREND_LABELS.maintaining,
        detail: `Total reps held steady: ${format}.`,
      };
    }
    return {
      kind: 'mixed',
      label: TREND_LABELS.mixed,
      detail: `Rep totals moved in different directions: ${format}.`,
    };
  }

  const topReps = summaries.map((summary) => summary.topReps);
  const useEstimate = topReps.every((reps) => reps >= 1 && reps <= 12);
  const metricLabel = useEstimate ? 'Estimated 1RM' : 'Top weight';
  const values = summaries.map((summary) => {
    if (!useEstimate) return summary.topWeightKg ?? 0;
    return estimate1RM(summary.topWeightKg ?? 0, summary.topReps) ?? summary.topWeightKg ?? 0;
  });
  const tolerance = Math.max(...values) * 0.015;
  const [first, second, third] = values;
  const deltaOne = second - first;
  const deltaTwo = third - second;
  const display = values
    .map((value) => `${useEstimate ? '~' : ''}${formatWeight(value, unit)}`)
    .join(' → ');

  if (deltaOne > tolerance && deltaTwo > tolerance) {
    return {
      kind: 'improving',
      label: TREND_LABELS.improving,
      detail: `${metricLabel} rose across the last three sessions: ${display}.`,
    };
  }
  if (deltaOne < -tolerance && deltaTwo < -tolerance) {
    return {
      kind: 'declining',
      label: TREND_LABELS.declining,
      detail: `${metricLabel} fell across the last three sessions: ${display}.`,
    };
  }
  if (Math.max(...values) - Math.min(...values) <= tolerance) {
    return {
      kind: 'maintaining',
      label: TREND_LABELS.maintaining,
      detail: `${metricLabel} stayed within about 2%: ${display}.`,
    };
  }
  return {
    kind: 'mixed',
    label: TREND_LABELS.mixed,
    detail: `${metricLabel} moved in different directions: ${display}.`,
  };
}

export type ChartMetric = 'topWeight' | 'volume' | 'reps';

export const CHART_METRIC_LABELS: Record<ChartMetric, string> = {
  topWeight: 'Top weight',
  volume: 'Volume',
  reps: 'Reps',
};

export type ChartPoint = {
  label: string;
  value: number;
  display: string;
};

export type ChartSeries = {
  points: ChartPoint[];
  unitLabel: string;
  summary: string;
};

export function buildExerciseChart(
  sessions: ExercisePerformanceSession[],
  metric: ChartMetric,
  unit: WeightUnit,
  timezone: string,
  limit = 8,
): ChartSeries {
  const points: ChartPoint[] = [];
  const ordered = sessions.slice(0, limit).reverse();

  for (const session of ordered) {
    const summary = summarizeSession(session);
    if (summary.completedSets === 0) continue;
    let value: number;
    let display: string;
    if (metric === 'reps') {
      value = summary.totalReps;
      display = formatReps(summary.totalReps);
    } else if (metric === 'volume') {
      if (summary.weightedSets === 0) continue;
      value = toDisplayWeight(summary.volumeKg, unit);
      display = formatVolume(summary.volumeKg, unit);
    } else {
      if (summary.topWeightKg === null) continue;
      value = toDisplayWeight(summary.topWeightKg, unit);
      display = formatWeight(summary.topWeightKg, unit);
    }
    points.push({ label: formatShortDate(session.completedAt, timezone), value, display });
  }

  const unitLabel = metric === 'reps' ? 'reps' : unit;
  if (points.length === 0) {
    return { points, unitLabel, summary: 'No completed sets for this metric yet.' };
  }

  const first = points[0];
  const last = points[points.length - 1];
  return {
    points,
    unitLabel,
    summary: `${CHART_METRIC_LABELS[metric]} from ${first.display} on ${first.label} to ${last.display} on ${last.label}, across ${points.length} session${points.length === 1 ? '' : 's'}.`,
  };
}

export function buildVolumeChart(weeks: OverviewWeek[], unit: WeightUnit, limit = 8): ChartSeries {
  const displayed = weeks.slice(-limit);
  const points = displayed.map((week) => ({
    label: formatShortDate(`${week.weekStart}T12:00:00Z`, 'UTC'),
    value: toDisplayWeight(week.volumeKg, unit),
    display: formatVolume(week.volumeKg, unit),
  }));
  const total = displayed.reduce((sum, week) => sum + week.volumeKg, 0);
  return {
    points,
    unitLabel: unit,
    summary: `Weekly training volume. ${formatVolume(total, unit)} across ${displayed.filter((week) => week.volumeKg > 0).length} active weeks.`,
  };
}

export function recordTypeLabel(record: PersonalRecord): string {
  switch (record.recordType) {
    case 'heaviest_set':
      return 'Heaviest set';
    case 'highest_reps':
      return record.weightKg === null ? 'Most reps' : 'Most reps near top load';
    case 'highest_volume':
      return 'Best session volume';
    case 'estimated_1rm':
      return 'Estimated 1RM';
  }
}

export function recordValue(record: PersonalRecord, unit: WeightUnit): string {
  switch (record.recordType) {
    case 'heaviest_set':
      return `${formatWeight(record.value, unit)} × ${record.reps ?? 0}`;
    case 'highest_reps':
      return record.weightKg === null
        ? formatReps(record.value)
        : `${formatReps(record.value)} @ ${formatWeight(record.weightKg, unit)}`;
    case 'highest_volume':
      return formatVolume(record.value, unit);
    case 'estimated_1rm':
      return `~${formatWeight(record.value, unit)}`;
  }
}

export function sortRecordsByRecency(records: PersonalRecord[], limit?: number): PersonalRecord[] {
  const sorted = [...records].sort((a, b) => b.achievedAt.localeCompare(a.achievedAt));
  return limit === undefined ? sorted : sorted.slice(0, limit);
}

export type RecordsByExercise = {
  exerciseId: string | null;
  exerciseName: string;
  records: PersonalRecord[];
};

export function groupRecordsByExercise(records: PersonalRecord[]): RecordsByExercise[] {
  const groups = new Map<string, RecordsByExercise>();
  for (const record of records) {
    const key = record.exerciseId ?? record.exerciseName;
    const group = groups.get(key) ?? {
      exerciseId: record.exerciseId,
      exerciseName: record.exerciseName,
      records: [],
    };
    group.records.push(record);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.exerciseName.localeCompare(b.exerciseName));
}
