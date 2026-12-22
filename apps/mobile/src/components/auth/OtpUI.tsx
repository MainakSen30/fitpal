import type React from "react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from "react-native";
import { Link, type Href } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { ScreenEntrance } from "../ui/ScreenEntrance";
import { AuthBrand, AuthHeading, AuthScreen } from "./AuthUI";
import {
  borderWidths,
  motion,
  radii,
  spacing,
  useReducedMotion,
  useTheme,
} from "../../theme";
import { Heading, Text } from "../primitives";
import {
  getOtpInputState,
  OTP_LENGTH,
  type OtpIndicatorState,
} from "../../lib/otp";

const OTP_SLOTS = Array.from({ length: OTP_LENGTH }, (_, slot) => slot);

export function OtpScreen({
  backHref,
  backLabel = "Back",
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
  const { colors } = useTheme();
  return (
    <AuthScreen>
      <ScreenEntrance>
        <AuthBrand />
        <Link href={backHref} asChild>
          <Pressable
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          >
            <ArrowLeft size={18} color={colors.textPrimary} strokeWidth={1.5} />
            <Text variant="bodySmall" tone="primary" style={styles.backText}>
              {backLabel}
            </Text>
          </Pressable>
        </Link>
        <AuthHeading title={title} subtitle={subtitle} />
        {destination ? (
          <Text variant="bodySmall" tone="primary" style={styles.destination}>
            {destination}
          </Text>
        ) : null}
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
  const { colors } = useTheme();
  const filled = state === "filled";
  const scale = useRef(new Animated.Value(filled ? 1 : 0.8)).current;
  const opacity = useRef(new Animated.Value(filled ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      scale.setValue(filled ? 1 : 0.8);
      opacity.setValue(filled ? 1 : 0);
      return;
    }
    Animated.parallel([
      Animated.timing(scale, {
        toValue: filled ? 1 : 0.8,
        duration: motion.durations.fast,
        easing: Easing.bezier(...motion.easing.standard),
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: filled ? 1 : 0,
        duration: motion.durations.fast,
        easing: Easing.bezier(...motion.easing.standard),
        useNativeDriver: true,
      }),
    ]).start();
  }, [filled, reduceMotion, scale, opacity]);

  return (
    <View
      style={[
        styles.well,
        {
          backgroundColor:
            state === "active" ? colors.surface3 : colors.surface1,
          borderColor: invalid ? colors.accentSecondary : colors.borderStrong,
        },
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.dot,
          {
            backgroundColor: colors.textPrimary,
            opacity,
            transform: [{ scale }],
          },
        ]}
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
    <View
      style={styles.indicatorRow}
      importantForAccessibility="no-hide-descendants"
    >
      {OTP_SLOTS.map((slot) => {
        const state = indicators[slot] ?? "empty";
        return (
          <OtpDot
            key={slot}
            state={state}
            invalid={invalid && state !== "filled"}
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
  const reduceMotion = useReducedMotion();
  const shake = useRef(new Animated.Value(0)).current;
  const state = getOtpInputState(value, { disabled, verifying });

  useEffect(() => {
    if (!error || reduceMotion) {
      shake.setValue(0);
      return;
    }
    Animated.sequence([
      Animated.timing(shake, {
        toValue: -4,
        duration: motion.durations.fast / 2,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.timing(shake, {
        toValue: 4,
        duration: motion.durations.fast,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      Animated.timing(shake, {
        toValue: 0,
        duration: motion.durations.fast / 2,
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
        <Animated.View style={{ transform: [{ translateX: shake }] }}>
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
  tone = "error",
  children,
}: {
  tone?: "error" | "info";
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Text
      variant="bodySmall"
      tone={tone === "error" ? "primary" : "secondary"}
      accessibilityRole={tone === "error" ? "alert" : undefined}
      style={[
        tone === "error" ? styles.error : styles.info,
        tone === "error" && { borderLeftColor: colors.accentSecondary },
      ]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  back: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing[1],
    minHeight: 44,
    marginTop: spacing[3],
  },
  backText: {
    textDecorationLine: "underline",
  },
  pressed: {
    opacity: 0.7,
  },
  destination: {
    marginTop: spacing[2],
  },
  body: {
    gap: spacing[4],
    marginTop: spacing[6],
  },
  footer: {
    marginTop: spacing[6],
  },
  inputArea: {
    alignSelf: "center",
    paddingVertical: spacing[2],
    minHeight: 52,
    justifyContent: "center",
  },
  hiddenInput: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 1,
    height: 1,
    opacity: 0,
    color: "transparent",
  },
  indicatorPress: {
    alignSelf: "center",
  },
  indicatorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[2],
  },
  well: {
    width: 40,
    height: 48,
    borderRadius: radii.none,
    borderWidth: borderWidths.control,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: radii.data,
  },
  error: {
    borderLeftWidth: borderWidths.control,
    paddingLeft: spacing[3],
  },
  info: {},
});
