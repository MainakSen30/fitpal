import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ArrowLeft, Check } from 'lucide-react-native';
import {
  BuilderNameField,
  DashboardActionButton,
  DashboardCard,
  DashboardErrorState,
  DashboardSkeleton,
  ExerciseEntry,
  ExerciseRow,
} from '../src/components/routines/RoutinesUI';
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
import { brand, radii, spacing } from '../src/theme/tokens';

type Step = 1 | 2 | 3;

const STEP_LABELS = [
  { step: 1 as const, label: 'Frequency' },
  { step: 2 as const, label: 'Days' },
  { step: 3 as const, label: 'Sessions' },
];

export default function WeeklyPlanBuilderScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + spacing.xxl }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={step === 1 ? 'Back' : 'Previous step'}
            onPress={goBack}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          >
            <ArrowLeft size={18} color={brand.cream300} strokeWidth={1.6} />
          </Pressable>

          {planQuery.isPending ? (
            <View style={styles.stack}>
              <DashboardSkeleton height={72} />
              <DashboardSkeleton height={220} />
            </View>
          ) : planFailed ? (
            <DashboardCard>
              <DashboardErrorState
                message={weeklyPlanErrorMessage(planQuery.error)}
                onRetry={() => void planQuery.refetch()}
              />
            </DashboardCard>
          ) : (
            <>
              <View style={styles.header}>
                <Text style={styles.eyebrow}>Weekly plan</Text>
                <Text style={styles.title}>
                  {step === 1 ? 'How many days?' : step === 2 ? 'Choose your days' : 'Build each session'}
                </Text>
                <Text style={styles.description}>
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
                  return (
                    <View key={item.step} style={styles.stepItem}>
                      <View style={[styles.stepDot, reached && styles.stepDotActive]}>
                        {step > item.step ? (
                          <Check size={12} color={brand.wine950} strokeWidth={2.4} />
                        ) : (
                          <Text style={[styles.stepNumber, reached && styles.stepNumberActive]}>{item.step}</Text>
                        )}
                      </View>
                      <Text style={[styles.stepLabel, reached && styles.stepLabelActive]}>{item.label}</Text>
                    </View>
                  );
                })}
              </View>

              {staleRefreshFailed ? (
                <Text style={styles.notice}>Could not refresh. Showing your saved plan.</Text>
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
                          style={({ pressed }) => [
                            styles.frequencyChip,
                            selected && styles.frequencyChipActive,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text style={[styles.frequencyValue, selected && styles.frequencyValueActive]}>
                            {frequency}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Text style={styles.hint}>
                    {trainingDays} workout day{trainingDays === 1 ? '' : 's'} · {7 - trainingDays} rest day
                    {7 - trainingDays === 1 ? '' : 's'}
                  </Text>
                  <DashboardActionButton title="Continue" onPress={() => setStep(2)} />
                </View>
              ) : null}

              {step === 2 ? (
                <View style={styles.stack}>
                  <Text style={styles.count}>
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
                          style={({ pressed }) => [
                            styles.dayRow,
                            day.workout && styles.dayRowWorkout,
                            pressed && styles.pressed,
                          ]}
                        >
                          <View style={styles.dayText}>
                            <Text style={styles.dayName}>{weekdayLabel(day.weekday, true)}</Text>
                            {day.workout && day.name ? (
                              <Text style={styles.dayMeta} numberOfLines={1}>
                                {day.name}
                              </Text>
                            ) : kept ? (
                              <Text style={styles.dayMeta}>Kept off the plan</Text>
                            ) : null}
                          </View>
                          <View style={[styles.dayBadge, day.workout ? styles.dayBadgeWorkout : styles.dayBadgeRest]}>
                            <Text style={[styles.dayBadgeText, day.workout && styles.dayBadgeTextWorkout]}>
                              {day.workout ? 'Workout' : 'Rest'}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                  <DashboardActionButton title="Continue" onPress={continueFromSchedule} />
                </View>
              ) : null}

              {step === 3 && activeDay ? (
                <View style={styles.stack}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.dayTabs}
                  >
                    {workoutDays.map((day) => {
                      const selected = day.weekday === activeDay.weekday;
                      return (
                        <Pressable
                          key={day.weekday}
                          accessibilityRole="button"
                          accessibilityLabel={`Edit ${weekdayLabel(day.weekday, true)} workout`}
                          accessibilityState={{ selected }}
                          onPress={() => openDay(day.weekday)}
                          style={({ pressed }) => [
                            styles.dayTab,
                            selected && styles.dayTabActive,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text style={[styles.dayTabLabel, selected && styles.dayTabLabelActive]}>
                            {weekdayLabel(day.weekday)}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[styles.dayTabName, selected && styles.dayTabNameActive]}
                          >
                            {day.name || 'Untitled'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <BuilderNameField
                    value={activeDay.name}
                    onChange={(value) => updateDay(activeDay.weekday, { name: value })}
                    error={null}
                    label="Workout name"
                    placeholder="Lower body"
                  />

                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>Exercises</Text>
                    <Text style={styles.sectionCount}>{activeDay.exercises.length}</Text>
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
                    <DashboardActionButton
                      title="Add exercise"
                      variant="secondary"
                      onPress={() => setEntryOpen(true)}
                      style={styles.addExercise}
                    />
                  )}

                  <View style={styles.saveBlock}>
                    {formError ? (
                      <Text accessibilityLiveRegion="polite" style={styles.error}>
                        {formError}
                      </Text>
                    ) : null}
                    <DashboardActionButton
                      title="Save weekly plan"
                      onPress={submit}
                      loading={saveMutation.isPending}
                      disabled={saveMutation.isPending}
                    />
                    <Text style={styles.saveHint}>
                      Saved routines on rest days stay outside the plan. Nothing is deleted.
                    </Text>
                  </View>
                </View>
              ) : null}

              {step === 3 && !activeDay ? (
                <DashboardCard>
                  <DashboardErrorState
                    message="Choose at least one workout day before building sessions."
                    onRetry={() => setStep(2)}
                  />
                </DashboardCard>
              ) : null}

              {formError && step !== 3 ? (
                <Text accessibilityLiveRegion="polite" style={styles.error}>
                  {formError}
                </Text>
              ) : null}

            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: brand.wine900,
  },
  flex: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
  },
  back: {
    alignSelf: 'flex-start',
    marginTop: spacing.lg,
    marginBottom: spacing.lg,
    padding: spacing.xs,
  },
  pressed: {
    opacity: 0.78,
  },
  header: {
    marginBottom: spacing.xl,
  },
  eyebrow: {
    color: brand.clay,
    fontSize: 12,
    fontWeight: '500',
    marginBottom: spacing.sm,
  },
  title: {
    color: brand.cream100,
    fontSize: 26,
    fontWeight: '500',
    letterSpacing: -0.4,
  },
  description: {
    color: brand.cream300,
    fontSize: 14,
    lineHeight: 21,
    marginTop: spacing.sm,
  },
  stepper: {
    flexDirection: 'row',
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  stepItem: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotActive: {
    backgroundColor: brand.clay,
    borderColor: brand.clay,
  },
  stepNumber: {
    color: brand.cream400,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  stepNumberActive: {
    color: brand.wine950,
    fontWeight: '600',
  },
  stepLabel: {
    color: brand.cream400,
    fontSize: 11,
  },
  stepLabelActive: {
    color: brand.cream100,
  },
  stack: {
    gap: spacing.lg,
  },
  frequencyRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  frequencyChip: {
    flex: 1,
    minHeight: 56,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine800,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frequencyChipActive: {
    backgroundColor: brand.cream100,
    borderColor: brand.cream100,
  },
  frequencyValue: {
    color: brand.cream100,
    fontSize: 20,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  frequencyValueActive: {
    color: brand.wine950,
  },
  hint: {
    color: brand.cream400,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  count: {
    color: brand.cream300,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  dayList: {
    gap: spacing.sm,
  },
  dayRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine800,
  },
  dayRowWorkout: {
    borderColor: brand.hairlineStrong,
  },
  dayText: {
    flex: 1,
  },
  dayName: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '500',
  },
  dayMeta: {
    color: brand.cream400,
    fontSize: 12,
    marginTop: 3,
  },
  dayBadge: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderWidth: 1,
  },
  dayBadgeWorkout: {
    backgroundColor: brand.clay,
    borderColor: brand.clay,
  },
  dayBadgeRest: {
    borderColor: brand.hairline,
  },
  dayBadgeText: {
    color: brand.cream400,
    fontSize: 11,
    fontWeight: '500',
  },
  dayBadgeTextWorkout: {
    color: brand.wine950,
  },
  dayTabs: {
    gap: spacing.sm,
  },
  dayTab: {
    minWidth: 92,
    maxWidth: 132,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine800,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  dayTabActive: {
    borderColor: brand.clay,
    backgroundColor: brand.wine950,
  },
  dayTabLabel: {
    color: brand.cream400,
    fontSize: 11,
    fontWeight: '500',
  },
  dayTabLabelActive: {
    color: brand.clay,
  },
  dayTabName: {
    color: brand.cream300,
    fontSize: 13,
    marginTop: 3,
  },
  dayTabNameActive: {
    color: brand.cream100,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '600',
  },
  sectionCount: {
    color: brand.cream400,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  addExercise: {
    minHeight: 48,
  },
  saveBlock: {
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  saveHint: {
    color: brand.cream400,
    fontSize: 12,
    lineHeight: 18,
  },
  error: {
    color: brand.clay,
    fontSize: 13,
    lineHeight: 19,
  },
  notice: {
    color: brand.cream400,
    fontSize: 12,
    marginBottom: spacing.md,
  },
});
