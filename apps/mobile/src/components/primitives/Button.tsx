import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  borderWidths,
  componentSizes,
  hardShadow,
  radii,
  spacing,
  useTheme,
} from '../../theme';
import { Text } from './Text';

export type ButtonVariant = 'primary' | 'secondary';
export type ButtonSize = keyof typeof componentSizes.controlHeight;

export type ButtonProps = Omit<PressableProps, 'children' | 'style' | 'disabled'> & {
  title: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
};

const PRESS_OFFSET = 2;

export function Button({
  title,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  fullWidth = false,
  style,
  onFocus,
  onBlur,
  accessibilityLabel,
  accessibilityState,
  ...rest
}: ButtonProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const isDisabled = disabled || loading;

  const palette =
    variant === 'primary'
      ? {
          backgroundColor: colors.accentPrimary,
          textColor: colors.onAccentPrimary,
        }
      : {
          backgroundColor: colors.canvas,
          textColor: colors.textPrimary,
        };

  const restShadow = size === 'sm' ? hardShadow('md', colors.shadow) : hardShadow('lg', colors.shadow);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ ...accessibilityState, disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: componentSizes.controlHeight[size],
          paddingHorizontal: size === 'sm' ? spacing[4] : spacing[5],
          backgroundColor: palette.backgroundColor,
          borderColor: colors.borderStrong,
          opacity: isDisabled ? 0.45 : 1,
        },
        !isDisabled && restShadow,
        fullWidth && styles.fullWidth,
        pressed &&
          !isDisabled && {
            transform: [{ translateX: PRESS_OFFSET }, { translateY: PRESS_OFFSET }],
            ...hardShadow('sm', colors.shadow),
          },
        focused && {
          outlineWidth: borderWidths.control,
          outlineOffset: PRESS_OFFSET + 1,
          outlineStyle: 'solid',
          outlineColor: colors.focusRing,
        },
        style,
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.textColor} />
      ) : icon ? (
        icon
      ) : null}
      <Text
        variant={size === 'lg' ? 'labelLarge' : 'label'}
        style={{ color: palette.textColor }}
        numberOfLines={1}
      >
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    gap: spacing[2],
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
});
