import { useWindowDimensions } from 'react-native';
import { resolveLayoutSize, screenPadding } from './layout';

/** Responsive layout values for phone, small phone and tablet widths. */
export function useResponsiveLayout() {
  const { width, height } = useWindowDimensions();
  const size = resolveLayoutSize(width);
  return {
    width,
    height,
    size,
    horizontalPadding: screenPadding[size],
    isCompact: size === 'compact',
    isTablet: size === 'tablet',
  };
}
