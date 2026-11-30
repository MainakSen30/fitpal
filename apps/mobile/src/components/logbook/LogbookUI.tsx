import { useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Check, Search, X } from 'lucide-react-native';
import {
  formatShortDate,
  formatVolume,
  formatWeight,
  recordTypeLabel,
  recordValue,
  type ChartSeries,
  type ExerciseListItem,
  type PersonalRecord,
  type WeightUnit,
} from '../../lib/logbook';
import { brand, radii, spacing } from '../../theme/tokens';

export function LogbookHeader({
  eyebrow,
  title,
  description,
  onBack,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  onBack?: () => void;
}) {
  return (
    <View style={styles.header}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBack}
          hitSlop={12}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <ArrowLeft size={20} color={brand.cream100} strokeWidth={1.8} />
        </Pressable>
      ) : null}
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.title}>{title}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}
    </View>
  );
}

export function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statTile}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export function LogbookChip({
  label,
  active,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: Boolean(active) }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{label}</Text>
    </Pressable>
  );
}

export function MiniBarChart({ series, height = 88 }: { series: ChartSeries; height?: number }) {
  const max = Math.max(...series.points.map((point) => point.value), 0);
  return (
    <View>
      {series.points.length === 0 ? (
        <Text style={styles.chartEmpty}>{series.summary}</Text>
      ) : (
        <View
          style={[styles.chart, { height }]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={series.summary}
        >
          {series.points.map((point, index) => {
            const ratio = max > 0 ? point.value / max : 0;
            return (
              <View key={`${point.label}-${index}`} style={styles.chartColumn}>
                <View style={styles.chartBarTrack}>
                  <View
                    accessible
                    accessibilityLabel={`${point.label}: ${point.display}`}
                    style={[
                      styles.chartBar,
                      {
                        height: point.value > 0 ? Math.max(3, ratio * (height - 22)) : 2,
                        opacity: point.value > 0 ? 1 : 0.35,
                      },
                    ]}
                  />
                </View>
                <Text style={styles.chartLabel} numberOfLines={1}>
                  {point.label}
                </Text>
              </View>
            );
          })}
        </View>
      )}
      <Text style={styles.chartSummary}>{series.summary}</Text>
    </View>
  );
}

export function ExerciseFilterModal({
  visible,
  exercises,
  selectedId,
  onSelect,
  onClose,
}: {
  visible: boolean;
  exercises: ExerciseListItem[];
  selectedId: string | undefined;
  onSelect: (id: string | undefined) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? exercises.filter((exercise) => exercise.name.toLowerCase().includes(normalized))
    : exercises;

  const choose = (id: string | undefined) => {
    onSelect(id);
    setQuery('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable
          style={styles.modalBackdrop}
          accessibilityLabel="Close exercise filter"
          onPress={onClose}
        />
        <View style={[styles.modalCard, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Filter by exercise</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              hitSlop={12}
              style={({ pressed }) => [styles.modalClose, pressed && styles.pressed]}
            >
              <X size={18} color={brand.cream300} strokeWidth={1.8} />
            </Pressable>
          </View>

          <View style={styles.searchField}>
            <Search size={16} color={brand.cream400} strokeWidth={1.8} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search exercises"
              placeholderTextColor={brand.cream400}
              autoCorrect={false}
              accessibilityLabel="Search exercises"
              style={styles.searchInput}
            />
          </View>

          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            style={styles.exerciseResults}
            ListHeaderComponent={
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selectedId === undefined }}
                onPress={() => choose(undefined)}
                style={({ pressed }) => [styles.exerciseOption, pressed && styles.pressed]}
              >
                <Text style={styles.exerciseOptionLabel}>All exercises</Text>
                {selectedId === undefined ? (
                  <Check size={18} color={brand.clay} strokeWidth={2} />
                ) : null}
              </Pressable>
            }
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selectedId === item.id }}
                onPress={() => choose(item.id)}
                style={({ pressed }) => [styles.exerciseOption, pressed && styles.pressed]}
              >
                <Text style={styles.exerciseOptionLabel}>{item.name}</Text>
                {selectedId === item.id ? (
                  <Check size={18} color={brand.clay} strokeWidth={2} />
                ) : null}
              </Pressable>
            )}
            ListEmptyComponent={
              <Text style={styles.exerciseEmpty}>No performed exercise matches that search.</Text>
            }
          />
        </View>
      </View>
    </Modal>
  );
}

export function RecordRow({
  record,
  unit,
  timezone,
  onPress,
}: {
  record: PersonalRecord;
  unit: WeightUnit;
  timezone: string;
  onPress?: () => void;
}) {
  const content = (
    <>
      <View style={styles.recordText}>
        <Text style={styles.recordLabel}>{recordTypeLabel(record)}</Text>
        <Text style={styles.recordMeta}>
          {record.exerciseName} · {formatShortDate(record.achievedAt, timezone)}
        </Text>
      </View>
      <Text style={styles.recordValue}>{recordValue(record, unit)}</Text>
    </>
  );

  if (!onPress) return <View style={styles.recordRow}>{content}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${recordTypeLabel(record)} for ${record.exerciseName}: ${recordValue(
        record,
        unit,
      )}. View exercise history.`}
      onPress={onPress}
      style={({ pressed }) => [styles.recordRow, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

export function setSummary(
  reps: number | null,
  weightKg: number | null,
  unit: WeightUnit,
): string {
  if (reps === null && weightKg === null) return 'No reps recorded';
  const repsCopy = reps === null ? 'reps not recorded' : `${reps} ${reps === 1 ? 'rep' : 'reps'}`;
  if (weightKg === null || weightKg <= 0) return repsCopy;
  return `${formatWeight(weightKg, unit)} × ${reps ?? 0}`;
}

export function workoutSetLine(
  setNumber: number,
  reps: number | null,
  weightKg: number | null,
  unit: WeightUnit,
  completed: boolean,
): string {
  const prefix = `${setNumber}.`;
  const value = setSummary(reps, weightKg, unit);
  return `${prefix} ${value}${completed ? '' : ' · not completed'}`;
}

export { formatVolume };

const styles = StyleSheet.create({
  header: {
    marginTop: spacing.md,
    marginBottom: spacing.xl,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  eyebrow: {
    color: brand.clay,
    fontSize: 12,
    fontWeight: '500',
    marginBottom: spacing.sm,
  },
  title: {
    color: brand.cream100,
    fontSize: 28,
    fontWeight: '500',
    letterSpacing: -0.5,
  },
  description: {
    color: brand.cream300,
    fontSize: 14,
    lineHeight: 21,
    marginTop: spacing.sm,
  },
  pressed: {
    opacity: 0.78,
  },
  statTile: {
    flexBasis: '47%',
    flexGrow: 1,
    gap: 4,
  },
  statValue: {
    color: brand.cream100,
    fontSize: 22,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.4,
  },
  statLabel: {
    color: brand.cream400,
    fontSize: 12,
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: brand.hairline,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: brand.cream100,
    borderColor: brand.cream100,
  },
  chipLabel: {
    color: brand.cream300,
    fontSize: 12,
    fontWeight: '500',
  },
  chipLabelActive: {
    color: brand.wine950,
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  chartColumn: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
  },
  chartBarTrack: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
  },
  chartBar: {
    width: '100%',
    borderRadius: 4,
    backgroundColor: brand.clay,
  },
  chartLabel: {
    color: brand.cream400,
    fontSize: 9,
    fontVariant: ['tabular-nums'],
  },
  chartSummary: {
    color: brand.cream400,
    fontSize: 11,
    lineHeight: 17,
    marginTop: spacing.sm,
  },
  chartEmpty: {
    color: brand.cream400,
    fontSize: 13,
    lineHeight: 20,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(10, 2, 5, 0.72)',
  },
  modalCard: {
    backgroundColor: brand.wine900,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    maxHeight: '78%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  modalTitle: {
    color: brand.cream100,
    fontSize: 18,
    fontWeight: '500',
  },
  modalClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: brand.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  searchInput: {
    flex: 1,
    color: brand.cream100,
    fontSize: 14,
    paddingVertical: spacing.sm,
  },
  exerciseResults: {
    marginTop: spacing.xs,
  },
  exerciseOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: brand.divider,
  },
  exerciseOptionLabel: {
    color: brand.cream100,
    fontSize: 15,
  },
  exerciseEmpty: {
    color: brand.cream400,
    fontSize: 13,
    paddingVertical: spacing.lg,
  },
  recordRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
    paddingVertical: spacing.sm,
  },
  recordText: {
    flex: 1,
    gap: 3,
  },
  recordLabel: {
    color: brand.cream100,
    fontSize: 14,
    fontWeight: '500',
  },
  recordMeta: {
    color: brand.cream400,
    fontSize: 12,
  },
  recordValue: {
    color: brand.clay,
    fontSize: 14,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
});
