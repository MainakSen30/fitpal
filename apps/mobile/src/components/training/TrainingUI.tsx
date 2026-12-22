import { useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { AlertCircle, ArrowLeft, Inbox } from 'lucide-react-native';
import { Button, Heading, Surface, Text } from '../primitives';
import { borderWidths, radii, spacing, useTheme } from '../../theme';

/** Section title with an optional quiet text action. */
export function SectionHeading({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeading}>
      <Heading variant="subtitle">{title}</Heading>
      {actionLabel && onAction ? (
        <Button title={actionLabel} variant="secondary" size="sm" onPress={onAction} />
      ) : null}
    </View>
  );
}

/** Static placeholder block; no shimmer or looping motion. */
export function TrainingSkeleton({
  height = 96,
  label = 'Loading',
  style,
}: {
  height?: number;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Surface
      tone="surface2"
      shadow="none"
      padded={false}
      accessible
      accessibilityLabel={label}
      style={[styles.skeleton, { height }, style]}
    />
  );
}

export function TrainingErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.state}>
      <View style={styles.stateHead}>
        <AlertCircle size={18} color={colors.accentSecondary} strokeWidth={1.8} />
        <Heading variant="item">Section unavailable</Heading>
      </View>
      <Text variant="bodySmall" tone="secondary">
        {message}
      </Text>
      {onRetry ? (
        <Button title="Try again" variant="secondary" size="sm" onPress={onRetry} />
      ) : null}
    </View>
  );
}

export function TrainingEmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.state}>
      <View style={styles.stateHead}>
        <Inbox size={18} color={colors.textMuted} strokeWidth={1.8} />
        <Heading variant="item">{title}</Heading>
      </View>
      <Text variant="bodySmall" tone="secondary">
        {description}
      </Text>
      {actionLabel && onAction ? (
        <Button title={actionLabel} variant="secondary" size="sm" onPress={onAction} />
      ) : null}
    </View>
  );
}

/** Bordered inline notice for stale data, rejections or offline hints. */
export function TrainingNotice({
  title,
  message,
  tone = 'danger',
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  tone?: 'danger' | 'info' | 'neutral';
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();
  const accent =
    tone === 'danger' ? colors.accentSecondary : tone === 'info' ? colors.accentTertiary : colors.textMuted;
  return (
    <Surface
      tone="surface1"
      shadow="none"
      style={[styles.notice, { borderLeftWidth: borderWidths.card, borderLeftColor: accent }]}
    >
      <Text variant="label" tone="primary">
        {title}
      </Text>
      <Text variant="bodySmall" tone="secondary">
        {message}
      </Text>
      {actionLabel && onAction ? (
        <Button title={actionLabel} variant="secondary" size="sm" onPress={onAction} />
      ) : null}
    </Surface>
  );
}

/** Shared square back control used on stacked training screens. */
export function BackButton({
  onPress,
  label,
  accessibilityLabel,
}: {
  onPress: () => void;
  label?: string;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (label ? `Back to ${label}` : 'Back')}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.backButton,
        {
          borderColor: colors.borderStrong,
          backgroundColor: colors.surface1,
          alignSelf: 'flex-start',
          width: label ? undefined : 44,
        },
        focused && [styles.focusRing, { outlineColor: colors.focusRing }],
        pressed && styles.backPressed,
      ]}
    >
      <ArrowLeft size={20} color={colors.textPrimary} strokeWidth={1.8} />
      {label ? (
        <Text variant="label" tone="secondary">
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export type TrainingUi = ReactNode;

const styles = StyleSheet.create({
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  skeleton: {
    width: '100%',
    borderRadius: radii.none,
  },
  state: {
    gap: spacing[3],
    alignItems: 'flex-start',
  },
  stateHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  notice: {
    gap: spacing[2],
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[4],
  },
  backButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[2],
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
  },
  focusRing: {
    outlineWidth: borderWidths.control,
    outlineOffset: 2,
    outlineStyle: 'solid',
  },
  backPressed: {
    opacity: 0.7,
  },
});
