import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, ChevronRight, ChevronUp, Pencil, Play, Plus, Trash2, X } from 'lucide-react-native';
import type { Exercise, ExerciseDraft } from '../../lib/routines';
import { Button, Divider, Heading, Input, Surface, Text } from '../primitives';
import {
  borderWidths,
  componentSizes,
  hardShadow,
  radii,
  spacing,
  useTheme,
} from '../../theme';

function SmallAction({
  label,
  icon,
  onPress,
  disabled = false,
  destructive = false,
}: {
  label: string;
  icon: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      hitSlop={4}
      style={({ pressed }) => [
        styles.smallAction,
        pressed && styles.pressed,
        disabled && styles.disabled,
        focused && {
          outlineWidth: borderWidths.control,
          outlineOffset: 2,
          outlineStyle: 'solid',
          outlineColor: colors.focusRing,
        },
      ]}
    >
      {icon}
      <Text
        variant="label"
        style={destructive ? { color: colors.stateDangerText } : undefined}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function RoutineCard({
  index,
  name,
  exerciseCount,
  onOpen,
  onEdit,
  onDelete,
  onStart,
  starting = false,
}: {
  index: number;
  name: string;
  exerciseCount?: number;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onStart: () => void;
  starting?: boolean;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Surface style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${name}`}
        onPress={onOpen}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => [
          styles.cardHead,
          pressed && styles.pressed,
          focused && {
            outlineWidth: borderWidths.control,
            outlineOffset: 2,
            outlineStyle: 'solid',
            outlineColor: colors.focusRing,
          },
        ]}
      >
        <View
          style={[
            styles.indexBlock,
            { backgroundColor: colors.accentPrimary, borderColor: colors.borderStrong },
          ]}
        >
          <Text variant="label" style={{ color: colors.onAccentPrimary }}>
            {String(index + 1).padStart(2, '0')}
          </Text>
        </View>
        <View style={styles.cardHeadText}>
          <Heading variant="item">{name}</Heading>
          {exerciseCount !== undefined ? (
            <Text variant="caption" tone="muted">
              {exerciseCount} {exerciseCount === 1 ? 'exercise' : 'exercises'}
            </Text>
          ) : null}
        </View>
        <ChevronRight size={18} color={colors.textMuted} strokeWidth={1.8} />
      </Pressable>
      <Divider />
      <View style={styles.cardActions}>
        <SmallAction
          label="Start"
          icon={<Play size={15} color={colors.textPrimary} strokeWidth={1.8} />}
          onPress={onStart}
          disabled={starting}
        />
        <SmallAction
          label="Edit"
          icon={<Pencil size={15} color={colors.textPrimary} strokeWidth={1.8} />}
          onPress={onEdit}
        />
        <SmallAction
          label="Delete"
          icon={<Trash2 size={15} color={colors.accentSecondary} strokeWidth={1.8} />}
          onPress={onDelete}
          destructive
        />
      </View>
    </Surface>
  );
}

function TargetField({
  label,
  value,
  placeholder,
  keyboardType,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  keyboardType?: 'number-pad' | 'decimal-pad';
  onChange: (value: string) => void;
}) {
  return (
    <Input
      label={label}
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      keyboardType={keyboardType ?? 'default'}
      containerStyle={styles.targetField}
      autoCorrect={false}
    />
  );
}

export function ExerciseRow({
  draft,
  index,
  total,
  onChange,
  onMove,
  onRemove,
}: {
  draft: ExerciseDraft;
  index: number;
  total: number;
  onChange: (patch: Partial<ExerciseDraft>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Surface style={styles.exerciseCard}>
      <View style={styles.exerciseHead}>
        <View style={[styles.positionBlock, { borderColor: colors.borderStrong }]}>
          <Text variant="label">{String(index + 1).padStart(2, '0')}</Text>
        </View>
        <Heading variant="item" style={styles.exerciseName}>
          {draft.name}
        </Heading>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${draft.name}`}
          onPress={onRemove}
          hitSlop={4}
          style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
        >
          <X size={18} color={colors.textSecondary} strokeWidth={1.8} />
        </Pressable>
      </View>
      <View style={styles.targetRow}>
        <TargetField
          label="Sets"
          value={draft.targetSets}
          keyboardType="number-pad"
          placeholder="3"
          onChange={(value) => onChange({ targetSets: value })}
        />
        <TargetField
          label="Reps"
          value={draft.targetReps}
          placeholder="8 or 6-10"
          onChange={(value) => onChange({ targetReps: value })}
        />
        <TargetField
          label="Weight"
          value={draft.targetWeightKg}
          keyboardType="decimal-pad"
          placeholder="kg"
          onChange={(value) => onChange({ targetWeightKg: value })}
        />
      </View>
      <View style={styles.moveRow}>
        <SmallAction
          label="Move up"
          icon={<ChevronUp size={15} color={colors.textPrimary} strokeWidth={1.8} />}
          onPress={() => onMove(-1)}
          disabled={index === 0}
        />
        <SmallAction
          label="Move down"
          icon={<ChevronDown size={15} color={colors.textPrimary} strokeWidth={1.8} />}
          onPress={() => onMove(1)}
          disabled={index === total - 1}
        />
      </View>
    </Surface>
  );
}

export function ExerciseEntry({
  value,
  onChangeValue,
  error,
  matchedExisting,
  suggestions,
  loading,
  onSubmit,
  onCancel,
}: {
  value: string;
  onChangeValue: (value: string) => void;
  error: string | null;
  matchedExisting: boolean;
  suggestions: Exercise[];
  loading: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Surface style={styles.entryCard}>
      <Input
        label="Exercise name"
        accessibilityLabel="Exercise name"
        value={value}
        onChangeText={onChangeValue}
        placeholder="Barbell Squat"
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={onSubmit}
      />
      <Text variant="bodySmall" tone="muted">
        {matchedExisting ? 'Uses an existing exercise' : 'Adds a custom exercise'}
      </Text>
      {error ? (
        <Text accessibilityLiveRegion="polite" variant="bodySmall" style={{ color: colors.stateDangerText }}>
          {error}
        </Text>
      ) : null}
      {suggestions.length > 0 ? (
        <View>
          {suggestions.slice(0, 5).map((exercise, index) => (
            <View key={exercise.id}>
              {index > 0 ? <Divider /> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Use ${exercise.name}`}
                onPress={() => onChangeValue(exercise.name)}
                style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
              >
                <Text variant="body">{exercise.name}</Text>
                <Text variant="caption" tone="muted">
                  {exercise.userId ? 'Yours' : 'Shared'}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {loading ? (
        <ActivityIndicator color={colors.textSecondary} style={styles.suggestionLoading} />
      ) : null}
      <View style={styles.entryActions}>
        <View style={styles.entryButton}>
          <Button title="Add exercise" onPress={onSubmit} fullWidth />
        </View>
        <View style={styles.entryButton}>
          <Button title="Cancel" onPress={onCancel} variant="secondary" fullWidth />
        </View>
      </View>
    </Surface>
  );
}

export function BuilderNameField({
  value,
  onChange,
  error,
  label = 'Routine name',
  placeholder = 'Lower body',
}: {
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  label?: string;
  placeholder?: string;
}) {
  return (
    <Input
      label={label}
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      autoCapitalize="words"
      autoCorrect={false}
      error={error ?? undefined}
    />
  );
}

export function ExerciseSummaryRow({
  position,
  name,
  targets,
  showDivider = true,
}: {
  position: number;
  name: string;
  targets: string;
  showDivider?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.summaryRow,
        showDivider && { borderTopWidth: borderWidths.hairline, borderTopColor: colors.divider },
      ]}
    >
      <Text variant="label" tone="muted" style={styles.summaryPosition}>
        {String(position + 1).padStart(2, '0')}
      </Text>
      <View style={styles.summaryText}>
        <Text variant="item">{name}</Text>
        {targets ? (
          <Text variant="caption" tone="muted">
            {targets}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function RoutineAddButton({
  onPress,
  accessibilityLabel = 'Create routine',
}: {
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.addButton,
        {
          bottom: insets.bottom + 96,
          backgroundColor: colors.accentPrimary,
          borderColor: colors.borderStrong,
        },
        hardShadow('md', colors.shadow),
        focused && {
          outlineWidth: borderWidths.control,
          outlineOffset: 2,
          outlineStyle: 'solid',
          outlineColor: colors.focusRing,
        },
        pressed && styles.pressed,
      ]}
    >
      <Plus size={24} color={colors.onAccentPrimary} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing[3],
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: componentSizes.touchTarget,
  },
  indexBlock: {
    width: 40,
    height: 40,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeadText: {
    flex: 1,
    gap: spacing[1],
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  smallAction: {
    minHeight: componentSizes.touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    paddingHorizontal: spacing[2],
    borderWidth: borderWidths.hairline,
    borderColor: 'transparent',
  },
  pressed: {
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.4,
  },
  exerciseCard: {
    gap: spacing[3],
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  positionBlock: {
    width: 36,
    height: 36,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exerciseName: {
    flex: 1,
  },
  removeButton: {
    width: componentSizes.touchTarget,
    height: componentSizes.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetRow: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  targetField: {
    flex: 1,
  },
  moveRow: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  entryCard: {
    gap: spacing[3],
  },
  suggestion: {
    minHeight: componentSizes.touchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    paddingVertical: spacing[2],
  },
  suggestionLoading: {
    marginVertical: spacing[2],
  },
  entryActions: {
    flexDirection: 'row',
    gap: spacing[2],
    marginTop: spacing[1],
  },
  entryButton: {
    flex: 1,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingVertical: spacing[3],
  },
  summaryPosition: {
    width: 24,
  },
  summaryText: {
    flex: 1,
    gap: spacing[1],
  },
  addButton: {
    position: 'absolute',
    right: spacing[4],
    width: 56,
    height: 56,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
