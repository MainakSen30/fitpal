import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import {
  borderWidths,
  clampProgress,
  componentSizes,
  radii,
  useTheme,
  type ThemeColors,
} from '../../theme';

export type ProgressTone = 'primary' | 'secondary' | 'tertiary' | 'highlight';

export type ProgressProps = Omit<ViewProps, 'style'> & {
  value: number;
  tone?: ProgressTone;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const toneColorKeys: Record<ProgressTone, keyof ThemeColors> = {
  primary: 'accentPrimary',
  secondary: 'accentSecondary',
  tertiary: 'accentTertiary',
  highlight: 'accentHighlight',
};

export function Progress({
  value,
  tone = 'primary',
  accessibilityLabel = 'Progress',
  style,
  ...rest
}: ProgressProps) {
  const { colors } = useTheme();
  const clamped = clampProgress(value);
  const fillWidth = `${clamped * 100}%` as `${number}%`;
  const percent = Math.round(clamped * 100);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      {...rest}
      style={[
        styles.track,
        { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
        style,
      ]}
    >
      {clamped > 0 ? (
        <View style={[styles.fill, { width: fillWidth, backgroundColor: colors[toneColorKeys[tone]] }]} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    alignSelf: 'stretch',
    height: componentSizes.progressHeight,
    borderWidth: borderWidths.chip,
    borderRadius: radii.data,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
});
