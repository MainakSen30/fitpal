import type React from "react";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Link, type Href } from "expo-router";
import { Eye, EyeOff } from "lucide-react-native";
import { authColors, spacing } from "../../theme/tokens";

export function AuthScreen({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboard}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function AuthBrand() {
  return (
    <View style={styles.brand}>
      <View style={styles.mark}>
        <View
          style={[styles.markStroke, styles.markStrokeClay, { width: 20 }]}
        />
        <View style={[styles.markStroke, { width: 16 }]} />
        <View style={[styles.markStroke, { width: 12 }]} />
      </View>
      <Text style={styles.wordmark}>FitPal</Text>
    </View>
  );
}

export function AuthHeading({
  title,
  subtitle,
}: { title: string; subtitle: string }) {
  return (
    <View style={styles.heading}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
    </View>
  );
}

export interface AuthFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  keyboardType?: TextInputProps["keyboardType"];
  autoCapitalize?: TextInputProps["autoCapitalize"];
  autoComplete?: TextInputProps["autoComplete"];
  returnKeyType?: TextInputProps["returnKeyType"];
  onSubmitEditing?: TextInputProps["onSubmitEditing"];
  inputRef?: RefObject<TextInputInstance | null>;
  error?: string;
  secureTextEntry?: boolean;
  rightAccessory?: React.ReactNode;
}

export function AuthField({
  label,
  value,
  onChangeText,
  onBlur,
  placeholder,
  keyboardType,
  autoCapitalize,
  autoComplete,
  returnKeyType,
  onSubmitEditing,
  inputRef,
  error,
  secureTextEntry = false,
  rightAccessory,
}: AuthFieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputShell,
          focused && styles.inputShellFocused,
          error && styles.inputShellError,
        ]}
      >
        <TextInput
          ref={inputRef}
          style={[
            styles.input,
            rightAccessory ? styles.inputWithAccessory : null,
          ]}
          value={value}
          onChangeText={onChangeText}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          onFocus={() => setFocused(true)}
          placeholder={placeholder}
          placeholderTextColor={authColors.muted}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          secureTextEntry={secureTextEntry}
          accessibilityLabel={error ? `${label}, ${error}` : label}
        />
        {rightAccessory}
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

export function AuthPasswordField({
  label = "Password",
  ...props
}: Omit<AuthFieldProps, "label" | "secureTextEntry" | "rightAccessory"> & {
  label?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <AuthField
      {...props}
      label={label}
      secureTextEntry={!visible}
      rightAccessory={
        <TouchableOpacity
          style={styles.eyeButton}
          activeOpacity={0.7}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={visible ? "Hide password" : "Show password"}
          onPress={() => setVisible((current) => !current)}
        >
          {visible ? (
            <EyeOff size={20} color={authColors.ink} strokeWidth={1.5} />
          ) : (
            <Eye size={20} color={authColors.ink} strokeWidth={1.5} />
          )}
        </TouchableOpacity>
      }
    />
  );
}

export interface AuthButtonProps {
  title: string;
  onPress?: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  icon?: React.ReactNode;
  style?: ViewStyle;
}

export function AuthButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  variant = "primary",
  icon,
  style,
}: AuthButtonProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  const isDisabled = disabled || loading;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);

  const animateTo = (toValue: number) => {
    if (reduceMotion) return;
    Animated.timing(scale, {
      toValue,
      duration: 140,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  return (
    <Animated.View
      style={[style, { transform: [{ scale: reduceMotion ? 1 : scale }] }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        disabled={isDisabled}
        onPress={onPress}
        onPressIn={() => animateTo(0.98)}
        onPressOut={() => animateTo(1)}
        style={({ pressed }) => [
          styles.button,
          variant === "primary" ? styles.primaryButton : styles.secondaryButton,
          pressed && !isDisabled && styles.pressedButton,
          isDisabled && styles.disabledButton,
        ]}
      >
        {icon}
        {loading ? (
          <ActivityIndicator
            color={
              variant === "primary" ? authColors.background : authColors.ink
            }
          />
        ) : (
          <Text
            style={[
              styles.buttonTitle,
              variant === "secondary" && styles.secondaryTitle,
            ]}
          >
            {title}
          </Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

export function AuthDivider() {
  return (
    <View style={styles.divider}>
      <View style={styles.dividerLine} />
      <Text style={styles.dividerText}>or</Text>
      <View style={styles.dividerLine} />
    </View>
  );
}

export function AuthTextButton({
  label,
  onPress,
  href,
}: {
  label: string;
  onPress?: () => void;
  href?: Href;
}) {
  const button = (
    <TouchableOpacity
      activeOpacity={0.7}
      hitSlop={8}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.textButton}
    >
      <Text style={styles.link}>{label}</Text>
    </TouchableOpacity>
  );
  return href ? (
    <Link href={href} asChild>
      {button}
    </Link>
  ) : (
    button
  );
}

export function AuthFooter({
  prompt,
  action,
  href,
}: {
  prompt: string;
  action: string;
  href: Href;
}) {
  return (
    <View style={styles.footer}>
      <Text style={styles.footerPrompt}>{prompt} </Text>
      <Link href={href} asChild>
        <TouchableOpacity
          activeOpacity={0.7}
          hitSlop={8}
          accessibilityRole="link"
        >
          <Text style={styles.link}>{action}</Text>
        </TouchableOpacity>
      </Link>
    </View>
  );
}

export function AuthChannelChoice({
  value,
  onChange,
}: {
  value: "email" | "sms";
  onChange: (channel: "email" | "sms") => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>Verify code via</Text>
      <View style={styles.choiceRow}>
        {(["email", "sms"] as const).map((channel) => (
          <TouchableOpacity
            key={channel}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: value === channel }}
            onPress={() => onChange(channel)}
            style={[styles.choice, value === channel && styles.choiceSelected]}
          >
            <Text
              style={[
                styles.choiceText,
                value === channel && styles.choiceTextSelected,
              ]}
            >
              {channel === "email" ? "Email" : "SMS"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: authColors.background,
  },
  keyboard: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
  },
  content: {
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  mark: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderTopColor: authColors.bevelDark,
    borderLeftColor: authColors.bevelDark,
    borderRightColor: authColors.bevelLight,
    borderBottomColor: authColors.bevelLight,
    backgroundColor: authColors.field,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  markStroke: {
    height: 2,
    borderRadius: 1,
    backgroundColor: authColors.ink,
  },
  markStrokeClay: {
    backgroundColor: authColors.clay,
  },
  wordmark: {
    color: authColors.ink,
    fontSize: 24,
    fontWeight: "500",
    letterSpacing: -0.4,
    textShadowColor: authColors.bevelDark,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1,
  },
  heading: {
    marginTop: 48,
  },
  title: {
    color: authColors.ink,
    fontSize: 32,
    fontWeight: "500",
    letterSpacing: -0.6,
    lineHeight: 38,
    textShadowColor: authColors.bevelDark,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  subtitle: {
    color: authColors.secondary,
    fontSize: 15,
    lineHeight: 22,
    marginTop: spacing.sm,
  },
  field: {
    gap: spacing.sm,
  },
  label: {
    color: authColors.secondary,
    fontSize: 14,
    fontWeight: "500",
  },
  inputShell: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderTopColor: authColors.bevelDark,
    borderLeftColor: authColors.bevelDark,
    borderRightColor: authColors.bevelLight,
    borderBottomColor: authColors.bevelLight,
    backgroundColor: authColors.fieldInset,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  inputShellFocused: {
    borderTopColor: authColors.ink,
    borderLeftColor: authColors.ink,
    borderRightColor: authColors.ink,
    borderBottomColor: authColors.ink,
  },
  inputShellError: {
    borderTopColor: authColors.clay,
    borderLeftColor: authColors.clay,
    borderRightColor: authColors.clay,
    borderBottomColor: authColors.clay,
  },
  input: {
    flex: 1,
    color: authColors.ink,
    fontSize: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  inputWithAccessory: {
    paddingRight: spacing.sm,
  },
  eyeButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  error: {
    color: authColors.clay,
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    minHeight: 52,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  primaryButton: {
    backgroundColor: authColors.ink,
    borderWidth: 1,
    borderTopColor: authColors.bevelLight,
    borderLeftColor: authColors.bevelLight,
    borderRightColor: authColors.bevelDark,
    borderBottomColor: authColors.bevelDark,
  },
  secondaryButton: {
    backgroundColor: authColors.field,
    borderWidth: 1,
    borderTopColor: authColors.bevelLight,
    borderLeftColor: authColors.bevelLight,
    borderRightColor: authColors.bevelDark,
    borderBottomColor: authColors.bevelDark,
  },
  pressedButton: {
    opacity: 0.88,
  },
  disabledButton: {
    opacity: 0.55,
  },
  buttonTitle: {
    color: authColors.background,
    fontSize: 16,
    fontWeight: "500",
  },
  secondaryTitle: {
    color: authColors.ink,
  },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginVertical: spacing.sm,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: authColors.divider,
  },
  dividerText: {
    color: authColors.muted,
    fontSize: 13,
    textShadowColor: authColors.bevelDark,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1,
  },
  textButton: {
    alignSelf: "flex-start",
  },
  link: {
    color: authColors.ink,
    fontSize: 14,
    fontWeight: "500",
    textDecorationLine: "underline",
    textDecorationColor: authColors.clay,
    textShadowColor: authColors.bevelDark,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: spacing.xl,
  },
  footerPrompt: {
    color: authColors.secondary,
    fontSize: 14,
  },
  choiceRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  choice: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderTopColor: authColors.bevelDark,
    borderLeftColor: authColors.bevelDark,
    borderRightColor: authColors.bevelLight,
    borderBottomColor: authColors.bevelLight,
    backgroundColor: authColors.fieldInset,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceSelected: {
    borderTopColor: authColors.ink,
    borderLeftColor: authColors.ink,
    borderRightColor: authColors.ink,
    borderBottomColor: authColors.ink,
    backgroundColor: authColors.field,
  },
  choiceText: {
    color: authColors.secondary,
    fontSize: 14,
    fontWeight: "500",
  },
  choiceTextSelected: {
    color: authColors.ink,
  },
});
