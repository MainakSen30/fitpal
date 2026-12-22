/**
 * Spacing, border, shadow, dimension and layering tokens.
 * Base unit: 4px. Corners stay square (2px only for dense data).
 */

export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
  20: 80,
  24: 96,
  32: 128,
} as const;

export const borderWidths = {
  hairline: 1,
  chip: 2,
  control: 3,
  card: 4,
} as const;

export const radii = {
  none: 0,
  data: 2,
} as const;

export const shadowOffsets = {
  sm: 2,
  md: 3,
  lg: 4,
  xl: 6,
  hero: 8,
} as const;

export type ShadowSize = keyof typeof shadowOffsets;

/** Hard offset shadow; pass theme.colors.shadow so dark mode gets cream shadows. */
export function hardShadow(size: ShadowSize, color: string): { boxShadow: string } {
  const offset = shadowOffsets[size];
  return { boxShadow: `${offset}px ${offset}px 0px ${color}` };
}

export const componentSizes = {
  touchTarget: 44,
  controlHeight: { sm: 44, md: 48, lg: 56 },
  icon: { sm: 16, md: 20, lg: 24 },
  progressHeight: 12,
} as const;

export const breakpoints = {
  compact: 360,
  tablet: 768,
} as const;

export const screenPadding = {
  compact: 16,
  regular: 20,
  tablet: 32,
} as const;

export type LayoutSize = keyof typeof screenPadding;

export function resolveLayoutSize(width: number): LayoutSize {
  if (width < breakpoints.compact) return 'compact';
  if (width >= breakpoints.tablet) return 'tablet';
  return 'regular';
}

export const layers = {
  base: 0,
  raised: 1,
  sticky: 10,
  overlay: 20,
  modal: 30,
  toast: 40,
} as const;
