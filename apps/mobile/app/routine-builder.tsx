import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import {
  BuilderNameField,
  ExerciseEntry,
  ExerciseRow,
} from '../src/components/routines/RoutinesUI';
import { Badge, Button, Heading, Screen, Surface, Text } from '../src/components/primitives';
import {
  TrainingErrorState,
  TrainingSkeleton,
} from '../src/components/training/TrainingUI';
import { dashboardKeys } from '../src/lib/dashboard';
import {
  addRoutineExercise,
  createRoutine,
  deleteRoutineExercise,
  exerciseNameError,
  exercisesEqual,
  hasDuplicateExercise,
  normalizeExerciseName,
  normalizeRoutineName,
  parseTargets,
  routineDetailQueryConfig,
  routineErrorMessage,
  routineKeys,
  routineNameError,
  routineSearchQueryConfig,
  toDraftExercises,
  updateRoutineName,
  type ExerciseDraft,
} from '../src/lib/routines';
import { useSessionSnapshot } from '../src/lib/session';
import { weeklyPlanKeys } from '../src/lib/weekly-plan';
import { componentSizes, spacing, useTheme } from '../src/theme';

export default function RoutineBuilderScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const editingId = Array.isArray(params.id) ? params.id[0] : params.id;
  const sessionState = useSessionSnapshot();
  const { userId, queryOptions: detailQueryOptions } = routineDetailQueryConfig(
    sessionState,
    editingId,
  );

  const detailQuery = useQuery(detailQueryOptions);

  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [drafts, setDrafts] = useState<ExerciseDraft[]>([]);
  const initialized = useRef<string | null>(null);

  useEffect(() => {
    const key = userId && editingId ? `${userId}:${editingId}` : null;
    if (!key || !detailQuery.data || initialized.current === key) return;
    setName(detailQuery.data.routine.name);
    setNameTouched(true);
    setDrafts(toDraftExercises(detailQuery.data.exercises));
    initialized.current = key;
  }, [userId, editingId, detailQuery.data]);

  const [entryOpen, setEntryOpen] = useState(false);
  const [exerciseName, setExerciseName] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [entryError, setEntryError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(exerciseName.trim()), 250);
    return () => clearTimeout(timer);
  }, [exerciseName]);

  const { queryOptions: searchQueryOptions } = routineSearchQueryConfig(
    sessionState,
    entryOpen,
    searchTerm,
  );
  const searchQuery = useQuery(searchQueryOptions);
  const suggestions = searchTerm.length >= 2 ? searchQuery.data ?? [] : [];
  const matchedExisting = suggestions.some(
    (exercise) => normalizeExerciseName(exercise.name) === normalizeExerciseName(exerciseName),
  );

  const addExercise = useCallback(
    (rawName: string) => {
      const error = exerciseNameError(rawName);
      if (error) {
        setEntryError(error);
        return;
      }
      if (hasDuplicateExercise(drafts, rawName)) {
        setEntryError('That exercise is already in this routine');
        return;
      }
      const clean = rawName.trim();
      setDrafts((current) => [
        ...current,
        {
          key: `new-${Date.now()}-${current.length}`,
          name: clean,
          position: current.length,
          targetSets: '',
          targetReps: '',
          targetWeightKg: '',
        },
      ]);
      setExerciseName('');
      setSearchTerm('');
      setEntryError(null);
      setEntryOpen(false);
    },
    [drafts],
  );

  const updateDraft = (key: string, patch: Partial<ExerciseDraft>) => {
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  };

  const moveDraft = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0) return;
    setDrafts((current) => {
      if (target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((draft, position) => ({ ...draft, position }));
    });
  };

  const removeDraft = (key: string) => {
    setDrafts((current) =>
      current
        .filter((draft) => draft.key !== key)
        .map((draft, position) => ({ ...draft, position })),
    );
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const cleanName = normalizeRoutineName(name);
      const parsed = drafts.map((draft) => ({ draft, parsed: parseTargets(draft) }));
      const targetError = parsed.find((item) => item.parsed.error)?.parsed.error;
      if (targetError) throw new Error(targetError);

      let routineId = editingId;
      if (!routineId) {
        const created = await createRoutine(cleanName);
        routineId = created.id;
      } else if (detailQuery.data && detailQuery.data.routine.name !== cleanName) {
        await updateRoutineName(routineId, cleanName);
      }

      // No endpoint edits an existing exercise's targets, so a changed list is
      // rebuilt in order: delete the old rows, then re-add with final targets.
      if (editingId && detailQuery.data && !exercisesEqual(detailQuery.data.exercises, drafts)) {
        for (const existing of detailQuery.data.exercises) {
          await deleteRoutineExercise(routineId as string, existing.id);
        }
      }

      for (let index = 0; index < parsed.length; index += 1) {
        const { draft, parsed: targets } = parsed[index];
        await addRoutineExercise(routineId as string, {
          exerciseName: draft.name,
          position: index,
          ...targets.value,
        });
      }

      return routineId as string;
    },
    onSuccess: async (routineId) => {
      if (userId) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: routineKeys.list(userId) }),
          queryClient.invalidateQueries({ queryKey: routineKeys.detail(userId, routineId) }),
          queryClient.invalidateQueries({ queryKey: dashboardKeys.routines(userId) }),
          queryClient.invalidateQueries({ queryKey: dashboardKeys.workouts(userId) }),
          queryClient.invalidateQueries({ queryKey: weeklyPlanKeys.all(userId) }),
        ]);
      }
      router.back();
    },
    onError: (error) => {
      const message = routineErrorMessage(error);
      setFormError(error instanceof Error && !(error as { response?: unknown }).response ? error.message : message);
    },
  });

  const submit = () => {
    const error = routineNameError(name);
    if (error) {
      setFormError(error);
      return;
    }
    if (!userId) return;
    if (editingId && (detailQuery.isPending || !detailQuery.data)) return;
    setFormError(null);
    saveMutation.mutate();
  };

  const isEditing = Boolean(editingId);

  return (
    <Screen
      keyboardAvoiding
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{
        keyboardDismissMode: 'on-drag',
        refreshControl: (
          <RefreshControl
            refreshing={detailQuery.isFetching && isEditing}
            onRefresh={() => {
              if (isEditing && userId) void detailQuery.refetch();
            }}
            tintColor={colors.textSecondary}
            colors={[colors.accentPrimary]}
            progressBackgroundColor={colors.surface1}
          />
        ),
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => router.back()}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <ArrowLeft size={20} color={colors.textPrimary} strokeWidth={1.8} />
      </Pressable>

      <View style={styles.header}>
        <Text variant="label" tone="muted">
          Routines
        </Text>
        <Heading variant="display">{isEditing ? 'Edit routine' : 'New routine'}</Heading>
        <Text variant="body" tone="secondary">
          Add exercises, set targets, then move them into the order you train.
        </Text>
      </View>

      {isEditing && detailQuery.isPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={92} label="Loading routine" />
          <TrainingSkeleton height={120} label="Loading exercises" />
        </View>
      ) : isEditing && detailQuery.isError && !detailQuery.data ? (
        <Surface>
          <TrainingErrorState
            message={routineErrorMessage(detailQuery.error)}
            onRetry={() => {
              if (userId) void detailQuery.refetch();
            }}
          />
        </Surface>
      ) : (
        <View style={styles.stack}>
          <BuilderNameField
            value={name}
            onChange={(value) => {
              setName(value);
              setNameTouched(true);
            }}
            error={nameTouched ? routineNameError(name) : null}
          />

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Heading variant="subtitle">Exercises</Heading>
              <Badge label={String(drafts.length)} tone="neutral" />
            </View>

            {drafts.map((draft, index) => (
              <ExerciseRow
                key={draft.key}
                draft={draft}
                index={index}
                total={drafts.length}
                onChange={(patch) => updateDraft(draft.key, patch)}
                onMove={(direction) => moveDraft(index, direction)}
                onRemove={() => removeDraft(draft.key)}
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
                onCancel={() => {
                  setEntryOpen(false);
                  setExerciseName('');
                  setSearchTerm('');
                  setEntryError(null);
                }}
              />
            ) : (
              <Button
                title="Add exercise"
                variant="secondary"
                onPress={() => setEntryOpen(true)}
                fullWidth
              />
            )}
          </View>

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
            title={isEditing ? 'Save routine' : 'Create routine'}
            onPress={submit}
            loading={saveMutation.isPending}
            disabled={saveMutation.isPending}
            fullWidth
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    paddingBottom: spacing[8],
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
    marginBottom: spacing[6],
    gap: spacing[2],
  },
  stack: {
    gap: spacing[5],
  },
  section: {
    gap: spacing[3],
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
});
