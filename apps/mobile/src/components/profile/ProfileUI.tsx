import type React from 'react';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronRight } from 'lucide-react-native';
import { ScreenEntrance } from '../ui/ScreenEntrance';
import { brand, colors, radii, spacing } from '../../theme/tokens';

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

export function SectionTitle({
  title,
  trailing,
}: {
  title: string;
  trailing?: React.ReactNode;
}) {
  return (
    <View style={styles.sectionTitleRow}>
      <View style={styles.sectionTitle}>
        <View style={styles.sectionRule} />
        <Text style={styles.sectionTitleText}>{title}</Text>
      </View>
      {trailing}
    </View>
  );
}

export function Avatar({ name, uri }: { name: string; uri?: string | null }) {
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
        style={styles.avatar}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <View accessible accessibilityLabel={`${name}'s initials`} style={styles.avatarFallback}>
      <Text style={styles.avatarInitials}>{initials || 'FP'}</Text>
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
  const content = (
    <>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      </View>
      {onPress ? <ChevronRight size={18} color={brand.cream400} strokeWidth={1.8} /> : null}
    </>
  );

  if (!onPress) {
    return <View style={styles.row}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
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
  const inputId = `profile-field-${label.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel} nativeID={inputId}>
        {label}
      </Text>
      <View style={[styles.inputWrap, error ? styles.inputError : null]}>
        <TextInput
          accessibilityLabel={error ? `${label}. ${error}` : label}
          accessibilityLabelledBy={inputId}
          accessibilityHint={hint}
          style={[styles.input, multiline && styles.inputMultiline]}
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          multiline={multiline}
          secureTextEntry={secureTextEntry}
          placeholderTextColor={brand.cream400}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {unitLabel ? <Text style={styles.unitLabel}>{unitLabel}</Text> : null}
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
      {!error && hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.choiceChip, active && styles.choiceChipActive, pressed && styles.pressed]}
    >
      <Text style={[styles.choiceLabel, active && styles.choiceLabelActive]}>{label}</Text>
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
    <View style={styles.metricCard} accessible accessibilityLabel={`${label}: ${value}. ${note}`}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricNote}>{note}</Text>
    </View>
  );
}

export function FeedbackBanner({
  message,
  tone = 'error',
}: {
  message: string;
  tone?: 'error' | 'success';
}) {
  return (
    <View
      accessible
      accessibilityRole="alert"
      style={[styles.banner, tone === 'success' ? styles.bannerSuccess : styles.bannerError]}
    >
      <Text style={[styles.bannerText, tone === 'success' ? styles.bannerTextSuccess : styles.bannerTextError]}>
        {message}
      </Text>
    </View>
  );
}

export function ProfileActionButton({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  loading?: boolean;
  disabled?: boolean;
}) {
  const secondary = variant === 'secondary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.action,
        secondary ? styles.actionSecondary : styles.actionPrimary,
        pressed && !disabled && !loading && styles.pressed,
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

export function ProfileStatus({
  tone,
  message,
  onRetry,
  actionLabel,
  onAction,
}: {
  tone: 'loading' | 'error' | 'empty';
  message?: string;
  onRetry?: () => void;
  actionLabel?: string;
  onAction?: () => void;
}) {
  if (tone === 'loading') {
    return (
      <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading profile details" style={styles.status}>
        <ActivityIndicator color={brand.clay} />
        <Text style={styles.statusText}>Reading your saved details…</Text>
        <View style={styles.skeletonLine} />
        <View style={[styles.skeletonLine, styles.skeletonShort]} />
      </View>
    );
  }

  const isError = tone === 'error';
  return (
    <View accessible accessibilityRole="alert" style={styles.status}>
      <Text style={styles.statusTitle}>{isError ? 'Could not load this section' : 'Nothing recorded yet'}</Text>
      <Text style={styles.statusText}>
        {message ?? (isError ? 'Check your connection and try again.' : 'Add the details you want FitPal to keep.')}
      </Text>
      {isError && onRetry ? (
        <ProfileActionButton title="Try again" variant="secondary" onPress={onRetry} />
      ) : null}
      {!isError && actionLabel && onAction ? (
        <ProfileActionButton title={actionLabel} variant="secondary" onPress={onAction} />
      ) : null}
    </View>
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
  const insets = useSafeAreaInsets();
  const tone = loading ? 'loading' : error ? 'error' : emptyMessage ? 'empty' : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 96 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={Boolean(refreshing)}
                onRefresh={onRefresh}
                tintColor={brand.cream300}
              />
            ) : undefined
          }
        >
          <ScreenEntrance>
            <ProfileHeader eyebrow={eyebrow} title={title} description={description} onBack={onBack} />
          </ScreenEntrance>
          {tone ? (
            <ProfileStatus
              tone={tone}
              message={error ?? emptyMessage ?? undefined}
              onRetry={onRetry}
              actionLabel={emptyActionLabel}
              onAction={onEmptyAction}
            />
          ) : (
            <ScreenEntrance delay={80}>{children}</ScreenEntrance>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function ProfileCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  header: { marginTop: spacing.md, marginBottom: spacing.xl },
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
  eyebrow: { color: brand.clay, fontSize: 12, fontWeight: '500', marginBottom: spacing.sm },
  title: { color: brand.cream100, fontSize: 28, fontWeight: '500', letterSpacing: -0.5 },
  description: { color: brand.cream300, fontSize: 14, lineHeight: 21, marginTop: spacing.sm },
  pressed: { opacity: 0.78 },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sectionRule: { width: 4, height: 16, borderRadius: 2, backgroundColor: brand.clay },
  sectionTitleText: { color: brand.cream100, fontSize: 16, fontWeight: '500' },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
  },
  avatarFallback: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
    backgroundColor: brand.wine800,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: { color: brand.cream100, fontSize: 22, fontWeight: '500', fontVariant: ['tabular-nums'] },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: brand.divider,
  },
  rowText: { flex: 1, gap: 4 },
  rowLabel: { color: brand.cream100, fontSize: 15, fontWeight: '500' },
  rowValue: { color: brand.cream400, fontSize: 13, lineHeight: 19 },
  field: { gap: spacing.sm, marginBottom: spacing.md },
  fieldLabel: { color: brand.cream200, fontSize: 13, fontWeight: '500' },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine800,
    paddingHorizontal: spacing.md,
  },
  inputError: { borderColor: colors.error },
  input: {
    flex: 1,
    color: brand.cream100,
    fontSize: 15,
    paddingVertical: spacing.sm,
    fontVariant: ['tabular-nums'],
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  unitLabel: { color: brand.cream400, fontSize: 13, marginLeft: spacing.sm },
  fieldError: { color: colors.error, fontSize: 12, lineHeight: 18 },
  fieldHint: { color: brand.cream400, fontSize: 12, lineHeight: 18 },
  choiceChip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: brand.hairline,
    justifyContent: 'center',
  },
  choiceChipActive: { backgroundColor: brand.clay, borderColor: brand.clay },
  choiceLabel: { color: brand.cream300, fontSize: 13, fontWeight: '500' },
  choiceLabelActive: { color: brand.wine950 },
  metricCard: {
    flexBasis: '47%',
    flexGrow: 1,
    gap: 4,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine800,
  },
  metricLabel: { color: brand.cream400, fontSize: 12 },
  metricValue: {
    color: brand.cream100,
    fontSize: 24,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  metricNote: { color: brand.cream400, fontSize: 11, lineHeight: 16 },
  banner: { borderRadius: radii.sm, borderWidth: 1, padding: spacing.md, marginBottom: spacing.md },
  bannerError: { borderColor: colors.error, backgroundColor: 'rgba(239, 68, 68, 0.08)' },
  bannerSuccess: { borderColor: brand.clay, backgroundColor: 'rgba(201, 121, 90, 0.10)' },
  bannerText: { fontSize: 13, lineHeight: 19 },
  bannerTextError: { color: colors.error },
  bannerTextSuccess: { color: brand.cream100 },
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine900,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  safe: { flex: 1, backgroundColor: brand.wine950 },
  flex: { flex: 1 },
  scroll: { backgroundColor: brand.wine950 },
  scrollContent: { flexGrow: 1, paddingHorizontal: spacing.lg },
  status: {
    gap: spacing.sm,
    alignItems: 'flex-start',
    padding: spacing.lg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    backgroundColor: brand.wine900,
  },
  statusTitle: { color: brand.cream100, fontSize: 16, fontWeight: '500' },
  statusText: { color: brand.cream300, fontSize: 13, lineHeight: 19 },
  skeletonLine: {
    width: '100%',
    height: 12,
    borderRadius: radii.pill,
    backgroundColor: brand.wine800,
  },
  skeletonShort: { width: '60%' },
  action: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  actionPrimary: { backgroundColor: brand.clay, borderColor: brand.clay },
  actionSecondary: { backgroundColor: 'transparent', borderColor: brand.hairlineStrong },
  actionTitle: { color: brand.wine950, fontSize: 15, fontWeight: '600' },
  actionTitleSecondary: { color: brand.cream100 },
});
