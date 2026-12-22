import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";
import {
  DEFAULT_THEME_PREFERENCE,
  loadThemePreference,
  persistThemePreference,
  resolveThemeName,
  themes,
  type Theme,
  type ThemePreference,
  type ThemePreferenceStorage,
} from "./theme";

const defaultThemeStorage: ThemePreferenceStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
};

const ThemeContext = createContext<Theme | null>(null);

type ThemePreferenceContextValue = {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  hydrated: boolean;
};

const ThemePreferenceContext =
  createContext<ThemePreferenceContextValue | null>(null);

export function ThemeProvider({
  children,
  storage = defaultThemeStorage,
}: {
  children: ReactNode;
  storage?: ThemePreferenceStorage;
}) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(
    DEFAULT_THEME_PREFERENCE,
  );
  const [hydrated, setHydrated] = useState(false);
  const userChangedRef = useRef(false);

  useEffect(() => {
    let active = true;
    userChangedRef.current = false;
    void loadThemePreference(storage).then((stored) => {
      if (!active) return;
      if (!userChangedRef.current) setPreferenceState(stored);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [storage]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      userChangedRef.current = true;
      setPreferenceState(next);
      void persistThemePreference(storage, next);
    },
    [storage],
  );

  // Resolved theme is one of two stable objects: explicit preferences do not
  // re-render consumers when the system appearance changes.
  const theme = themes[resolveThemeName(preference, systemScheme)];

  const preferenceValue = useMemo(
    () => ({ preference, setPreference, hydrated }),
    [preference, setPreference, hydrated],
  );

  return (
    <ThemePreferenceContext.Provider value={preferenceValue}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </ThemePreferenceContext.Provider>
  );
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("useTheme must be used within a ThemeProvider");
  return theme;
}

/** For boundaries that can render above the provider, like the root ErrorBoundary. */
export function useOptionalTheme(): Theme | null {
  return useContext(ThemeContext);
}

export function ThemeScope({
  theme,
  children,
}: { theme: Theme; children: ReactNode }) {
  return (
    <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
  );
}

export function useThemePreference(): ThemePreferenceContextValue {
  const value = useContext(ThemePreferenceContext);
  if (!value)
    throw new Error("useThemePreference must be used within a ThemeProvider");
  return value;
}
