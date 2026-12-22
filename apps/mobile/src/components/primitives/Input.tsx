import { useState, type ReactNode, type Ref } from "react";
import {
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import {
  borderWidths,
  componentSizes,
  radii,
  spacing,
  typography,
  useTheme,
} from "../../theme";
import { Text } from "./Text";

export type InputProps = Omit<TextInputProps, "style"> & {
  label?: string;
  hint?: string;
  error?: string;
  leftAccessory?: ReactNode;
  rightAccessory?: ReactNode;
  inputRef?: Ref<TextInputInstance>;
  containerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<TextStyle>;
};

export function Input({
  label,
  hint,
  error,
  leftAccessory,
  rightAccessory,
  inputRef,
  containerStyle,
  style,
  onFocus,
  onBlur,
  editable = true,
  accessibilityLabel,
  multiline,
  ...rest
}: InputProps) {
  const { colors, name } = useTheme();
  const [focused, setFocused] = useState(false);
  const hasError = Boolean(error);

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text variant="label">{label}</Text> : null}
      <View
        style={[
          styles.field,
          {
            backgroundColor: colors.surface1,
            // Coral is border-only here: coral text fails contrast on light surfaces.
            borderColor: hasError
              ? colors.accentSecondary
              : colors.borderStrong,
            opacity: editable ? 1 : 0.55,
          },
          focused && {
            outlineWidth: borderWidths.control,
            outlineOffset: 2,
            outlineStyle: "solid",
            outlineColor: colors.focusRing,
          },
        ]}
      >
        {leftAccessory}
        <TextInput
          ref={inputRef}
          {...rest}
          editable={editable}
          multiline={multiline}
          accessibilityLabel={accessibilityLabel ?? label}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accentPrimary}
          keyboardAppearance={name === "dark" ? "dark" : "light"}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[
            styles.input,
            typography.body,
            {
              color: colors.textPrimary,
              textAlignVertical: multiline ? "top" : "center",
            },
            style,
          ]}
        />
        {rightAccessory}
      </View>
      {error ? (
        <Text
          variant="bodySmall"
          tone="primary"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : hint ? (
        <Text variant="bodySmall" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing[2],
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: componentSizes.controlHeight.md,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    paddingHorizontal: spacing[3],
    gap: spacing[2],
  },
  input: {
    flex: 1,
    minHeight: componentSizes.controlHeight.md - borderWidths.control * 2,
    paddingVertical: spacing[2],
    paddingHorizontal: 0,
  },
});
