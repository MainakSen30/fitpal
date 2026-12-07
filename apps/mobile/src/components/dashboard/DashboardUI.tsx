import type React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { UserRound } from 'lucide-react-native';
import { brand, radii, spacing } from '../../theme/tokens';

export function DashboardCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

type ActionButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function DashboardActionButton({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
}: ActionButtonProps) {
  const secondary = variant === 'secondary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.action,
        secondary ? styles.actionSecondary : styles.actionPrimary,
        pressed && !disabled && !loading && styles.actionPressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={secondary ? brand.cream100 : brand.wine950} />
      ) : (
        <Text style={[styles.actionTitle, secondary && styles.actionTitleSecondary]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function DashboardSectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}>
          <Text style={styles.sectionAction}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function DashboardSkeleton({ height = 96 }: { height?: number }) {
  return <View style={[styles.skeleton, { height }]} />;
}

export function DashboardEmptyState({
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
  return (
    <View style={styles.state}>
      <Text style={styles.stateTitle}>{title}</Text>
      <Text style={styles.stateDescription}>{description}</Text>
      {actionLabel && onAction ? (
        <DashboardActionButton title={actionLabel} onPress={onAction} variant="secondary" />
      ) : null}
    </View>
  );
}

export function DashboardErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.state}>
      <Text style={styles.stateTitle}>Section unavailable</Text>
      <Text style={styles.stateDescription}>{message}</Text>
      {onRetry ? (
        <DashboardActionButton title="Try again" onPress={onRetry} variant="secondary" />
      ) : null}
    </View>
  );
}

export function DashboardHeader({
  greeting,
  name,
  onProfile,
}: {
  greeting: string;
  name: string | null;
  onProfile: () => void;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <Text style={styles.headerGreeting}>{greeting}</Text>
        <Text style={styles.headerName}>{name ?? 'Trainee'}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open profile"
        onPress={onProfile}
        style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
      >
        <UserRound size={18} color={brand.cream300} strokeWidth={1.6} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: brand.wine800,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: brand.hairline,
    borderTopColor: brand.hairlineStrong,
    padding: spacing.lg,
  },
  pressed: {
    opacity: 0.88,
  },
  action: {
    minHeight: 48,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  actionPrimary: {
    backgroundColor: brand.cream100,
    borderTopWidth: 1,
    borderTopColor: brand.cream100,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  actionSecondary: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
  },
  actionPressed: {
    opacity: 0.82,
  },
  actionTitle: {
    color: brand.wine950,
    fontSize: 15,
    fontWeight: '600',
  },
  actionTitleSecondary: {
    color: brand.cream100,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '600',
  },
  sectionAction: {
    color: brand.clay,
    fontSize: 13,
    fontWeight: '500',
  },
  skeleton: {
    backgroundColor: brand.wine800,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: brand.divider,
  },
  state: {
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  stateTitle: {
    color: brand.cream100,
    fontSize: 15,
    fontWeight: '500',
  },
  stateDescription: {
    color: brand.cream400,
    fontSize: 13,
    lineHeight: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    marginBottom: spacing.xl,
  },
  headerText: {
    flex: 1,
  },
  headerGreeting: {
    color: brand.cream400,
    fontSize: 13,
  },
  headerName: {
    color: brand.cream100,
    fontSize: 24,
    fontWeight: '500',
    letterSpacing: -0.4,
    marginTop: 4,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
