import type { TextStyle } from 'react-native';

/**
 * Approved mobile type scale, derived from the web tokens in
 * apps/web/app/globals.css. Each weight is its own loaded family alias:
 * never add fontWeight on top of these families or React Native may
 * synthesise a bold face.
 */

export const fontFamilies = {
  display: {
    medium: 'SpaceGrotesk-Medium',
    bold: 'SpaceGrotesk-Bold',
  },
  body: {
    regular: 'IBMPlexSans-Regular',
    medium: 'IBMPlexSans-Medium',
    semibold: 'IBMPlexSans-SemiBold',
  },
  mono: {
    medium: 'JetBrainsMono-Medium',
    bold: 'JetBrainsMono-Bold',
  },
} as const;

export const fontFamilyAliases = [
  fontFamilies.display.medium,
  fontFamilies.display.bold,
  fontFamilies.body.regular,
  fontFamilies.body.medium,
  fontFamilies.body.semibold,
  fontFamilies.mono.medium,
  fontFamilies.mono.bold,
] as const;

export const fontWeightMapping = {
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
} as const;

export type TypographyVariant =
  | 'displayXL'
  | 'display'
  | 'headline'
  | 'title'
  | 'subtitle'
  | 'item'
  | 'bodyLarge'
  | 'body'
  | 'bodySmall'
  | 'labelLarge'
  | 'label'
  | 'caption'
  | 'metricXL'
  | 'metric'
  | 'metricSmall';

const tabular = ['tabular-nums'] as const;

export const typography: Record<TypographyVariant, TextStyle> = {
  displayXL: {
    fontFamily: fontFamilies.display.bold,
    fontSize: 48,
    lineHeight: 41,
    letterSpacing: -2.64,
  },
  display: {
    fontFamily: fontFamilies.display.bold,
    fontSize: 40,
    lineHeight: 36,
    letterSpacing: -1.8,
  },
  headline: {
    fontFamily: fontFamilies.display.bold,
    fontSize: 32,
    lineHeight: 31,
    letterSpacing: -1.28,
  },
  title: {
    fontFamily: fontFamilies.display.bold,
    fontSize: 24,
    lineHeight: 26,
    letterSpacing: -0.6,
  },
  subtitle: {
    fontFamily: fontFamilies.display.bold,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.4,
  },
  item: {
    fontFamily: fontFamilies.display.bold,
    fontSize: 18,
    lineHeight: 23,
    letterSpacing: -0.27,
  },
  bodyLarge: {
    fontFamily: fontFamilies.body.regular,
    fontSize: 18,
    lineHeight: 26,
    letterSpacing: 0,
  },
  body: {
    fontFamily: fontFamilies.body.regular,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0,
  },
  bodySmall: {
    fontFamily: fontFamilies.body.regular,
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0,
  },
  labelLarge: {
    fontFamily: fontFamilies.mono.bold,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: 0.56,
    textTransform: 'uppercase',
    fontVariant: [...tabular],
  },
  label: {
    fontFamily: fontFamilies.mono.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontVariant: [...tabular],
  },
  caption: {
    fontFamily: fontFamilies.mono.medium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.66,
    textTransform: 'uppercase',
    fontVariant: [...tabular],
  },
  metricXL: {
    fontFamily: fontFamilies.mono.bold,
    fontSize: 44,
    lineHeight: 41,
    letterSpacing: -0.88,
    fontVariant: [...tabular],
  },
  metric: {
    fontFamily: fontFamilies.mono.bold,
    fontSize: 28,
    lineHeight: 28,
    letterSpacing: -0.28,
    fontVariant: [...tabular],
  },
  metricSmall: {
    fontFamily: fontFamilies.mono.bold,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: 0,
    fontVariant: [...tabular],
  },
};
