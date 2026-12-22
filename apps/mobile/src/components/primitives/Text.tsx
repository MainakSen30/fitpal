import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { typography, useTheme, type ThemeColors, type TypographyVariant } from '../../theme';

export type TextTone = 'primary' | 'secondary' | 'muted' | 'disabled' | 'inverse' | 'link';

const toneColorKeys: Record<TextTone, keyof ThemeColors> = {
  primary: 'textPrimary',
  secondary: 'textSecondary',
  muted: 'textMuted',
  disabled: 'textDisabled',
  inverse: 'textInverse',
  link: 'link',
};

const defaultTones: Record<TypographyVariant, TextTone> = {
  displayXL: 'primary',
  display: 'primary',
  headline: 'primary',
  title: 'primary',
  subtitle: 'primary',
  item: 'primary',
  bodyLarge: 'secondary',
  body: 'secondary',
  bodySmall: 'secondary',
  labelLarge: 'muted',
  label: 'muted',
  caption: 'muted',
  metricXL: 'primary',
  metric: 'primary',
  metricSmall: 'primary',
};

export type AppTextProps = RNTextProps & {
  variant?: TypographyVariant;
  tone?: TextTone;
};

/** Typography primitive; font scaling stays on unless a caller opts out. */
export function Text({
  variant = 'body',
  tone,
  style,
  allowFontScaling = true,
  ...rest
}: AppTextProps) {
  const { colors } = useTheme();
  const resolvedTone = tone ?? defaultTones[variant];
  return (
    <RNText
      allowFontScaling={allowFontScaling}
      style={[typography[variant], { color: colors[toneColorKeys[resolvedTone]] }, style]}
      {...rest}
    />
  );
}

export type HeadingVariant = Extract<
  TypographyVariant,
  'displayXL' | 'display' | 'headline' | 'title' | 'subtitle' | 'item'
>;

export type HeadingProps = Omit<AppTextProps, 'variant'> & {
  variant?: HeadingVariant;
};

/**
 * Heading primitive with the platform header accessibility role. Display type
 * is capped so accessibility text sizes cannot break short words or push every
 * control off screen; body text still scales fully.
 */
export function Heading({
  variant = 'headline',
  maxFontSizeMultiplier = 1.5,
  ...rest
}: HeadingProps) {
  return (
    <Text
      accessibilityRole="header"
      variant={variant}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...rest}
    />
  );
}
