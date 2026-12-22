import type React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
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
import { Badge, Button, Progress, Surface, Text } from '../primitives';
import { borderWidths, componentSizes, hardShadow, radii, spacing, useTheme } from '../../theme';

function TimerControl({
  label,
  onPress,
  icon,
  variant = 'secondary',
  disabled = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon: (color: string) => React.ReactNode;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const primary = variant === 'primary';
  const foreground = primary ? colors.onAccentPrimary : colors.textPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.control,
        {
          backgroundColor: primary ? colors.accentPrimary : colors.surface1,
          borderColor: colors.borderStrong,
        },
        !disabled && hardShadow('sm', colors.shadow),
        disabled && styles.controlDisabled,
        pressed && !disabled && styles.controlPressed,
      ]}
    >
      {icon(foreground)}
      <Text variant="label" style={{ color: foreground }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function RestTimerCard() {
  const timer = useRestTimer();
  const { colors } = useTheme();
  const hydrationUi = getRestTimerHydrationUi(timer.hydrationStatus);

  if (!hydrationUi.cardReady) {
    return (
      <Surface style={styles.card}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text variant="label" tone="muted">
              Rest timer
            </Text>
            <Text variant="subtitle">
              {hydrationUi.showRetry ? 'Rest timer unavailable' : 'Loading rest timer'}
            </Text>
          </View>
          <Badge label={hydrationUi.showRetry ? 'Error' : 'Sync'} tone="neutral" />
        </View>

        <View style={styles.timerBlock}>
          <Text variant="metricXL" tone="muted" style={styles.timeLoading}>
            --:--
          </Text>
          <Text variant="bodySmall" tone="secondary">
            {hydrationUi.showRetry
              ? 'Saved rest timer could not be loaded. Nothing was changed.'
              : 'Restoring your saved rest timer.'}
          </Text>
        </View>

        {hydrationUi.showRetry ? <Button title="Retry" onPress={timer.retryHydration} /> : null}
      </Surface>
    );
  }

  const { state, status } = timer;
  const remainingMs = timer.remainingMs;
  const configuredSeconds = timer.configuredDurationSeconds;
  const progress = restTimerProgress(state, remainingMs);
  const display = status === 'idle' ? formatRestTimerSeconds(configuredSeconds) : formatRestTimerRemaining(remainingMs);

  return (
    <Surface style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text variant="label" tone="muted">
            Rest timer
          </Text>
          <Text variant="subtitle">
            {status === 'complete' ? 'Rest complete' : status === 'paused' ? 'Rest paused' : status === 'running' ? 'Resting' : 'Ready for rest'}
          </Text>
        </View>
        <Badge
          label={status === 'idle' ? 'Idle' : status === 'running' ? 'Live' : status === 'paused' ? 'Paused' : 'Done'}
          tone={status === 'running' || status === 'complete' ? 'primary' : status === 'paused' ? 'highlight' : 'neutral'}
        />
      </View>

      <View style={styles.timerBlock} accessibilityLiveRegion="polite">
        <Text
          variant="metricXL"
          accessibilityRole="timer"
          accessibilityLabel={`Rest timer ${display}`}
        >
          {status === 'complete' ? '00:00' : display}
        </Text>
        <Text variant="bodySmall" tone="secondary">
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
        <Progress
          value={progress}
          tone={status === 'complete' ? 'tertiary' : 'primary'}
          accessibilityLabel="Rest progress"
        />
      ) : null}

      {status === 'idle' ? (
        <View style={styles.controls}>
          <View style={styles.adjustRow}>
            <TimerControl
              label={`-${REST_TIMER_ADJUSTMENT_SECONDS}s`}
              accessibilityLabel={`Decrease rest duration by ${REST_TIMER_ADJUSTMENT_SECONDS} seconds`}
              onPress={() => timer.adjustDuration(-REST_TIMER_ADJUSTMENT_SECONDS)}
              disabled={configuredSeconds <= REST_TIMER_MIN_SECONDS}
              icon={(color) => <TimerReset size={16} color={color} strokeWidth={1.8} />}
            />
            <Surface
              tone="surface2"
              shadow="none"
              padded={false}
              style={[styles.durationDisplay, { borderColor: colors.borderStrong }]}
            >
              <Text variant="metricSmall">{formatRestTimerSeconds(configuredSeconds)}</Text>
            </Surface>
            <TimerControl
              label={`+${REST_TIMER_ADJUSTMENT_SECONDS}s`}
              accessibilityLabel={`Increase rest duration by ${REST_TIMER_ADJUSTMENT_SECONDS} seconds`}
              onPress={() => timer.adjustDuration(REST_TIMER_ADJUSTMENT_SECONDS)}
              disabled={configuredSeconds >= REST_TIMER_MAX_SECONDS}
              icon={(color) => <TimerReset size={16} color={color} strokeWidth={1.8} />}
            />
          </View>
          <Button title="Start rest" onPress={() => timer.start(configuredSeconds)} fullWidth />
        </View>
      ) : null}

      {status === 'running' ? (
        <View style={styles.controlRow}>
          <TimerControl
            label="Pause"
            onPress={timer.pause}
            icon={(color) => <Pause size={16} color={color} strokeWidth={1.8} />}
          />
          <TimerControl
            label="+15s"
            accessibilityLabel="Add 15 seconds"
            onPress={() => timer.adjustDuration(REST_TIMER_ADJUSTMENT_SECONDS)}
            disabled={configuredSeconds >= REST_TIMER_MAX_SECONDS}
            icon={(color) => <TimerReset size={16} color={color} strokeWidth={1.8} />}
          />
          <TimerControl
            label="Skip"
            onPress={timer.skip}
            icon={(color) => <SkipForward size={16} color={color} strokeWidth={1.8} />}
          />
        </View>
      ) : null}

      {status === 'paused' ? (
        <View style={styles.controlRow}>
          <TimerControl
            label="Resume"
            variant="primary"
            onPress={timer.resume}
            icon={(color) => <Play size={16} color={color} strokeWidth={1.8} />}
          />
          <TimerControl
            label="Reset"
            onPress={timer.reset}
            icon={(color) => <RotateCcw size={16} color={color} strokeWidth={1.8} />}
          />
          <TimerControl
            label="Skip"
            onPress={timer.skip}
            icon={(color) => <SkipForward size={16} color={color} strokeWidth={1.8} />}
          />
        </View>
      ) : null}

      {status === 'complete' ? (
        <View style={styles.controlRow}>
          <TimerControl
            label="Start again"
            variant="primary"
            onPress={() => timer.start(configuredSeconds)}
            icon={(color) => <Play size={16} color={color} strokeWidth={1.8} />}
          />
          <TimerControl
            label="Dismiss"
            onPress={timer.skip}
            icon={(color) => <SkipForward size={16} color={color} strokeWidth={1.8} />}
          />
        </View>
      ) : null}
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing[4],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  headerText: {
    flex: 1,
    gap: spacing[1],
  },
  timerBlock: {
    gap: spacing[1],
  },
  timeLoading: {
    opacity: 0.5,
  },
  controls: {
    gap: spacing[3],
  },
  adjustRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing[2],
  },
  durationDisplay: {
    flex: 1,
    minHeight: componentSizes.controlHeight.sm,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlRow: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  control: {
    flex: 1,
    minHeight: componentSizes.controlHeight.sm,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: spacing[1],
    paddingHorizontal: spacing[2],
  },
  controlDisabled: {
    opacity: 0.45,
  },
  controlPressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
});
