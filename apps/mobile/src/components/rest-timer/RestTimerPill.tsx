import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { Pause, Timer } from 'lucide-react-native';
import { formatRestTimerRemaining, shouldShowRestTimerPill, useRestTimerOptional } from '../../lib/rest-timer-provider';
import { getRestTimerHydrationUi } from '../../lib/rest-timer-ui';
import { brand, radii, spacing } from '../../theme/tokens';

export function RestTimerPill() {
  const timer = useRestTimerOptional();
  const router = useRouter();
  const pathname = usePathname();

  if (!timer) return null;
  if (!getRestTimerHydrationUi(timer.hydrationStatus).pillVisible) return null;
  if (!shouldShowRestTimerPill(timer.status)) return null;

  const isWorkout = pathname === '/workout' || pathname === '/(tabs)/workout';
  const remaining = timer.status === 'complete' ? 'Done' : formatRestTimerRemaining(timer.remainingMs);
  const label =
    timer.status === 'complete'
      ? 'Rest complete. Open workout timer'
      : timer.status === 'paused'
        ? `Rest paused ${remaining}. Open workout timer`
        : `Rest timer ${remaining}. Open workout timer`;

  return (
    <View pointerEvents="box-none" style={styles.wrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => {
          if (!isWorkout) router.navigate('/(tabs)/workout');
        }}
        style={({ pressed }) => [
          styles.pill,
          timer.status === 'complete' && styles.pillComplete,
          timer.status === 'paused' && styles.pillPaused,
          pressed && styles.pressed,
        ]}
      >
        {timer.status === 'paused' ? (
          <Pause size={14} color={brand.cream100} strokeWidth={2} />
        ) : (
          <Timer size={14} color={timer.status === 'complete' ? brand.wine950 : brand.cream100} strokeWidth={2} />
        )}
        <Text style={[styles.text, timer.status === 'complete' && styles.textComplete]}>
          {timer.status === 'paused' ? 'Paused' : timer.status === 'complete' ? 'Rest' : 'Rest'}
        </Text>
        <Text style={[styles.time, timer.status === 'complete' && styles.textComplete]}>{remaining}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    right: spacing.lg,
    bottom: 112,
    alignItems: 'flex-end',
  },
  pill: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(42, 8, 18, 0.94)',
    borderWidth: 1,
    borderColor: brand.hairlineStrong,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  pillPaused: {
    borderColor: 'rgba(247,240,228,0.28)',
  },
  pillComplete: {
    backgroundColor: brand.cream100,
    borderColor: brand.cream100,
  },
  pressed: {
    opacity: 0.84,
  },
  text: {
    color: brand.cream300,
    fontSize: 12,
    fontWeight: '600',
  },
  time: {
    color: brand.cream100,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  textComplete: {
    color: brand.wine950,
  },
});
