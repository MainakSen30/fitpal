import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Respects the OS reduced-motion accessibility setting and reports whether the
 * initial read has resolved, so animations can wait instead of starting and
 * being cut short when the setting turns out to be on.
 */
export function useReducedMotionPreference(): {
  reducedMotion: boolean;
  resolved: boolean;
} {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [resolved, setResolved] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!active) return;
        setReducedMotion(enabled);
        setResolved(true);
      })
      .catch(() => {
        if (active) setResolved(true);
      });

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      if (!active) return;
      setReducedMotion(enabled);
      setResolved(true);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return { reducedMotion, resolved };
}

/** Respects the OS reduced-motion accessibility setting. */
export function useReducedMotion(): boolean {
  return useReducedMotionPreference().reducedMotion;
}
