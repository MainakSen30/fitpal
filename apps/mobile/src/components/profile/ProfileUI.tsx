import type React from 'react';
import { useState } from 'react';
import {
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { ScreenEntrance } from '../ui/ScreenEntrance';
import { Button, Input, Metric, Screen, Surface, Text, type SurfaceShadow } from '../primitives';
import { borderWidths, radii, spacing, useTheme } from '../../theme';
import {
  TrainingEmptyState,
  TrainingErrorState,
  TrainingSkeleton,
} from '../training/TrainingUI';

export function ProfileHeader({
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
      <Text variant="display" accessibilityRole="header">
        {title}
      </Text>
      {description ? (
        <Text variant="body" tone="secondary">
          {description}
        </Text>
      ) : null}
    </View>
  );
}

export function SectionTitle({
  title,
  trailing,
  index,
}: {
  title: string;
  trailing?: React.ReactNode;
  index?: number;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.sectionTitleRow}>
      <View style={styles.sectionTitle}>
        {index !== undefined ? (
          <View style={[styles.sectionIndex, { borderColor: colors.borderStrong }]}>
            <Text variant="label">{String(index).padStart(2, '0')}</Text>
          </View>
        ) : (
          <View style={[styles.sectionRule, { backgroundColor: colors.accentPrimary }]} />
        )}
        <Text variant="subtitle" accessibilityRole="header" style={styles.sectionTitleText}>
          {title}
        </Text>
      </View>
      {trailing}
    </View>
  );
}

export function Avatar({ name, uri }: { name: string; uri?: string | null }) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        accessibilityLabel={`${name}'s profile photo`}
        style={[styles.avatar, { borderColor: colors.borderStrong }]}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={`${name}'s initials`}
      style={[
        styles.avatar,
        {
          borderColor: colors.borderStrong,
          backgroundColor: colors.accentPrimary,
        },
      ]}
    >
      <Text variant="title" style={{ color: colors.onAccentPrimary }}>
        {initials || 'FP'}
      </Text>
    </View>
  );
}

export function ProfileRow({
  label,
  value,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  value?: string | null;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const content = (
    <>
      <View style={styles.rowText}>
        <Text variant="label" tone="muted">
          {label}
        </Text>
        {value ? <Text variant="body">{value}</Text> : null}
      </View>
      {onPress ? (
        <ChevronRight size={18} color={colors.textMuted} strokeWidth={1.8} />
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={[styles.row, { borderBottomColor: colors.divider }]}>{content}</View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.divider },
        pressed && styles.pressed,
        focused && {
          outlineWidth: borderWidths.control,
          outlineOffset: -borderWidths.control,
          outlineStyle: 'solid',
          outlineColor: colors.focusRing,
        },
      ]}
    >
      {content}
    </Pressable>
  );
}

export function ProfileField({
  label,
  value,
  onChangeText,
  error,
  hint,
  keyboardType,
  multiline,
  secureTextEntry,
  unitLabel,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
  hint?: string;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  secureTextEntry?: boolean;
  unitLabel?: string;
}) {
  return (
    <Input
      label={label}
      accessibilityLabel={error ? `${label}. ${error}` : label}
      accessibilityHint={hint}
      value={value}
      onChangeText={onChangeText}
      error={error}
      hint={hint}
      keyboardType={keyboardType}
      multiline={multiline}
      secureTextEntry={secureTextEntry}
      autoCapitalize="none"
      autoCorrect={false}
      rightAccessory={
        unitLabel ? (
          <Text variant="label" tone="muted">
            {unitLabel}
          </Text>
        ) : undefined
      }
      containerStyle={styles.field}
    />
  );
}

export function ChoiceChip({
  label,
  active,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.choiceChip,
        {
          borderColor: colors.borderStrong,
          backgroundColor: active ? colors.accentPrimary : colors.surface1,
        },
        focused && {
          outlineWidth: borderWidths.control,
          outlineOffset: 2,
          outlineStyle: 'solid',
          outlineColor: colors.focusRing,
        },
        pressed && styles.pressed,
      ]}
    >
      <Text variant="label" style={{ color: active ? colors.onAccentPrimary : colors.textSecondary }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function MetricCard({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <Surface
      style={styles.metricCard}
      shadow="none"
      accessible
      accessibilityLabel={`${label}: ${value}. ${note}`}
    >
      <Metric label={label} value={value} size="md" />
      <Text variant="caption" tone="muted">
        {note}
      </Text>
    </Surface>
  );
}

export function FeedbackBanner({
  message,
  tone = 'error',
}: {
  message: string;
  tone?: 'error' | 'success';
}) {
  const { colors } = useTheme();
  return (
    <Surface
      accessible
      accessibilityRole="alert"
      shadow="none"
      style={[
        styles.banner,
        {
          borderLeftWidth: borderWidths.card,
          borderLeftColor: tone === 'success' ? colors.accentPrimary : colors.accentSecondary,
        },
      ]}
    >
      <Text variant="bodySmall" tone={tone === 'success' ? 'primary' : 'secondary'}>
        {message}
      </Text>
    </Surface>
  );
}

export function ProfileActionButton({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Button
      title={title}
      onPress={onPress}
      variant={variant}
      loading={loading}
      disabled={disabled}
      style={style}
      fullWidth
    />
  );
}

export function ProfileScreenShell({
  eyebrow,
  title,
  description,
  onBack,
  loading,
  error,
  emptyMessage,
  emptyActionLabel,
  onEmptyAction,
  onRetry,
  refreshing,
  onRefresh,
  children,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  onBack?: () => void;
  loading?: boolean;
  error?: string | null;
  emptyMessage?: string | null;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  onRetry?: () => void;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const tone = loading ? 'loading' : error ? 'error' : emptyMessage ? 'empty' : null;

  return (
    <Screen
      keyboardAvoiding
      contentContainerStyle={styles.scrollContent}
      scrollViewProps={{
        keyboardDismissMode: 'on-drag',
        refreshControl: onRefresh ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={colors.textSecondary}
            colors={[colors.accentPrimary]}
            progressBackgroundColor={colors.surface1}
          />
        ) : undefined,
      }}
    >
      <ScreenEntrance>
        <ProfileHeader eyebrow={eyebrow} title={title} description={description} onBack={onBack} />
      </ScreenEntrance>
      {tone === 'loading' ? (
        <View style={styles.status}>
          <TrainingSkeleton height={120} label="Loading profile details" />
          <TrainingSkeleton height={72} label="Loading profile details" />
        </View>
      ) : tone === 'error' ? (
        <Surface>
          <TrainingErrorState
            message={error ?? 'Check your connection and try again.'}
            onRetry={onRetry}
          />
        </Surface>
      ) : tone === 'empty' ? (
        <Surface>
          <TrainingEmptyState
            title="Nothing recorded yet"
            description={emptyMessage ?? 'Add the details you want FitPal to keep.'}
            actionLabel={emptyActionLabel}
            onAction={onEmptyAction}
          />
        </Surface>
      ) : (
        <ScreenEntrance delay={80}>{children}</ScreenEntrance>
      )}
    </Screen>
  );
}

export function ProfileCard({
  children,
  style,
  shadow = 'none',
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  shadow?: SurfaceShadow;
}) {
  return (
    <Surface style={style} shadow={shadow}>
      {children}
    </Surface>
  );
}

const styles = StyleSheet.create({
  header: {
    marginTop: spacing[4],
    marginBottom: spacing[6],
    gap: spacing[2],
  },
  backButton: {
    width: 44,
    height: 44,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[4],
  },
  pressed: {
    opacity: 0.7,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    marginBottom: spacing[2],
  },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  sectionIndex: {
    width: 28,
    height: 28,
    borderWidth: borderWidths.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionRule: {
    width: 4,
    height: 18,
  },
  sectionTitleText: {
    flexShrink: 1,
  },
  avatar: {
    width: 64,
    height: 64,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
    borderBottomWidth: borderWidths.hairline,
    paddingVertical: spacing[2],
  },
  rowText: {
    flex: 1,
    gap: spacing[1],
  },
  field: {
    marginBottom: spacing[3],
  },
  choiceChip: {
    minHeight: 44,
    paddingHorizontal: spacing[3],
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    justifyContent: 'center',
  },
  metricCard: {
    flexBasis: '47%',
    flexGrow: 1,
    gap: spacing[2],
    padding: spacing[3],
  },
  banner: {
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[4],
  },
  scrollContent: {
    flexGrow: 1,
  },
  status: {
    gap: spacing[4],
  },
});
