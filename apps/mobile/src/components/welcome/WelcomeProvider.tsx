import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  loadWelcomeCompletion,
  persistWelcomeCompletion,
  removeWelcomeCompletion,
  type WelcomeStorage,
} from '../../lib/welcome';

const defaultWelcomeStorage: WelcomeStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

type WelcomeContextValue = {
  completed: boolean;
  hydrated: boolean;
  complete: () => void;
  /** Development replay: clears only the welcome key. */
  reset: () => Promise<boolean>;
};

const WelcomeContext = createContext<WelcomeContextValue | null>(null);

/**
 * Hydrates the one-time welcome flag before navigation renders, so an already
 * authenticated or already-introduced user never sees the intro flash.
 */
export function WelcomeProvider({
  children,
  storage = defaultWelcomeStorage,
}: {
  children: ReactNode;
  storage?: WelcomeStorage;
}) {
  const [completed, setCompleted] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    void loadWelcomeCompletion(storage).then((value) => {
      if (!active) return;
      setCompleted(value);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [storage]);

  const complete = useCallback(() => {
    setCompleted(true);
    void persistWelcomeCompletion(storage);
  }, [storage]);

  const reset = useCallback(async () => {
    setCompleted(false);
    return removeWelcomeCompletion(storage);
  }, [storage]);

  const value = useMemo(
    () => ({ completed, hydrated, complete, reset }),
    [completed, hydrated, complete, reset],
  );

  return <WelcomeContext.Provider value={value}>{children}</WelcomeContext.Provider>;
}

export function useWelcome(): WelcomeContextValue {
  const value = useContext(WelcomeContext);
  if (!value) throw new Error('useWelcome must be used within a WelcomeProvider');
  return value;
}
