import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme';

export type DividerProps = Omit<ViewProps, 'style'> & {
  orientation?: 'horizontal' | 'vertical';
  tone?: 'subtle' | 'strong';
  style?: StyleProp<ViewStyle>;
};

export function Divider({
  orientation = 'horizontal',
  tone = 'subtle',
  style,
  ...rest
}: DividerProps) {
  const { colors } = useTheme();
  return (
    <View
      accessible={false}
      {...rest}
      style={[
        orientation === 'horizontal' ? styles.horizontal : styles.vertical,
        { backgroundColor: tone === 'strong' ? colors.borderStrong : colors.divider },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  horizontal: {
    height: 1,
    alignSelf: 'stretch',
  },
  vertical: {
    width: 1,
    alignSelf: 'stretch',
  },
});
