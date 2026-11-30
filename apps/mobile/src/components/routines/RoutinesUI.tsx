import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, ChevronUp, Pencil, Play, Plus, Trash2, X } from 'lucide-react-native';
import type { Exercise, ExerciseDraft } from '../../lib/routines';
import { brand, radii, spacing } from '../../theme/tokens';
import {
  DashboardActionButton,
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSkeleton,
  DashboardSectionHeader,
} from '../dashboard/DashboardUI';

export {
  DashboardActionButton,
  DashboardCard,
  DashboardEmptyState,
  DashboardErrorState,
  DashboardSkeleton,
  DashboardSectionHeader,
};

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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.smallAction, pressed && styles.pressed, disabled && styles.disabled]}
    >
      {icon}
      <Text style={[styles.smallActionLabel, destructive && styles.destructive]}>{label}</Text>
    </Pressable>
  );
}

export function RoutineCard({
  name,
  exerciseCount,
  onOpen,
  onEdit,
  onDelete,
  onStart,
  starting = false,
}: {
  name: string;
  exerciseCount?: number;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onStart: () => void;
  starting?: boolean;
}) {
  return (
    <DashboardCard style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${name}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.cardHead, pressed && styles.pressed]}
      >
        <Text style={styles.cardTitle}>{name}</Text>
        {exerciseCount !== undefined ? (
          <Text style={styles.cardMeta}>
            {exerciseCount} {exerciseCount === 1 ? 'exercise' : 'exercises'}
          </Text>
        ) : null}
      </Pressable>
      <View style={styles.cardActions}>
        <SmallAction label="Start" icon={<Play size={15} color={brand.cream100} strokeWidth={1.6} />} onPress={onStart} disabled={starting} />
        <SmallAction label="Edit" icon={<Pencil size={15} color={brand.cream200} strokeWidth={1.6} />} onPress={onEdit} />
        <SmallAction label="Delete" icon={<Trash2 size={15} color={brand.clay} strokeWidth={1.6} />} onPress={onDelete} destructive />
      </View>
    </DashboardCard>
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
    <View style={styles.targetField}>
      <Text style={styles.targetLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={brand.cream400}
        keyboardType={keyboardType ?? 'default'}
        style={styles.input}
      />
    </View>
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
  return (
    <DashboardCard style={styles.exerciseCard}>
      <View style={styles.exerciseHead}>
        <Text style={styles.position}>{String(index + 1).padStart(2, '0')}</Text>
        <Text style={styles.exerciseName}>{draft.name}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${draft.name}`}
          onPress={onRemove}
          hitSlop={8}
          style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
        >
          <X size={16} color={brand.cream300} strokeWidth={1.6} />
        </Pressable>
      </View>
      <View style={styles.targetRow}>
        <TargetField label="Sets" value={draft.targetSets} keyboardType="number-pad" placeholder="3" onChange={(value) => onChange({ targetSets: value })} />
        <TargetField label="Reps" value={draft.targetReps} placeholder="8 or 6-10" onChange={(value) => onChange({ targetReps: value })} />
        <TargetField label="Weight" value={draft.targetWeightKg} keyboardType="decimal-pad" placeholder="kg" onChange={(value) => onChange({ targetWeightKg: value })} />
      </View>
      <View style={styles.moveRow}>
        <SmallAction label="Move up" icon={<ChevronUp size={15} color={brand.cream200} strokeWidth={1.6} />} onPress={() => onMove(-1)} disabled={index === 0} />
        <SmallAction label="Move down" icon={<ChevronDown size={15} color={brand.cream200} strokeWidth={1.6} />} onPress={() => onMove(1)} disabled={index === total - 1} />
      </View>
    </DashboardCard>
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
  return (
    <DashboardCard style={styles.entryCard}>
      <Text style={styles.entryLabel}>Exercise name</Text>
      <TextInput
        accessibilityLabel="Exercise name"
        value={value}
        onChangeText={onChangeValue}
        placeholder="Barbell Squat"
        placeholderTextColor={brand.cream400}
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="done"
        style={styles.inputLarge}
      />
      <Text style={styles.entryHint}>
        {matchedExisting ? 'Uses an existing exercise' : 'Adds a custom exercise'}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          {suggestions.slice(0, 5).map((exercise) => (
            <Pressable
              key={exercise.id}
              accessibilityRole="button"
              accessibilityLabel={`Use ${exercise.name}`}
              onPress={() => onChangeValue(exercise.name)}
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
            >
              <Text style={styles.suggestionName}>{exercise.name}</Text>
              <Text style={styles.suggestionKind}>{exercise.userId ? 'Your exercise' : 'Shared'}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {loading ? <ActivityIndicator color={brand.clay} style={styles.suggestionLoading} /> : null}
      <View style={styles.entryActions}>
        <DashboardActionButton title="Add exercise" onPress={onSubmit} style={styles.entryButton} />
        <DashboardActionButton title="Cancel" onPress={onCancel} variant="secondary" style={styles.entryButton} />
      </View>
    </DashboardCard>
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
    <View>
      <Text style={styles.entryLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={brand.cream400}
        autoCapitalize="words"
        autoCorrect={false}
        style={styles.inputLarge}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function ExerciseSummaryRow({ position, name, targets }: { position: number; name: string; targets: string }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.position}>{String(position + 1).padStart(2, '0')}</Text>
      <View style={styles.summaryText}>
        <Text style={styles.exerciseName}>{name}</Text>
        {targets ? <Text style={styles.cardMeta}>{targets}</Text> : null}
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.addButton,
        { bottom: insets.bottom + 96 },
        pressed && styles.pressed,
      ]}
    >
      <Plus size={26} color={brand.wine950} strokeWidth={1.8} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  cardTitle: {
    flex: 1,
    color: brand.cream100,
    fontSize: 16,
    fontWeight: '500',
  },
  cardMeta: {
    color: brand.cream400,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  cardActions: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: brand.divider,
  },
  smallAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  smallActionLabel: {
    color: brand.cream200,
    fontSize: 12,
  },
  destructive: {
    color: brand.clay,
  },
  pressed: {
    opacity: 0.78,
  },
  disabled: {
    opacity: 0.35,
  },
  exerciseCard: {
    gap: spacing.md,
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  position: {
    color: brand.clay,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    minWidth: 24,
  },
  exerciseName: {
    flex: 1,
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '500',
  },
  removeButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  targetField: {
    flex: 1,
    gap: spacing.xs,
  },
  targetLabel: {
    color: brand.cream400,
    fontSize: 11,
  },
  input: {
    minHeight: 40,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine950,
    color: brand.cream100,
    paddingHorizontal: spacing.sm,
    fontSize: 14,
  },
  inputLarge: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine950,
    color: brand.cream100,
    paddingHorizontal: spacing.md,
    fontSize: 15,
  },
  moveRow: {
    flexDirection: 'row',
    gap: spacing.lg,
  },
  entryCard: {
    gap: spacing.sm,
  },
  entryLabel: {
    color: brand.cream200,
    fontSize: 13,
    fontWeight: '500',
  },
  entryHint: {
    color: brand.cream400,
    fontSize: 12,
  },
  error: {
    color: brand.clay,
    fontSize: 12,
  },
  suggestions: {
    gap: spacing.xs,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: brand.divider,
  },
  suggestionName: {
    color: brand.cream100,
    fontSize: 14,
  },
  suggestionKind: {
    color: brand.cream400,
    fontSize: 11,
  },
  suggestionLoading: {
    marginVertical: spacing.sm,
  },
  entryActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  entryButton: {
    flex: 1,
    minHeight: 44,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: brand.divider,
  },
  summaryText: {
    flex: 1,
    gap: spacing.xs,
  },
  addButton: {
    position: 'absolute',
    right: spacing.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: brand.cream100,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
});
