/**
 * FitPal mobile theme tokens (UI-07).
 * Approved neo-brutalist identity shared with apps/web/app/globals.css.
 * Light is the default; dark is an explicit override or system preference.
 */

export const accentColors = {
  primary: '#C8FF00', // Electric lime
  secondary: '#FF5A36', // Coral
  tertiary: '#2B59FF', // Cobalt
  highlight: '#FFE600', // Yellow
  paper: '#FAF8F5',
  ink: '#0B0B0B',
  black: '#000000',
  white: '#FFFFFF', // Text on cobalt only
} as const;

export type ThemeName = 'light' | 'dark';
export type ThemePreference = 'light' | 'dark' | 'system';

export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'light';
export const THEME_STORAGE_KEY = 'fitpal-theme';

export type ThemeColors = {
  canvas: string;
  surface1: string;
  surface2: string;
  surface3: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textDisabled: string;
  textInverse: string;
  ink: string;
  borderStrong: string;
  borderSubtle: string;
  divider: string;
  focusRing: string;
  accentPrimary: string;
  accentSecondary: string;
  accentTertiary: string;
  accentHighlight: string;
  onAccentPrimary: string;
  onAccentSecondary: string;
  onAccentTertiary: string;
  onAccentHighlight: string;
  link: string;
  stateSuccess: string;
  stateWarning: string;
  stateDanger: string;
  /** Coral shade that stays AA-readable as text on this theme's surfaces. */
  stateDangerText: string;
  stateInfo: string;
  overlay: string;
  shadow: string;
};

export type Theme = {
  name: ThemeName;
  colors: ThemeColors;
  statusBarStyle: 'light' | 'dark';
};

const lightColors: ThemeColors = {
  canvas: '#FAF8F5',
  surface1: '#FFFFFF',
  surface2: '#F1EDE6',
  surface3: '#E6E1D8',
  textPrimary: '#111111',
  textSecondary: '#4A4A4A',
  textMuted: '#575757',
  textDisabled: '#8F8A80',
  textInverse: '#FAF8F5',
  ink: '#000000',
  borderStrong: '#000000',
  borderSubtle: 'rgba(0, 0, 0, 0.16)',
  divider: 'rgba(0, 0, 0, 0.12)',
  focusRing: '#000000',
  accentPrimary: accentColors.primary,
  accentSecondary: accentColors.secondary,
  accentTertiary: accentColors.tertiary,
  accentHighlight: accentColors.highlight,
  onAccentPrimary: accentColors.black,
  onAccentSecondary: accentColors.black,
  onAccentTertiary: accentColors.white,
  onAccentHighlight: accentColors.black,
  link: '#2B59FF',
  stateSuccess: accentColors.primary,
  stateWarning: accentColors.highlight,
  stateDanger: accentColors.secondary,
  stateDangerText: '#B8320F',
  stateInfo: accentColors.tertiary,
  overlay: 'rgba(0, 0, 0, 0.55)',
  shadow: accentColors.black,
};

const darkColors: ThemeColors = {
  canvas: '#0B0B0B',
  surface1: '#141414',
  surface2: '#1C1C1C',
  surface3: '#262626',
  textPrimary: '#FAF8F5',
  textSecondary: '#C9C5BD',
  textMuted: '#8A8A8A',
  textDisabled: '#5C5C5C',
  textInverse: '#0B0B0B',
  ink: '#FAF8F5',
  borderStrong: '#FAF8F5',
  borderSubtle: 'rgba(250, 248, 245, 0.16)',
  divider: 'rgba(250, 248, 245, 0.12)',
  focusRing: '#FAF8F5',
  accentPrimary: accentColors.primary,
  accentSecondary: accentColors.secondary,
  accentTertiary: accentColors.tertiary,
  accentHighlight: accentColors.highlight,
  onAccentPrimary: accentColors.black,
  onAccentSecondary: accentColors.black,
  onAccentTertiary: accentColors.white,
  onAccentHighlight: accentColors.black,
  link: '#6B8AFF',
  stateSuccess: accentColors.primary,
  stateWarning: accentColors.highlight,
  stateDanger: accentColors.secondary,
  stateDangerText: accentColors.secondary,
  stateInfo: '#6B8AFF',
  overlay: 'rgba(0, 0, 0, 0.70)',
  shadow: '#FAF8F5', // Cream-toned hard shadows in dark mode
};

/** Stable objects so theme switches do not churn context consumers unnecessarily. */
export const themes: Record<ThemeName, Theme> = {
  light: { name: 'light', colors: lightColors, statusBarStyle: 'dark' },
  dark: { name: 'dark', colors: darkColors, statusBarStyle: 'light' },
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** Anything missing or unrecognised falls back to the first-time default, light. */
export function parseStoredThemePreference(value: string | null): ThemePreference {
  return isThemePreference(value) ? value : DEFAULT_THEME_PREFERENCE;
}

export function resolveThemeName(
  preference: ThemePreference,
  systemScheme: string | null | undefined,
): ThemeName {
  if (preference === 'system') return systemScheme === 'dark' ? 'dark' : 'light';
  return preference;
}

export function resolveTheme(
  preference: ThemePreference,
  systemScheme: string | null | undefined,
): Theme {
  return themes[resolveThemeName(preference, systemScheme)];
}

export type ThemePreferenceStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export async function loadThemePreference(storage: ThemePreferenceStorage): Promise<ThemePreference> {
  try {
    return parseStoredThemePreference(await storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export async function persistThemePreference(
  storage: ThemePreferenceStorage,
  preference: ThemePreference,
): Promise<boolean> {
  try {
    await storage.setItem(THEME_STORAGE_KEY, preference);
    return true;
  } catch {
    return false;
  }
}
