import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronRight, Search } from 'lucide-react-native';
import {
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSkeleton,
} from '../../src/components/dashboard/DashboardUI';
import { LogbookHeader } from '../../src/components/logbook/LogbookUI';
import { deviceTimezone } from '../../src/lib/weekly-plan';
import {
  fetchLogbookExercises,
  filterExercises,
  logbookErrorMessage,
  logbookKeys,
} from '../../src/lib/logbook';
import { useSessionSnapshot } from '../../src/lib/session';
import { brand, radii, spacing } from '../../src/theme/tokens';

export default function LogbookExercisesScreen() {
  const router = useRouter();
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
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <LogbookHeader
          eyebrow="Exercise progress"
          title="Every lift has a history."
          description="Choose an exercise to see its sessions, careful comparisons, and trend."
          onBack={() => router.back()}
        />

        <View style={styles.searchField}>
          <Search size={16} color={brand.cream400} strokeWidth={1.8} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search exercises"
            placeholderTextColor={brand.cream400}
            autoCorrect={false}
            accessibilityLabel="Search performed exercises"
            style={styles.searchInput}
          />
        </View>

        {exercisesQuery.isPending ? (
          <View style={styles.stack}>
            <DashboardSkeleton height={64} />
            <DashboardSkeleton height={64} />
          </View>
        ) : exercisesQuery.isError && exercises.length === 0 ? (
          <DashboardCard>
            <DashboardErrorState
              message={logbookErrorMessage(exercisesQuery.error)}
              onRetry={() => void exercisesQuery.refetch()}
            />
          </DashboardCard>
        ) : exercises.length === 0 ? (
          <DashboardCard>
            <DashboardEmptyState
              title="No performed exercises yet"
              description="Finish a workout and the exercises you trained will appear here."
              actionLabel="Go to workout"
              onAction={() => router.push('/(tabs)/workout')}
            />
          </DashboardCard>
        ) : filtered.length === 0 ? (
          <DashboardCard>
            <Text style={styles.emptyText}>No exercise matches “{query.trim()}”.</Text>
          </DashboardCard>
        ) : (
          <DashboardCard style={styles.listCard}>
            {filtered.map((exercise) => (
              <Pressable
                key={exercise.id}
                accessibilityRole="button"
                accessibilityLabel={`View history for ${exercise.name}`}
                onPress={() => router.push(`/logbook/exercise/${exercise.id}`)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Text style={styles.rowLabel}>{exercise.name}</Text>
                <ChevronRight size={16} color={brand.cream400} strokeWidth={1.8} />
              </Pressable>
            ))}
          </DashboardCard>
        )}

        <View style={styles.bottomSpacer} />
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
  },
  stack: {
    gap: spacing.md,
  },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  searchInput: {
    flex: 1,
    color: brand.cream100,
    fontSize: 14,
    paddingVertical: spacing.sm,
  },
  listCard: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  rowLabel: {
    flex: 1,
    color: brand.cream100,
    fontSize: 15,
  },
  pressed: {
    opacity: 0.78,
  },
  emptyText: {
    color: brand.cream400,
    fontSize: 13,
    lineHeight: 20,
  },
  bottomSpacer: {
    height: 80,
  },
});
