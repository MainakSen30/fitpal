import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Check, ChevronRight, Search, X } from 'lucide-react-native';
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
import { Divider, Heading, Input, Metric, Surface, Text } from '../primitives';
import {
  borderWidths,
  componentSizes,
  hardShadow,
  radii,
  spacing,
  useTheme,
} from '../../theme';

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
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBack}
          hitSlop={4}
          style={({ pressed }) => [
            styles.backButton,
            { borderColor: colors.borderStrong, backgroundColor: colors.surface1 },
            pressed && styles.pressed,
          ]}
        >
          <ArrowLeft size={20} color={colors.textPrimary} strokeWidth={1.8} />
        </Pressable>
      ) : null}
      <Text variant="label" tone="muted">
        {eyebrow}
      </Text>
      <Heading variant="display">{title}</Heading>
      {description ? (
        <Text variant="body" tone="secondary">
          {description}
        </Text>
      ) : null}
    </View>
  );
}

export function StatTile({ label, value }: { label: string; value: string }) {
  return <Metric label={label} value={value} size="md" style={styles.statTile} />;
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
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: Boolean(active) }}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: colors.borderStrong,
          backgroundColor: active ? colors.accentPrimary : colors.surface1,
        },
        active && hardShadow('sm', colors.shadow),
        focused && [styles.focusRing, { outlineColor: colors.focusRing }],
        pressed && styles.pressed,
      ]}
    >
      <Text
        variant="label"
        style={{ color: active ? colors.onAccentPrimary : colors.textSecondary }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function MiniBarChart({ series, height = 96 }: { series: ChartSeries; height?: number }) {
  const { colors } = useTheme();
  const max = Math.max(...series.points.map((point) => point.value), 0);
  const peakIndex = series.points.reduce(
    (best, point, index) => (point.value > (series.points[best]?.value ?? -1) ? index : best),
    0,
  );

  return (
    <View>
      {series.points.length === 0 ? (
        <Text variant="bodySmall" tone="muted">
          {series.summary}
        </Text>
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
                        height: point.value > 0 ? Math.max(4, ratio * (height - 28)) : 2,
                        opacity: point.value > 0 ? 1 : 0.3,
                        backgroundColor:
                          index === peakIndex && point.value > 0
                            ? colors.accentPrimary
                            : colors.textPrimary,
                        borderColor: colors.borderStrong,
                      },
                    ]}
                  />
                </View>
                <Text variant="caption" tone="muted" numberOfLines={2} style={styles.chartLabel}>
                  {point.label}
                </Text>
              </View>
            );
          })}
        </View>
      )}
      <Text variant="bodySmall" tone="muted" style={styles.chartSummary}>
        {series.summary}
      </Text>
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
  const { colors } = useTheme();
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
          style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}
          accessibilityLabel="Close exercise filter"
          onPress={onClose}
        />
        <Surface
          style={[
            styles.modalCard,
            { paddingBottom: Math.max(insets.bottom, spacing[4]) },
          ]}
        >
          <View style={styles.modalHeader}>
            <Heading variant="subtitle">Filter by exercise</Heading>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              hitSlop={4}
              style={({ pressed }) => [
                styles.modalClose,
                { borderColor: colors.borderStrong },
                pressed && styles.pressed,
              ]}
            >
              <X size={18} color={colors.textPrimary} strokeWidth={1.8} />
            </Pressable>
          </View>

          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="Search exercises"
            autoCorrect={false}
            accessibilityLabel="Search exercises"
            leftAccessory={<Search size={16} color={colors.textMuted} strokeWidth={1.8} />}
            containerStyle={styles.searchField}
          />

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
                <Text variant="body">All exercises</Text>
                {selectedId === undefined ? (
                  <Check size={18} color={colors.accentPrimary} strokeWidth={2.5} />
                ) : null}
              </Pressable>
            }
            renderItem={({ item }) => (
              <View>
                <Divider />
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedId === item.id }}
                  onPress={() => choose(item.id)}
                  style={({ pressed }) => [styles.exerciseOption, pressed && styles.pressed]}
                >
                  <Text variant="body">{item.name}</Text>
                  {selectedId === item.id ? (
                    <Check size={18} color={colors.accentPrimary} strokeWidth={2.5} />
                  ) : null}
                </Pressable>
              </View>
            )}
            ListEmptyComponent={
              <Text variant="bodySmall" tone="muted" style={styles.exerciseEmpty}>
                No performed exercise matches that search.
              </Text>
            }
          />
        </Surface>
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
  const { colors } = useTheme();
  const content = (
    <>
      <View style={styles.recordText}>
        <Text variant="label">{recordTypeLabel(record)}</Text>
        <Text variant="caption" tone="muted">
          {record.exerciseName} · {formatShortDate(record.achievedAt, timezone)}
        </Text>
      </View>
      <Text variant="metricSmall">{recordValue(record, unit)}</Text>
      {onPress ? (
        <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.8} />
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={[styles.recordRow, { borderTopColor: colors.divider }]}>{content}</View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${recordTypeLabel(record)} for ${record.exerciseName}: ${recordValue(
        record,
        unit,
      )}. View exercise history.`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.recordRow,
        { borderTopColor: colors.divider },
        pressed && styles.pressed,
      ]}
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
    marginTop: spacing[4],
    marginBottom: spacing[6],
    gap: spacing[2],
  },
  backButton: {
    width: componentSizes.touchTarget,
    height: componentSizes.touchTarget,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[4],
  },
  pressed: {
    opacity: 0.7,
  },
  statTile: {
    flexBasis: '47%',
    flexGrow: 1,
  },
  chip: {
    minHeight: componentSizes.touchTarget,
    paddingHorizontal: spacing[3],
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    justifyContent: 'center',
  },
  focusRing: {
    outlineWidth: borderWidths.control,
    outlineOffset: 2,
    outlineStyle: 'solid',
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing[1],
  },
  chartColumn: {
    flex: 1,
    alignItems: 'center',
    gap: spacing[1],
  },
  chartBarTrack: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
  },
  chartBar: {
    width: '100%',
    borderRadius: radii.data,
    borderWidth: borderWidths.hairline,
  },
  chartLabel: {
    letterSpacing: 0,
    textAlign: 'center',
  },
  chartSummary: {
    marginTop: spacing[2],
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
  },
  modalCard: {
    borderTopLeftRadius: radii.none,
    borderTopRightRadius: radii.none,
    paddingHorizontal: spacing[5],
    paddingTop: spacing[5],
    maxHeight: '78%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    marginBottom: spacing[4],
  },
  modalClose: {
    width: componentSizes.touchTarget,
    height: componentSizes.touchTarget,
    borderWidth: borderWidths.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchField: {
    marginBottom: spacing[2],
  },
  exerciseResults: {
    marginTop: spacing[1],
  },
  exerciseOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  exerciseEmpty: {
    paddingVertical: spacing[5],
  },
  recordRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    borderTopWidth: borderWidths.hairline,
    paddingVertical: spacing[2],
  },
  recordText: {
    flex: 1,
    gap: spacing[1],
  },
});
