import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { spacing } from '../../theme';
import { Text, type TextTone } from './Text';

export type MetricSize = 'xl' | 'md' | 'sm';

export type MetricProps = Omit<ViewProps, 'style'> & {
  value: string;
  label: string;
  change?: string;
  size?: MetricSize;
  tone?: TextTone;
  style?: StyleProp<ViewStyle>;
};

const variantBySize = {
  xl: 'metricXL',
  md: 'metric',
  sm: 'metricSmall',
} as const;

export function Metric({
  value,
  label,
  change,
  size = 'md',
  tone = 'primary',
  style,
  ...rest
}: MetricProps) {
  return (
    <View style={[styles.container, style]} {...rest}>
      <Text variant="label">{label}</Text>
      <Text variant={variantBySize[size]} tone={tone}>
        {value}
      </Text>
      {change ? (
        <Text variant="bodySmall" tone="muted">
          {change}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing[1],
  },
});
