import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight, Search } from 'lucide-react-native';
import { Divider, Input, Screen, Surface, Text } from '../../src/components/primitives';
import {
  TrainingEmptyState,
  TrainingErrorState,
  TrainingSkeleton,
} from '../../src/components/training/TrainingUI';
import { LogbookHeader } from '../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../src/lib/weekly-plan';
import {
  fetchLogbookExercises,
  filterExercises,
  logbookErrorMessage,
  logbookKeys,
} from '../../src/lib/logbook';
import { useSessionSnapshot } from '../../src/lib/session';
import { spacing, useTheme } from '../../src/theme';

export default function LogbookExercisesScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const sessionState = useSessionSnapshot();
  const userId = sessionState.user?.id ?? 'anonymous';
  const enabled = sessionState.status === 'authenticated' && userId !== 'anonymous';
  const [timezone] = useState(deviceTimezone);
  const [query, setQuery] = useState('');

  const exercisesQuery = useQuery({
    queryKey: logbookKeys.exercises(userId, timezone),
    queryFn: () => fetchLogbookExercises(timezone),
    enabled,
    staleTime: 30_000,
  });

  const exercises = exercisesQuery.data?.exercises ?? [];
  const filtered = useMemo(() => filterExercises(exercises, query), [exercises, query]);

  return (
    <Screen contentContainerStyle={styles.scrollContent}>
      <LogbookHeader
        eyebrow="Exercise progress"
        title="Every lift has a history."
        description="Choose an exercise to see its sessions, careful comparisons, and trend."
        onBack={() => router.back()}
      />

      <Input
        value={query}
        onChangeText={setQuery}
        placeholder="Search exercises"
        autoCorrect={false}
        accessibilityLabel="Search performed exercises"
        leftAccessory={<Search size={16} color={colors.textMuted} strokeWidth={1.8} />}
        containerStyle={styles.searchField}
      />

      {exercisesQuery.isPending ? (
        <View style={styles.stack}>
          <TrainingSkeleton height={64} label="Loading exercises" />
          <TrainingSkeleton height={64} label="Loading exercises" />
        </View>
      ) : exercisesQuery.isError && exercises.length === 0 ? (
        <Surface>
          <TrainingErrorState
            message={logbookErrorMessage(exercisesQuery.error)}
            onRetry={() => void exercisesQuery.refetch()}
          />
        </Surface>
      ) : exercises.length === 0 ? (
        <Surface>
          <TrainingEmptyState
            title="No performed exercises yet"
            description="Finish a workout and the exercises you trained will appear here."
            actionLabel="Go to workout"
            onAction={() => router.push('/(tabs)/workout')}
          />
        </Surface>
      ) : filtered.length === 0 ? (
        <Surface>
          <Text variant="bodySmall" tone="muted">
            No exercise matches “{query.trim()}”.
          </Text>
        </Surface>
      ) : (
        <Surface padded={false}>
          {filtered.map((exercise, index) => (
            <View key={exercise.id}>
              {index > 0 ? <Divider /> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View history for ${exercise.name}`}
                onPress={() => router.push(`/logbook/exercise/${exercise.id}`)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Text variant="label" tone="muted" style={styles.index}>
                  {String(index + 1).padStart(2, '0')}
                </Text>
                <Text variant="item" style={styles.rowLabel}>
                  {exercise.name}
                </Text>
                <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.8} />
              </Pressable>
            </View>
          ))}
        </Surface>
      )}

      <View style={styles.bottomSpacer} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  searchField: {
    marginBottom: spacing[4],
  },
  stack: {
    gap: spacing[4],
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
  },
  index: {
    width: 24,
  },
  rowLabel: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  bottomSpacer: {
    height: 80,
  },
});
