import {
  StyleSheet,
  Text as RNText,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import {
  borderWidths,
  hardShadow,
  radii,
  spacing,
  typography,
  useTheme,
  type ThemeColors,
} from '../../theme';

export type BadgeTone = 'neutral' | 'primary' | 'secondary' | 'tertiary' | 'highlight';

export type BadgeProps = Omit<ViewProps, 'style'> & {
  label: string;
  tone?: BadgeTone;
  style?: StyleProp<ViewStyle>;
};

const toneColorKeys: Record<BadgeTone, { background: keyof ThemeColors; foreground: keyof ThemeColors }> = {
  neutral: { background: 'surface2', foreground: 'textPrimary' },
  primary: { background: 'accentPrimary', foreground: 'onAccentPrimary' },
  secondary: { background: 'accentSecondary', foreground: 'onAccentSecondary' },
  tertiary: { background: 'accentTertiary', foreground: 'onAccentTertiary' },
  highlight: { background: 'accentHighlight', foreground: 'onAccentHighlight' },
};

export function Badge({ label, tone = 'neutral', style, ...rest }: BadgeProps) {
  const { colors } = useTheme();
  const palette = toneColorKeys[tone];
  return (
    <View
      style={[
        styles.base,
        {
          backgroundColor: colors[palette.background],
          borderColor: colors.borderStrong,
        },
        hardShadow('sm', colors.shadow),
        style,
      ]}
      {...rest}
    >
      <RNText style={[typography.label, { color: colors[palette.foreground] }]}>{label}</RNText>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: borderWidths.chip,
    borderRadius: radii.none,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
  },
});
