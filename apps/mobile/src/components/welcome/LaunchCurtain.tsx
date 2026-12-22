import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { appLaunchCycle, consumeLaunch, resolveLaunchState } from '../../lib/launch';
import { resolveSessionGateBoundary, useSessionSnapshot } from '../../lib/session';
import { LaunchIntro } from './LaunchIntro';

/**
 * Root-level cold-launch curtain. It shows the cinematic intro on the first
 * mount of a JS process, then waits for both the animation and session
 * resolution before revealing the already-routed screen underneath.
 */
export function LaunchCurtain() {
  const [active] = useState(() => consumeLaunch(appLaunchCycle));
  const [introDone, setIntroDone] = useState(!active);
  const [dismissed, setDismissed] = useState(!active);
  const opacity = useRef(new Animated.Value(1)).current;
  const boundary = resolveSessionGateBoundary(useSessionSnapshot());
  const sessionReady = boundary.kind !== 'loading';
  const state = resolveLaunchState({ introDone, sessionReady });

  const onIntroFinished = useCallback(() => setIntroDone(true), []);

  useEffect(() => {
    if (state !== 'complete') return;
    const run = Animated.timing(opacity, {
      toValue: 0,
      duration: 260,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) setDismissed(true);
    });
    return () => run.stop();
  }, [state, opacity]);

  if (!active || dismissed) return null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.curtain, { opacity }]}>
      <LaunchIntro onFinished={onIntroFinished} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  curtain: {
    zIndex: 100,
    elevation: 100,
  },
});
