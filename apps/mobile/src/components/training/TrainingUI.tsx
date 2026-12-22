import type React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { AlertCircle, Inbox } from 'lucide-react-native';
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

export type TrainingUi = React.ReactNode;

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
});
