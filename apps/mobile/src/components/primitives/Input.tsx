import { useState } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import {
  borderWidths,
  componentSizes,
  radii,
  spacing,
  typography,
  useTheme,
} from '../../theme';
import { Text } from './Text';

export type InputProps = Omit<TextInputProps, 'style'> & {
  label?: string;
  hint?: string;
  error?: string;
  containerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<TextStyle>;
};

export function Input({
  label,
  hint,
  error,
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
      <TextInput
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
            backgroundColor: colors.surface1,
            // Coral is border-only here: coral text fails contrast on light surfaces.
            borderColor: hasError ? colors.accentSecondary : colors.borderStrong,
            opacity: editable ? 1 : 0.55,
            textAlignVertical: multiline ? 'top' : 'center',
          },
          focused && {
            outlineWidth: borderWidths.control,
            outlineOffset: 2,
            outlineStyle: 'solid',
            outlineColor: colors.focusRing,
          },
          style,
        ]}
      />
      {error ? (
        <Text variant="bodySmall" tone="primary" accessibilityLiveRegion="polite">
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
  input: {
    minHeight: componentSizes.controlHeight.md,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
});
