import { useCallback } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import {
  DashboardActionButton,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSkeleton,
  ExerciseSummaryRow,
} from '../../src/components/routines/RoutinesUI';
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
import { brand, spacing } from '../../src/theme/tokens';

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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={detailQuery.isFetching}
            onRefresh={() => void detailQuery.refetch()}
            tintColor={brand.cream300}
          />
        }
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to routines"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <ArrowLeft size={18} color={brand.cream300} strokeWidth={1.6} />
          <Text style={styles.backLabel}>Routines</Text>
        </Pressable>

        {detailQuery.isPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={120} />
            <DashboardSkeleton height={72} />
            <DashboardSkeleton height={72} />
          </View>
        ) : detailQuery.isError && !detail ? (
          <View style={styles.stateCard}>
            <DashboardErrorState
              message={routineErrorMessage(detailQuery.error)}
              onRetry={() => void detailQuery.refetch()}
            />
          </View>
        ) : !detail ? null : (
          <View style={styles.stack}>
            <View style={styles.header}>
              <Text style={styles.title}>{detail.routine.name}</Text>
              <Text style={styles.meta}>
                {exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'}
              </Text>
            </View>

            <View style={styles.actions}>
              <DashboardActionButton
                title="Start workout"
                onPress={() => startMutation.mutate(id)}
                loading={startMutation.isPending}
              />
              <DashboardActionButton
                title="Edit routine"
                variant="secondary"
                onPress={() => router.push({ pathname: '/routine-builder', params: { id } })}
              />
            </View>

            <View style={styles.exerciseList}>
              {exercises.length === 0 ? (
                <View style={styles.stateCard}>
                  <DashboardEmptyState
                    title="No exercises yet"
                    description="Edit this routine to add the exercises you want to repeat."
                    actionLabel="Add exercises"
                    onAction={() => router.push({ pathname: '/routine-builder', params: { id } })}
                  />
                </View>
              ) : (
                exercises.map((exercise, index) => (
                  <ExerciseSummaryRow
                    key={exercise.id}
                    position={index}
                    name={exercise.exercise?.name ?? 'Exercise'}
                    targets={targetSummary(exercise)}
                  />
                ))
              )}
            </View>

            <DashboardActionButton
              title="Delete routine"
              variant="secondary"
              onPress={confirmDelete}
              disabled={deleteMutation.isPending}
            />
          </View>
        )}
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
    paddingBottom: spacing.xl,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    marginBottom: spacing.xl,
    alignSelf: 'flex-start',
  },
  backLabel: {
    color: brand.cream300,
    fontSize: 14,
  },
  pressed: {
    opacity: 0.75,
  },
  stack: {
    gap: spacing.lg,
  },
  header: {
    gap: spacing.sm,
  },
  title: {
    color: brand.cream100,
    fontSize: 26,
    fontWeight: '500',
    letterSpacing: -0.4,
  },
  meta: {
    color: brand.cream400,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    gap: spacing.sm,
  },
  exerciseList: {
    gap: spacing.xs,
  },
  stateCard: {
    backgroundColor: brand.wine800,
    borderWidth: 1,
    borderColor: brand.hairline,
    borderRadius: 20,
    padding: spacing.lg,
  },
});
