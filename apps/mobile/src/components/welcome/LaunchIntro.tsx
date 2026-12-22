import { useCallback, useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { BrandLogo } from '../ui/BrandLogo';
import { Text } from '../primitives';
import {
  fontFamilies,
  spacing,
  ThemeScope,
  themes,
  useReducedMotionPreference,
} from '../../theme';

const INK = '#0B0B0B';
const LIME = '#C8FF00';
const PAPER = '#FAF8F5';
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/**
 * The approved UI-14 intro. It owns presentation only: completion is reported
 * to the launch coordinator, which waits for session resolution.
 */
export function LaunchIntro({ onFinished }: { onFinished: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { reducedMotion, resolved: motionResolved } = useReducedMotionPreference();

  const statementSize = Math.min(64, Math.max(36, Math.round(width * 0.135)));
  const statementLineHeight = Math.round(statementSize * 0.92);

  const trackX = useRef(new Animated.Value(-width)).current;
  const trackY = useRef(new Animated.Value(-72)).current;
  const trackOpacity = useRef(new Animated.Value(0)).current;
  const ownX = useRef(new Animated.Value(width)).current;
  const ownY = useRef(new Animated.Value(72)).current;
  const ownOpacity = useRef(new Animated.Value(0)).current;
  const accentScale = useRef(new Animated.Value(0)).current;
  const finished = useRef(false);
  const sequence = useRef<Animated.CompositeAnimation | null>(null);

  const notify = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onFinished();
  }, [onFinished]);

  useEffect(() => {
    if (!motionResolved) return;
    if (reducedMotion) {
      trackX.setValue(0);
      trackY.setValue(0);
      trackOpacity.setValue(1);
      ownX.setValue(0);
      ownY.setValue(0);
      ownOpacity.setValue(1);
      accentScale.setValue(1);
      notify();
      return;
    }
    finished.current = false;

    const run = Animated.sequence([
      Animated.delay(200),
      Animated.parallel([
        Animated.timing(trackX, { toValue: 0, duration: 650, easing: EASE_OUT, useNativeDriver: true }),
        Animated.timing(trackY, { toValue: 0, duration: 650, easing: EASE_OUT, useNativeDriver: true }),
        Animated.timing(trackOpacity, { toValue: 1, duration: 240, easing: EASE_OUT, useNativeDriver: true }),
      ]),
      Animated.delay(120),
      Animated.parallel([
        Animated.timing(ownX, { toValue: 0, duration: 650, easing: EASE_OUT, useNativeDriver: true }),
        Animated.timing(ownY, { toValue: 0, duration: 650, easing: EASE_OUT, useNativeDriver: true }),
        Animated.timing(ownOpacity, { toValue: 1, duration: 240, easing: EASE_OUT, useNativeDriver: true }),
      ]),
      Animated.delay(240),
      Animated.timing(accentScale, { toValue: 1, duration: 300, easing: EASE_OUT, useNativeDriver: true }),
      Animated.delay(160),
    ]);

    sequence.current = run;
    run.start(({ finished: didFinish }) => {
      if (didFinish) notify();
    });
    return () => {
      run.stop();
    };
  }, [
    motionResolved,
    reducedMotion,
    notify,
    trackX,
    trackY,
    trackOpacity,
    ownX,
    ownY,
    ownOpacity,
    accentScale,
  ]);

  return (
    <View
      style={[
        styles.intro,
        {
          paddingTop: insets.top + spacing[2],
          paddingBottom: insets.bottom + spacing[4],
        },
      ]}
    >
      <StatusBar style="light" />
      <View style={styles.skipRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Skip introduction"
          hitSlop={4}
          onPress={() => {
            sequence.current?.stop();
            notify();
          }}
          style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
        >
          <Text variant="label" style={{ color: PAPER }}>
            Skip
          </Text>
        </Pressable>
      </View>

      <View style={styles.stage}>
        <View style={styles.statements}>
          <Animated.View
            accessible
            accessibilityLabel="Track your workouts"
            style={[
              styles.statement,
              { opacity: trackOpacity, transform: [{ translateX: trackX }, { translateY: trackY }] },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={[styles.statementLine, { fontSize: statementSize, lineHeight: statementLineHeight }]}
            >
              TRACK YOUR
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              style={[
                styles.statementLine,
                styles.lime,
                { fontSize: statementSize, lineHeight: statementLineHeight },
              ]}
            >
              WORKOUTS
            </Text>
          </Animated.View>

          <Animated.View
            accessible
            accessibilityLabel="Own your progress"
            style={[
              styles.statement,
              styles.statementRight,
              { opacity: ownOpacity, transform: [{ translateX: ownX }, { translateY: ownY }] },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={[styles.statementLine, { fontSize: statementSize, lineHeight: statementLineHeight }]}
            >
              OWN YOUR
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              style={[
                styles.statementLine,
                styles.lime,
                { fontSize: statementSize, lineHeight: statementLineHeight },
              ]}
            >
              PROGRESS
            </Text>
          </Animated.View>
        </View>

        <Animated.View style={[styles.accentLine, { transform: [{ scaleX: accentScale }] }]} />
      </View>

      <View style={styles.logoBottom}>
        <ThemeScope theme={themes.dark}>
          <BrandLogo size={40} />
        </ThemeScope>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  intro: {
    flex: 1,
    backgroundColor: INK,
    paddingHorizontal: spacing[5],
  },
  skipRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  skip: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: spacing[3],
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: PAPER,
  },
  pressed: { opacity: 0.6 },
  stage: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing[6],
  },
  statements: {
    gap: spacing[8],
  },
  statement: {
    alignItems: 'flex-start',
  },
  statementRight: {
    alignItems: 'flex-end',
  },
  statementLine: {
    fontFamily: fontFamilies.display.bold,
    color: PAPER,
    letterSpacing: -1,
    textAlign: 'left',
  },
  lime: {
    color: LIME,
  },
  accentLine: {
    width: '100%',
    height: 4,
    backgroundColor: LIME,
  },
  logoBottom: {
    alignItems: 'center',
    paddingTop: spacing[4],
  },
});
