import type { ReactNode } from 'react';
import {
  StyleSheet,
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
  useTheme,
  type ShadowSize,
  type ThemeColors,
} from '../../theme';

export type SurfaceTone = 'surface1' | 'surface2' | 'surface3';
export type SurfaceShadow = 'none' | ShadowSize;

export type SurfaceProps = ViewProps & {
  children?: ReactNode;
  tone?: SurfaceTone;
  shadow?: SurfaceShadow;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
};

const toneColorKeys: Record<SurfaceTone, keyof ThemeColors> = {
  surface1: 'surface1',
  surface2: 'surface2',
  surface3: 'surface3',
};

export function Surface({
  tone = 'surface1',
  shadow = 'lg',
  padded = true,
  style,
  children,
  ...rest
}: SurfaceProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.base,
        {
          backgroundColor: colors[toneColorKeys[tone]],
          borderColor: colors.borderStrong,
          padding: padded ? spacing[5] : 0,
        },
        shadow !== 'none' && hardShadow(shadow, colors.shadow),
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: borderWidths.card,
    borderRadius: radii.none,
  },
});
