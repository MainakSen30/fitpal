import { useCallback } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Play, Trash2 } from 'lucide-react-native';
import { Button, Heading, Screen, Surface, Text } from '../../src/components/primitives';
import { ExerciseSummaryRow } from '../../src/components/routines/RoutinesUI';
import {
  TrainingEmptyState,
  TrainingErrorState,
  TrainingSkeleton,
} from '../../src/components/training/TrainingUI';
import { dashboardKeys, startRoutineWorkout } from '../../src/lib/dashboard';
import {
  deleteRoutine,
  fetchRoutine,
  routineErrorMessage,
  routineKeys,
  type RoutineExercise,
} from '../../src/lib/routines';
import { useSessionSnapshot } from '../../src/lib/session';
import { weeklyPlanKeys } from '../../src/lib/weekly-plan';
import { componentSizes, spacing, useTheme } from '../../src/theme';

function targetSummary(exercise: RoutineExercise): string {
  const parts: string[] = [];
  if (exercise.targetSets != null) parts.push(`${exercise.targetSets} sets`);
  if (exercise.targetReps) parts.push(`${exercise.targetReps} reps`);
  if (exercise.targetWeightKg != null) parts.push(`${Number(exercise.targetWeightKg)} kg`);
  return parts.join(' · ');
}

export default function RoutineDetailScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id ?? '';
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = Boolean(id) && sessionState.status === 'authenticated' && userId !== 'anonymous';

  const detailQuery = useQuery({
    queryKey: routineKeys.detail(userId, id),
    queryFn: () => fetchRoutine(id),
    enabled,
    staleTime: 30_000,
  });

  const startMutation = useMutation({
    mutationFn: startRoutineWorkout,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dashboardKeys.workouts(userId) });
      router.push('/(tabs)/workout');
    },
    onError: (error) => Alert.alert('Unable to start workout', routineErrorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteRoutine,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: routineKeys.list(userId) });
      queryClient.invalidateQueries({ queryKey: dashboardKeys.routines(userId) });
      queryClient.invalidateQueries({ queryKey: weeklyPlanKeys.all(userId) });
      router.back();
    },
    onError: (error) => Alert.alert('Unable to delete routine', routineErrorMessage(error)),
  });

  const confirmDelete = useCallback(() => {
    const name = detailQuery.data?.routine.name ?? 'this routine';
    Alert.alert('Delete routine?', `Remove ${name} and its exercise list.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate(id) },
    ]);
  }, [detailQuery.data, deleteMutation, id]);

  const detail = detailQuery.data;
  const exercises = detail?.exercises ?? [];

  return (
    <Screen
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={detailQuery.isFetching}
            onRefresh={() => void detailQuery.refetch()}
            tintColor={colors.textSecondary}
            colors={[colors.accentPrimary]}
            progressBackgroundColor={colors.surface1}
          />
        ),
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to routines"
        onPress={() => router.back()}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
      >
        <ArrowLeft size={18} color={colors.textPrimary} strokeWidth={1.8} />
        <Text variant="label">Routines</Text>
      </Pressable>

      {detailQuery.isPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={120} label="Loading routine" />
          <TrainingSkeleton height={72} label="Loading exercises" />
          <TrainingSkeleton height={72} label="Loading exercises" />
        </View>
      ) : detailQuery.isError && !detail ? (
        <Surface>
          <TrainingErrorState
            message={routineErrorMessage(detailQuery.error)}
            onRetry={() => void detailQuery.refetch()}
          />
        </Surface>
      ) : !detail ? null : (
        <View style={styles.stack}>
          <View style={styles.header}>
            <Text variant="label" tone="muted">
              Routine
            </Text>
            <Heading variant="display">{detail.routine.name}</Heading>
            <Text variant="caption" tone="muted">
              {exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'}
            </Text>
          </View>

          <View style={styles.actions}>
            <Button
              title="Start workout"
              onPress={() => startMutation.mutate(id)}
              loading={startMutation.isPending}
              fullWidth
              icon={<Play size={18} color={colors.onAccentPrimary} strokeWidth={2} />}
            />
            <Button
              title="Edit routine"
              variant="secondary"
              onPress={() => router.push({ pathname: '/routine-builder', params: { id } })}
              fullWidth
            />
          </View>

          <Surface padded={false}>
            {exercises.length === 0 ? (
              <View style={styles.emptyPad}>
                <TrainingEmptyState
                  title="No exercises yet"
                  description="Edit this routine to add the exercises you want to repeat."
                  actionLabel="Add exercises"
                  onAction={() => router.push({ pathname: '/routine-builder', params: { id } })}
                />
              </View>
            ) : (
              exercises.map((exercise, index) => (
                <View key={exercise.id} style={styles.exerciseRow}>
                  <ExerciseSummaryRow
                    position={index}
                    name={exercise.exercise?.name ?? 'Exercise'}
                    targets={targetSummary(exercise)}
                    showDivider={index > 0}
                  />
                </View>
              ))
            )}
          </Surface>

          <Button
            title="Delete routine"
            variant="secondary"
            onPress={confirmDelete}
            disabled={deleteMutation.isPending}
            fullWidth
            icon={<Trash2 size={18} color={colors.accentSecondary} strokeWidth={1.8} />}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    marginTop: spacing[4],
    marginBottom: spacing[6],
    alignSelf: 'flex-start',
    minHeight: componentSizes.touchTarget,
  },
  pressed: {
    opacity: 0.7,
  },
  stack: {
    gap: spacing[5],
  },
  header: {
    gap: spacing[2],
  },
  actions: {
    gap: spacing[3],
  },
  emptyPad: {
    padding: spacing[5],
  },
  exerciseRow: {
    paddingHorizontal: spacing[5],
  },
});
