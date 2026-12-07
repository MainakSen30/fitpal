import type React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Pause, Play, RotateCcw, SkipForward, TimerReset } from 'lucide-react-native';
import {
  REST_TIMER_ADJUSTMENT_SECONDS,
  REST_TIMER_DEFAULT_SECONDS,
  REST_TIMER_MAX_SECONDS,
  REST_TIMER_MIN_SECONDS,
  formatRestTimerSeconds,
} from '../../lib/rest-timer';
import {
  formatRestTimerRemaining,
  restTimerProgress,
  useRestTimer,
} from '../../lib/rest-timer-provider';
import { getRestTimerHydrationUi } from '../../lib/rest-timer-ui';
import { brand, radii, spacing } from '../../theme/tokens';
import { DashboardActionButton, DashboardCard } from '../dashboard/DashboardUI';

function ControlButton({
  label,
  onPress,
  icon,
  variant = 'secondary',
  disabled = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon: React.ReactNode;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.control,
        primary ? styles.controlPrimary : styles.controlSecondary,
        disabled && styles.controlDisabled,
        pressed && !disabled && styles.controlPressed,
      ]}
    >
      {icon}
      <Text style={[styles.controlLabel, primary ? styles.controlLabelPrimary : styles.controlLabelSecondary]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function RestTimerCard() {
  const timer = useRestTimer();
  const hydrationUi = getRestTimerHydrationUi(timer.hydrationStatus);

  if (!hydrationUi.cardReady) {
    return (
      <DashboardCard style={styles.card}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.eyebrow}>REST TIMER</Text>
            <Text style={styles.title}>
              {hydrationUi.showRetry ? 'Rest timer unavailable' : 'Loading rest timer'}
            </Text>
          </View>
          <View style={[styles.badge, styles.badgeLoading]}>
            <Text style={styles.badgeText}>{hydrationUi.showRetry ? 'ERROR' : 'SYNC'}</Text>
          </View>
        </View>

        <View style={styles.timerBlock}>
          <Text style={[styles.time, styles.timeLoading]}>--:--</Text>
          <Text style={styles.subtitle}>
            {hydrationUi.showRetry
              ? 'Saved rest timer could not be loaded. Nothing was changed.'
              : 'Restoring your saved rest timer.'}
          </Text>
        </View>

        {hydrationUi.showRetry ? (
          <DashboardActionButton title="Retry" onPress={timer.retryHydration} />
        ) : null}
      </DashboardCard>
    );
  }

  const { state, status } = timer;
  const remainingMs = timer.remainingMs;
  const configuredSeconds = timer.configuredDurationSeconds;
  const progress = restTimerProgress(state, remainingMs);
  const display = status === 'idle' ? formatRestTimerSeconds(configuredSeconds) : formatRestTimerRemaining(remainingMs);

  return (
    <DashboardCard style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>REST TIMER</Text>
          <Text style={styles.title}>
            {status === 'complete' ? 'Rest complete' : status === 'paused' ? 'Rest paused' : status === 'running' ? 'Resting' : 'Ready for rest'}
          </Text>
        </View>
        <View style={[styles.badge, status === 'complete' && styles.badgeComplete, status === 'running' && styles.badgeRunning]}>
          <Text style={styles.badgeText}>
            {status === 'idle' ? 'IDLE' : status === 'running' ? 'LIVE' : status === 'paused' ? 'PAUSED' : 'DONE'}
          </Text>
        </View>
      </View>

      <View style={styles.timerBlock} accessibilityLiveRegion="polite">
        <Text
          style={[styles.time, status === 'complete' && styles.timeComplete]}
          accessibilityRole="timer"
          accessibilityLabel={`Rest timer ${display}`}
        >
          {status === 'complete' ? '00:00' : display}
        </Text>
        <Text style={styles.subtitle}>
          {status === 'idle'
            ? `Default ${formatRestTimerSeconds(REST_TIMER_DEFAULT_SECONDS)} · adjust before starting`
            : status === 'running'
              ? 'Stay off the next set until the timer ends.'
              : status === 'paused'
                ? 'Paused — resume when you are ready.'
                : 'Rest complete. Start another when ready.'}
        </Text>
      </View>

      {status !== 'idle' ? (
        <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}>
          <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }, status === 'complete' && styles.progressFillComplete]} />
        </View>
      ) : null}

      {status === 'idle' ? (
        <View style={styles.controls}>
          <View style={styles.adjustRow}>
            <ControlButton
              label={`-${REST_TIMER_ADJUSTMENT_SECONDS}s`}
              accessibilityLabel="Decrease rest duration by 15 seconds"
              onPress={() => timer.adjustDuration(-REST_TIMER_ADJUSTMENT_SECONDS)}
              disabled={configuredSeconds <= REST_TIMER_MIN_SECONDS}
              icon={<TimerReset size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
            <View style={styles.durationPill}>
              <Text style={styles.durationPillText}>{formatRestTimerSeconds(configuredSeconds)}</Text>
            </View>
            <ControlButton
              label={`+${REST_TIMER_ADJUSTMENT_SECONDS}s`}
              accessibilityLabel="Increase rest duration by 15 seconds"
              onPress={() => timer.adjustDuration(REST_TIMER_ADJUSTMENT_SECONDS)}
              disabled={configuredSeconds >= REST_TIMER_MAX_SECONDS}
              icon={<TimerReset size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
          </View>
          <DashboardActionButton
            title="Start rest"
            onPress={() => timer.start(configuredSeconds)}
          />
        </View>
      ) : null}

      {status === 'running' ? (
        <View style={styles.controls}>
          <View style={styles.controlRow}>
            <ControlButton
              label="Pause"
              onPress={timer.pause}
              icon={<Pause size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
            <ControlButton
              label="+15s"
              accessibilityLabel="Add 15 seconds"
              onPress={() => timer.adjustDuration(REST_TIMER_ADJUSTMENT_SECONDS)}
              disabled={configuredSeconds >= REST_TIMER_MAX_SECONDS}
              icon={<TimerReset size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
            <ControlButton
              label="Skip"
              onPress={timer.skip}
              icon={<SkipForward size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
          </View>
        </View>
      ) : null}

      {status === 'paused' ? (
        <View style={styles.controls}>
          <View style={styles.controlRow}>
            <ControlButton
              label="Resume"
              variant="primary"
              onPress={timer.resume}
              icon={<Play size={16} color={brand.wine950} strokeWidth={1.8} />}
            />
            <ControlButton
              label="Reset"
              onPress={timer.reset}
              icon={<RotateCcw size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
            <ControlButton
              label="Skip"
              onPress={timer.skip}
              icon={<SkipForward size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
          </View>
        </View>
      ) : null}

      {status === 'complete' ? (
        <View style={styles.controls}>
          <View style={styles.controlRow}>
            <ControlButton
              label="Start again"
              variant="primary"
              onPress={() => timer.start(configuredSeconds)}
              icon={<Play size={16} color={brand.wine950} strokeWidth={1.8} />}
            />
            <ControlButton
              label="Dismiss"
              onPress={timer.skip}
              icon={<SkipForward size={16} color={brand.cream100} strokeWidth={1.8} />}
            />
          </View>
        </View>
      ) : null}
    </DashboardCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  eyebrow: {
    color: brand.clay,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  title: {
    color: brand.cream100,
    fontSize: 18,
    fontWeight: '600',
  },
  badge: {
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(247,240,228,0.04)',
  },
  badgeRunning: {
    borderColor: 'rgba(201,121,90,0.55)',
    backgroundColor: 'rgba(201,121,90,0.12)',
  },
  badgeComplete: {
    borderColor: 'rgba(247,240,228,0.5)',
    backgroundColor: 'rgba(247,240,228,0.12)',
  },
  badgeLoading: {
    opacity: 0.55,
  },
  badgeText: {
    color: brand.cream200,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  timerBlock: {
    gap: 4,
  },
  time: {
    color: brand.cream100,
    fontSize: 44,
    lineHeight: 48,
    fontWeight: '700',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  timeComplete: {
    color: brand.cream200,
  },
  timeLoading: {
    opacity: 0.45,
  },
  subtitle: {
    color: brand.cream400,
    fontSize: 13,
    lineHeight: 18,
  },
  progressTrack: {
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(247,240,228,0.08)',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: brand.divider,
  },
  progressFill: {
    height: '100%',
    backgroundColor: brand.clay,
  },
  progressFillComplete: {
    backgroundColor: brand.cream100,
  },
  controls: {
    gap: spacing.sm,
  },
  adjustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  durationPill: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: brand.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(247,240,228,0.03)',
  },
  durationPillText: {
    color: brand.cream100,
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  controlRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  control: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 8,
  },
  controlPrimary: {
    backgroundColor: brand.cream100,
    borderColor: brand.cream100,
  },
  controlSecondary: {
    backgroundColor: 'transparent',
    borderColor: brand.hairlineStrong,
  },
  controlDisabled: {
    opacity: 0.45,
  },
  controlPressed: {
    opacity: 0.82,
  },
  controlLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  controlLabelPrimary: {
    color: brand.wine950,
  },
  controlLabelSecondary: {
    color: brand.cream100,
  },
});
