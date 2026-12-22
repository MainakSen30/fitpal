import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ArrowLeft, Check } from 'lucide-react-native';
import {
  BuilderNameField,
  ExerciseEntry,
  ExerciseRow,
} from '../src/components/routines/RoutinesUI';
import { Badge, Button, Heading, Screen, Surface, Text } from '../src/components/primitives';
import {
  TrainingErrorState,
  TrainingNotice,
  TrainingSkeleton,
} from '../src/components/training/TrainingUI';
import { dashboardKeys } from '../src/lib/dashboard';
import {
  exerciseNameError,
  hasDuplicateExercise,
  normalizeExerciseName,
  routineKeys,
  searchExercises,
  type ExerciseDraft,
} from '../src/lib/routines';
import {
  applyFrequency,
  buildWeeklyPlanPayload,
  deviceTimezone,
  fetchWeeklyPlan,
  planToDraft,
  saveWeeklyPlan,
  setDayWorkout,
  validatePlanDraft,
  validateSchedule,
  weekdayLabel,
  weeklyPlanErrorMessage,
  weeklyPlanKeys,
  workoutDayCount,
  type PlanDayDraft,
} from '../src/lib/weekly-plan';
import { useSessionSnapshot } from '../src/lib/session';
import {
  borderWidths,
  componentSizes,
  hardShadow,
  radii,
  spacing,
  useTheme,
} from '../src/theme';

type Step = 1 | 2 | 3;

const STEP_LABELS = [
  { step: 1 as const, label: 'Frequency' },
  { step: 2 as const, label: 'Days' },
  { step: 3 as const, label: 'Sessions' },
];

export default function WeeklyPlanBuilderScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = sessionState.status === 'authenticated' && userId !== 'anonymous';
  const [timezone] = useState(deviceTimezone);

  const planQuery = useQuery({
    queryKey: weeklyPlanKeys.current(userId, timezone),
    queryFn: () => fetchWeeklyPlan(timezone),
    enabled,
    staleTime: 30_000,
  });

  const [step, setStep] = useState<Step>(1);
  const [trainingDays, setTrainingDays] = useState(3);
  const [days, setDays] = useState<PlanDayDraft[]>(() => planToDraft(null).days);
  const [activeWeekday, setActiveWeekday] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (!planQuery.data || initialized.current) return;
    const draft = planToDraft(planQuery.data.plan);
    setTrainingDays(draft.trainingDays);
    setDays(draft.days);
    setActiveWeekday(draft.days.find((day) => day.workout)?.weekday ?? 1);
    initialized.current = true;
  }, [planQuery.data]);

  const workoutDays = useMemo(() => days.filter((day) => day.workout), [days]);
  const activeDay = days.find((day) => day.weekday === activeWeekday && day.workout) ?? workoutDays[0];

  const [entryOpen, setEntryOpen] = useState(false);
  const [exerciseName, setExerciseName] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [entryError, setEntryError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(exerciseName.trim()), 250);
    return () => clearTimeout(timer);
  }, [exerciseName]);

  const searchQuery = useQuery({
    queryKey: routineKeys.search(userId, searchTerm),
    queryFn: () => searchExercises(searchTerm),
    enabled: entryOpen && searchTerm.length >= 2,
    staleTime: 30_000,
  });
  const suggestions = searchTerm.length >= 2 ? searchQuery.data ?? [] : [];
  const matchedExisting = suggestions.some(
    (exercise) => normalizeExerciseName(exercise.name) === normalizeExerciseName(exerciseName),
  );

  const resetEntry = useCallback(() => {
    setEntryOpen(false);
    setExerciseName('');
    setSearchTerm('');
    setEntryError(null);
  }, []);

  const openDay = (weekday: number) => {
    setActiveWeekday(weekday);
    setFormError(null);
    resetEntry();
  };

  const updateDay = (weekday: number, patch: Partial<PlanDayDraft>) => {
    setDays((current) => current.map((day) => (day.weekday === weekday ? { ...day, ...patch } : day)));
  };

  const chooseFrequency = (frequency: number) => {
    setTrainingDays(frequency);
    setDays((current) => applyFrequency(current, frequency));
    setFormError(null);
  };

  const toggleWeekday = (weekday: number) => {
    const day = days.find((item) => item.weekday === weekday);
    if (!day) return;
    if (day.workout) {
      setDays(setDayWorkout(days, weekday, false));
      setFormError(null);
      return;
    }
    if (workoutDayCount(days) >= trainingDays) {
      setFormError(`You chose ${trainingDays} workout days. Turn one off before adding another.`);
      return;
    }
    setDays(setDayWorkout(days, weekday, true));
    setFormError(null);
  };

  const continueFromSchedule = () => {
    const error = validateSchedule(trainingDays, days);
    if (error) {
      setFormError(error);
      return;
    }
    if (!activeDay?.workout) {
      const first = days.find((day) => day.workout);
      if (first) setActiveWeekday(first.weekday);
    }
    setFormError(null);
    setStep(3);
  };

  const addExercise = (rawName: string) => {
    if (!activeDay) return;
    const nameError = exerciseNameError(rawName);
    if (nameError) {
      setEntryError(nameError);
      return;
    }
    if (hasDuplicateExercise(activeDay.exercises, rawName)) {
      setEntryError('That exercise is already in this day');
      return;
    }
    const name = rawName.trim();
    updateDay(activeDay.weekday, {
      exercises: [
        ...activeDay.exercises,
        {
          key: `new-${Date.now()}-${activeDay.exercises.length}`,
          name,
          position: activeDay.exercises.length,
          targetSets: '',
          targetReps: '',
          targetWeightKg: '',
        },
      ],
    });
    resetEntry();
  };

  const updateExercise = (key: string, patch: Partial<ExerciseDraft>) => {
    if (!activeDay) return;
    updateDay(activeDay.weekday, {
      exercises: activeDay.exercises.map((exercise) =>
        exercise.key === key ? { ...exercise, ...patch } : exercise,
      ),
    });
  };

  const moveExercise = (index: number, direction: -1 | 1) => {
    if (!activeDay) return;
    const target = index + direction;
    if (target < 0 || target >= activeDay.exercises.length) return;
    const next = [...activeDay.exercises];
    [next[index], next[target]] = [next[target], next[index]];
    updateDay(activeDay.weekday, {
      exercises: next.map((exercise, position) => ({ ...exercise, position })),
    });
  };

  const removeExercise = (key: string) => {
    if (!activeDay) return;
    updateDay(activeDay.weekday, {
      exercises: activeDay.exercises
        .filter((exercise) => exercise.key !== key)
        .map((exercise, position) => ({ ...exercise, position })),
    });
  };

  const saveMutation = useMutation({
    mutationFn: () => saveWeeklyPlan(buildWeeklyPlanPayload(days)),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: weeklyPlanKeys.all(userId) }),
        queryClient.invalidateQueries({ queryKey: routineKeys.all(userId) }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.workouts(userId) }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.weekly(userId) }),
      ]);
      router.back();
    },
    onError: (error) => {
      const status = (error as { response?: { status?: number } } | null)?.response?.status;
      setFormError(
        status === 400
          ? 'Check the workout days and try again.'
          : status === 404
            ? 'A saved routine no longer exists. Reopen the plan and try again.'
            : weeklyPlanErrorMessage(error),
      );
    },
  });

  const submit = () => {
    const scheduleError = validateSchedule(trainingDays, days);
    if (scheduleError) {
      setFormError(scheduleError);
      setStep(2);
      return;
    }
    const draftError = validatePlanDraft(days);
    if (draftError) {
      setFormError(draftError.message);
      if (draftError.weekday) {
        setStep(3);
        setActiveWeekday(draftError.weekday);
        resetEntry();
      }
      return;
    }
    setFormError(null);
    saveMutation.mutate();
  };

  const goBack = () => {
    setFormError(null);
    if (step === 1) {
      router.back();
      return;
    }
    setStep((step - 1) as Step);
  };

  const planFailed = planQuery.isError && planQuery.data === undefined;
  const staleRefreshFailed = planQuery.isError && planQuery.data !== undefined;

  return (
    <Screen
      keyboardAvoiding
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{ keyboardDismissMode: 'on-drag' }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={step === 1 ? 'Back' : 'Previous step'}
        onPress={goBack}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <ArrowLeft size={20} color={colors.textPrimary} strokeWidth={1.8} />
      </Pressable>

      {planQuery.isPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={72} label="Loading weekly plan" />
          <TrainingSkeleton height={220} label="Loading plan builder" />
        </View>
      ) : planFailed ? (
        <Surface>
          <TrainingErrorState
            message={weeklyPlanErrorMessage(planQuery.error)}
            onRetry={() => void planQuery.refetch()}
          />
        </Surface>
      ) : (
        <>
          <View style={styles.header}>
            <Text variant="label" tone="muted">
              Weekly plan
            </Text>
            <Heading variant="display">
              {step === 1 ? 'How many days?' : step === 2 ? 'Choose your days' : 'Build each session'}
            </Heading>
            <Text variant="body" tone="secondary">
              {step === 1
                ? 'Pick the number of sessions you can repeat each week.'
                : step === 2
                  ? 'Tap a day to switch it between workout and rest.'
                  : 'Give each workout a name, then add its exercises and targets.'}
            </Text>
          </View>

          <View style={styles.stepper}>
            {STEP_LABELS.map((item) => {
              const reached = step >= item.step;
              const done = step > item.step;
              return (
                <View
                  key={item.step}
                  accessibilityLabel={`Step ${item.step}: ${item.label}${reached ? ', reached' : ''}`}
                  style={[
                    styles.stepItem,
                    {
                      borderColor: colors.borderStrong,
                      backgroundColor: reached ? colors.accentPrimary : colors.surface1,
                    },
                  ]}
                >
                  <View style={styles.stepNumberRow}>
                    {done ? (
                      <Check size={14} color={colors.onAccentPrimary} strokeWidth={2.5} />
                    ) : (
                      <Text
                        variant="label"
                        style={{ color: reached ? colors.onAccentPrimary : colors.textMuted }}
                      >
                        {item.step}
                      </Text>
                    )}
                  </View>
                  <Text
                    variant="caption"
                    numberOfLines={1}
                    style={{ color: reached ? colors.onAccentPrimary : colors.textMuted }}
                  >
                    {item.label}
                  </Text>
                </View>
              );
            })}
          </View>

          {staleRefreshFailed ? (
            <View style={styles.notice}>
              <TrainingNotice
                tone="danger"
                title="Could not refresh"
                message="Showing your saved plan."
              />
            </View>
          ) : null}

          {step === 1 ? (
            <View style={styles.stack}>
              <View style={styles.frequencyRow}>
                {[1, 2, 3, 4, 5, 6, 7].map((frequency) => {
                  const selected = trainingDays === frequency;
                  return (
                    <Pressable
                      key={frequency}
                      accessibilityRole="button"
                      accessibilityLabel={`${frequency} workout day${frequency === 1 ? '' : 's'}`}
                      accessibilityState={{ selected }}
                      onPress={() => chooseFrequency(frequency)}
                      onFocus={() => setFocusKey(`frequency-${frequency}`)}
                      onBlur={() => setFocusKey(null)}
                      style={({ pressed }) => [
                        styles.frequencyChip,
                        {
                          borderColor: colors.borderStrong,
                          backgroundColor: selected ? colors.accentPrimary : colors.surface1,
                        },
                        selected && hardShadow('sm', colors.shadow),
                        focusKey === `frequency-${frequency}` && [styles.focusRing, { outlineColor: colors.focusRing }],
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        variant="metricSmall"
                        style={{ color: selected ? colors.onAccentPrimary : colors.textPrimary }}
                      >
                        {frequency}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text variant="bodySmall" tone="muted">
                {trainingDays} workout day{trainingDays === 1 ? '' : 's'} · {7 - trainingDays} rest day
                {7 - trainingDays === 1 ? '' : 's'}
              </Text>
              <Button title="Continue" onPress={() => setStep(2)} fullWidth />
            </View>
          ) : null}

          {step === 2 ? (
            <View style={styles.stack}>
              <Text variant="bodySmall" tone="muted">
                {workoutDayCount(days)} of {trainingDays} workout days selected
              </Text>
              <View style={styles.dayList}>
                {days.map((day) => {
                  const kept = !day.workout && Boolean(day.routineId || day.name || day.exercises.length > 0);
                  return (
                    <Pressable
                      key={day.weekday}
                      accessibilityRole="switch"
                      accessibilityLabel={`${weekdayLabel(day.weekday, true)} ${
                        day.workout ? 'workout day' : 'rest day'
                      }`}
                      accessibilityState={{ checked: day.workout }}
                      onPress={() => toggleWeekday(day.weekday)}
                      onFocus={() => setFocusKey(`day-${day.weekday}`)}
                      onBlur={() => setFocusKey(null)}
                      style={({ pressed }) => [
                        styles.dayRow,
                        {
                          borderColor: colors.borderStrong,
                          borderLeftColor: day.workout ? colors.accentPrimary : 'transparent',
                          backgroundColor: day.workout ? colors.surface2 : colors.surface1,
                        },
                        focusKey === `day-${day.weekday}` && [styles.focusRing, { outlineColor: colors.focusRing }],
                        pressed && styles.pressed,
                      ]}
                    >
                      <View style={styles.dayText}>
                        <Text variant="item">{weekdayLabel(day.weekday, true)}</Text>
                        {day.workout && day.name ? (
                          <Text variant="caption" tone="muted" numberOfLines={1}>
                            {day.name}
                          </Text>
                        ) : kept ? (
                          <Text variant="caption" tone="muted">
                            Kept off the plan
                          </Text>
                        ) : null}
                      </View>
                      <Badge
                        label={day.workout ? 'Workout' : 'Rest'}
                        tone={day.workout ? 'primary' : 'neutral'}
                      />
                    </Pressable>
                  );
                })}
              </View>
              <Button title="Continue" onPress={continueFromSchedule} fullWidth />
            </View>
          ) : null}

          {step === 3 && activeDay ? (
            <View style={styles.stack}>
              <View style={styles.dayTabs}>
                {workoutDays.map((day) => {
                  const selected = day.weekday === activeDay.weekday;
                  return (
                    <Pressable
                      key={day.weekday}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${weekdayLabel(day.weekday, true)} workout`}
                      accessibilityState={{ selected }}
                      onPress={() => openDay(day.weekday)}
                      onFocus={() => setFocusKey(`tab-${day.weekday}`)}
                      onBlur={() => setFocusKey(null)}
                      style={({ pressed }) => [
                        styles.dayTab,
                        {
                          borderColor: colors.borderStrong,
                          backgroundColor: selected ? colors.accentPrimary : colors.surface1,
                        },
                        selected && hardShadow('sm', colors.shadow),
                        focusKey === `tab-${day.weekday}` && [styles.focusRing, { outlineColor: colors.focusRing }],
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        variant="label"
                        style={{ color: selected ? colors.onAccentPrimary : colors.textMuted }}
                      >
                        {weekdayLabel(day.weekday)}
                      </Text>
                      <Text
                        numberOfLines={1}
                        variant="caption"
                        style={{ color: selected ? colors.onAccentPrimary : colors.textSecondary }}
                      >
                        {day.name || 'Untitled'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <BuilderNameField
                value={activeDay.name}
                onChange={(value) => updateDay(activeDay.weekday, { name: value })}
                error={null}
                label="Workout name"
                placeholder="Lower body"
              />

              <View style={styles.sectionHeader}>
                <Heading variant="subtitle">Exercises</Heading>
                <Badge label={String(activeDay.exercises.length)} tone="neutral" />
              </View>

              {activeDay.exercises.map((exercise, index) => (
                <ExerciseRow
                  key={exercise.key}
                  draft={exercise}
                  index={index}
                  total={activeDay.exercises.length}
                  onChange={(patch) => updateExercise(exercise.key, patch)}
                  onMove={(direction) => moveExercise(index, direction)}
                  onRemove={() => removeExercise(exercise.key)}
                />
              ))}

              {entryOpen ? (
                <ExerciseEntry
                  value={exerciseName}
                  onChangeValue={(value) => {
                    setExerciseName(value);
                    setEntryError(null);
                  }}
                  error={entryError}
                  matchedExisting={matchedExisting}
                  suggestions={suggestions}
                  loading={searchQuery.isFetching}
                  onSubmit={() => addExercise(exerciseName)}
                  onCancel={resetEntry}
                />
              ) : (
                <Button
                  title="Add exercise"
                  variant="secondary"
                  onPress={() => setEntryOpen(true)}
                  fullWidth
                />
              )}

              <View style={styles.saveBlock}>
                {formError ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    variant="bodySmall"
                    style={{ color: colors.accentSecondary }}
                  >
                    {formError}
                  </Text>
                ) : null}
                <Button
                  title="Save weekly plan"
                  onPress={submit}
                  loading={saveMutation.isPending}
                  disabled={saveMutation.isPending}
                  fullWidth
                />
                <Text variant="bodySmall" tone="muted">
                  Saved routines on rest days stay outside the plan. Nothing is deleted.
                </Text>
              </View>
            </View>
          ) : null}

          {step === 3 && !activeDay ? (
            <Surface>
              <TrainingErrorState
                message="Choose at least one workout day before building sessions."
                onRetry={() => setStep(2)}
              />
            </Surface>
          ) : null}

          {formError && step !== 3 ? (
            <Text
              accessibilityLiveRegion="polite"
              variant="bodySmall"
              style={[styles.stepError, { color: colors.accentSecondary }]}
            >
              {formError}
            </Text>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  back: {
    alignSelf: 'flex-start',
    marginTop: spacing[4],
    marginBottom: spacing[4],
    width: componentSizes.touchTarget,
    height: componentSizes.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  header: {
    marginBottom: spacing[5],
    gap: spacing[2],
  },
  stepper: {
    flexDirection: 'row',
    gap: spacing[2],
    marginBottom: spacing[6],
  },
  stepItem: {
    flex: 1,
    minHeight: 64,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    paddingHorizontal: spacing[1],
  },
  stepNumberRow: {
    minHeight: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stack: {
    gap: spacing[4],
  },
  notice: {
    marginBottom: spacing[4],
  },
  frequencyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  frequencyChip: {
    flexGrow: 1,
    flexBasis: 44,
    minHeight: 56,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayList: {
    gap: spacing[2],
  },
  dayRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    borderWidth: borderWidths.control,
    borderLeftWidth: borderWidths.card,
    borderRadius: radii.none,
  },
  dayText: {
    flex: 1,
    gap: spacing[1],
  },
  dayTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  dayTab: {
    flexGrow: 1,
    flexBasis: 96,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    gap: spacing[1],
    minHeight: componentSizes.touchTarget,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  saveBlock: {
    gap: spacing[3],
    marginTop: spacing[1],
  },
  stepError: {
    marginTop: spacing[4],
  },
  focusRing: {
    outlineWidth: borderWidths.control,
    outlineOffset: 2,
    outlineStyle: 'solid',
  },
});
