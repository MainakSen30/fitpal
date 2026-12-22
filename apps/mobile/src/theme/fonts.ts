import { useEffect } from 'react';
import { useFonts } from 'expo-font';

/** Static weight files; alias keys match fontFamilies in typography.ts. */
export const fontSources: Record<string, number> = {
  'SpaceGrotesk-Medium': require('../../assets/fonts/SpaceGrotesk-Medium.ttf'),
  'SpaceGrotesk-Bold': require('../../assets/fonts/SpaceGrotesk-Bold.ttf'),
  'IBMPlexSans-Regular': require('../../assets/fonts/IBMPlexSans-Regular.ttf'),
  'IBMPlexSans-Medium': require('../../assets/fonts/IBMPlexSans-Medium.ttf'),
  'IBMPlexSans-SemiBold': require('../../assets/fonts/IBMPlexSans-SemiBold.ttf'),
  'JetBrainsMono-Medium': require('../../assets/fonts/JetBrainsMono-Medium.ttf'),
  'JetBrainsMono-Bold': require('../../assets/fonts/JetBrainsMono-Bold.ttf'),
};

/**
 * Loads every face at startup. The root layout waits for ready before
 * rendering navigation, so text never swaps families or shifts on load.
 */
export function useAppFonts(): { ready: boolean; error: Error | null } {
  const [loaded, error] = useFonts(fontSources);

  useEffect(() => {
    if (error && __DEV__) {
      console.warn('FitPal fonts failed to load; using system fallback.', error);
    }
  }, [error]);

  return { ready: loaded || error !== null, error };
}
