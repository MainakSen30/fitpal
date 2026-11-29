import type React from 'react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type TextInputInstance,
} from 'react-native';
import { Link, type Href } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { ScreenEntrance } from '../ui/ScreenEntrance';
import { AuthBrand, AuthHeading, AuthScreen } from './AuthUI';
import { authColors, spacing } from '../../theme/tokens';
import { getOtpInputState, OTP_LENGTH, type OtpIndicatorState } from '../../lib/otp';

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const OTP_SLOTS = Array.from({ length: OTP_LENGTH }, (_, slot) => slot);

export function OtpScreen({
  backHref,
  backLabel = 'Back',
  title,
  subtitle,
  destination,
  footer,
  children,
}: {
  backHref: Href;
  backLabel?: string;
  title: string;
  subtitle: string;
  destination?: string | null;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AuthScreen>
      <ScreenEntrance>
        <AuthBrand />
        <Link href={backHref} asChild>
          <TouchableOpacity
            activeOpacity={0.8}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            style={styles.back}
          >
            <ArrowLeft size={18} color={authColors.ink} strokeWidth={1.6} />
            <Text style={styles.backText}>{backLabel}</Text>
          </TouchableOpacity>
        </Link>
        <AuthHeading title={title} subtitle={subtitle} />
        {destination ? <Text style={styles.destination}>{destination}</Text> : null}
      </ScreenEntrance>

      <ScreenEntrance delay={80}>
        <View style={styles.body}>{children}</View>
      </ScreenEntrance>

      {footer ? (
        <ScreenEntrance delay={120}>
          <View style={styles.footer}>{footer}</View>
        </ScreenEntrance>
      ) : null}
    </AuthScreen>
  );
}

function OtpDot({
  state,
  invalid,
  reduceMotion,
}: {
  state: OtpIndicatorState;
  invalid: boolean;
  reduceMotion: boolean;
}) {
  const scale = useRef(new Animated.Value(state === 'filled' ? 1 : 0.9)).current;
  const opacity = useRef(new Animated.Value(state === 'filled' ? 1 : 0)).current;

  useEffect(() => {
    const filled = state === 'filled';
    if (reduceMotion) {
      scale.setValue(filled ? 1 : 0.9);
      opacity.setValue(filled ? 1 : 0);
      return;
    }
    Animated.parallel([
      Animated.timing(scale, {
        toValue: filled ? 1 : 0.9,
        duration: 140,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: filled ? 1 : 0,
        duration: 140,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
    ]).start();
  }, [state, reduceMotion, scale, opacity]);

  return (
    <View
      style={[
        styles.well,
        state === 'active' && styles.wellActive,
        invalid && styles.wellError,
      ]}
    >
      <View style={styles.wellHighlight} pointerEvents="none" />
      <Animated.View
        pointerEvents="none"
        style={[styles.dot, { opacity, transform: [{ scale }] }]}
      />
    </View>
  );
}

export function OtpIndicators({
  code,
  invalid = false,
  reduceMotion = false,
}: {
  code: string;
  invalid?: boolean;
  reduceMotion?: boolean;
}) {
  const { indicators } = getOtpInputState(code);
  return (
    <View style={styles.indicatorRow} importantForAccessibility="no-hide-descendants">
      {OTP_SLOTS.map((slot) => {
        const state = indicators[slot] ?? 'empty';
        return (
          <OtpDot
            key={slot}
            state={state}
            invalid={invalid && state !== 'filled'}
            reduceMotion={reduceMotion}
          />
        );
      })}
    </View>
  );
}

export function OtpInput({
  value,
  onChangeText,
  onSubmitEditing,
  inputRef,
  disabled = false,
  verifying = false,
  error,
}: {
  value: string;
  onChangeText: (value: string) => void;
  onSubmitEditing?: () => void;
  inputRef?: React.RefObject<TextInputInstance | null>;
  disabled?: boolean;
  verifying?: boolean;
  error?: string | null;
}) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const shake = useRef(new Animated.Value(0)).current;
  const state = getOtpInputState(value, { disabled, verifying });

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);

  useEffect(() => {
    if (!error || reduceMotion) {
      shake.setValue(0);
      return;
    }
    Animated.sequence([
      Animated.timing(shake, {
        toValue: -4,
        duration: 45,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.timing(shake, {
        toValue: 4,
        duration: 90,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.timing(shake, {
        toValue: 0,
        duration: 45,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    ]).start();
  }, [error, reduceMotion, shake]);

  return (
    <View style={styles.inputArea}>
      <TextInput
        ref={inputRef}
        style={styles.hiddenInput}
        value={state.code}
        onChangeText={onChangeText}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        autoCorrect={false}
        maxLength={OTP_LENGTH}
        editable={state.editable}
        returnKeyType="done"
        onSubmitEditing={state.complete ? onSubmitEditing : undefined}
        accessibilityLabel={state.accessibilityLabel}
        accessibilityHint="Enter the six-digit verification code."
        importantForAccessibility="yes"
        caretHidden
        selectionColor="transparent"
      />
      <Pressable
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        disabled={!state.editable}
        hitSlop={8}
        onPressIn={() => inputRef?.current?.focus()}
        style={styles.indicatorPress}
      >
        <Animated.View style={[{ transform: [{ translateX: shake }] }]}>
          <OtpIndicators
            code={state.code}
            invalid={Boolean(error)}
            reduceMotion={reduceMotion}
          />
        </Animated.View>
      </Pressable>
    </View>
  );
}

export function OtpMessage({
  tone = 'error',
  children,
}: {
  tone?: 'error' | 'info';
  children: ReactNode;
}) {
  return (
    <Text style={tone === 'info' ? styles.info : styles.error}>{children}</Text>
  );
}

const styles = StyleSheet.create({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: 999,
    borderWidth: 1,
    borderTopColor: authColors.bevelDark,
    borderLeftColor: authColors.bevelDark,
    borderRightColor: authColors.bevelLight,
    borderBottomColor: authColors.bevelLight,
    backgroundColor: authColors.field,
  },
  backText: {
    color: authColors.ink,
    fontSize: 14,
    fontWeight: '500',
  },
  destination: {
    color: authColors.muted,
    fontSize: 13,
    marginTop: spacing.sm,
  },
  body: {
    gap: spacing.md,
  },
  footer: {
    marginTop: spacing.lg,
  },
  inputArea: {
    alignSelf: 'center',
    paddingVertical: spacing.sm,
    minHeight: 44,
    justifyContent: 'center',
  },
  hiddenInput: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 1,
    height: 1,
    opacity: 0,
    color: 'transparent',
  },
  indicatorPress: {
    alignSelf: 'center',
  },
  indicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  well: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderTopColor: authColors.bevelDark,
    borderLeftColor: authColors.bevelDark,
    borderRightColor: authColors.bevelLight,
    borderBottomColor: authColors.bevelLight,
    backgroundColor: authColors.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wellActive: {
    borderColor: authColors.clay,
  },
  wellError: {
    borderColor: authColors.clay,
  },
  wellHighlight: {
    position: 'absolute',
    top: 1,
    left: 3,
    right: 3,
    height: 1,
    borderRadius: 1,
    backgroundColor: authColors.hairline,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: authColors.wine700,
  },
  error: {
    color: authColors.clay,
    fontSize: 14,
    lineHeight: 20,
  },
  info: {
    color: authColors.secondary,
    fontSize: 14,
    lineHeight: 20,
  },
});
