import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { BrandLogo } from '../../src/components/ui/BrandLogo';
import { Button, Heading, Screen, Text } from '../../src/components/primitives';
import { useWelcome } from '../../src/components/welcome/WelcomeProvider';
import {
  fontFamilies,
  spacing,
  ThemeScope,
  themes,
  useReducedMotion,
} from '../../src/theme';

const INK = '#0B0B0B';
const LIME = '#C8FF00';
const PAPER = '#FAF8F5';
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const OWN_WORDS = ['OWN', 'YOUR', 'PROGRESS'] as const;

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const { completed, complete } = useWelcome();
  const [phase, setPhase] = useState<'intro' | 'choice'>(completed ? 'choice' : 'intro');

  const taglineSize = Math.min(34, Math.max(22, Math.round(width * 0.075)));
  const ownSize = Math.round(taglineSize * 0.64);

  const leftX = useRef(new Animated.Value(-width * 0.85)).current;
  const rightX = useRef(new Animated.Value(width * 0.85)).current;
  const leftOpacity = useRef(new Animated.Value(0)).current;
  const rightOpacity = useRef(new Animated.Value(0)).current;
  const wordProgress = useRef(OWN_WORDS.map(() => new Animated.Value(0))).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoY = useRef(new Animated.Value(10)).current;
  const accentScale = useRef(new Animated.Value(0)).current;
  const choiceOpacity = useRef(new Animated.Value(0)).current;
  const choiceActions = useRef([new Animated.Value(0), new Animated.Value(0)]).current;
  const finished = useRef(false);
  const sequence = useRef<Animated.CompositeAnimation | null>(null);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    complete();
    setPhase('choice');
  }, [complete]);

  // The cinematic pass. Native-driven opacity/translate only; reduced motion
  // goes straight to the choice so nothing waits on an animation callback.
  useEffect(() => {
    if (phase !== 'intro') return;
    if (reducedMotion) {
      finish();
      return;
    }

    const run = Animated.sequence([
      Animated.delay(260),
      Animated.parallel([
        Animated.timing(leftX, {
          toValue: 0,
          duration: 720,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(rightX, {
          toValue: 0,
          duration: 720,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(leftOpacity, {
          toValue: 1,
          duration: 340,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(rightOpacity, {
          toValue: 1,
          duration: 340,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
      ]),
      Animated.stagger(
        110,
        wordProgress.map((value) =>
          Animated.timing(value, {
            toValue: 1,
            duration: 320,
            easing: EASE_OUT,
            useNativeDriver: true,
          }),
        ),
      ),
      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 320,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(logoY, {
          toValue: 0,
          duration: 320,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
      ]),
      Animated.delay(300),
      Animated.timing(accentScale, {
        toValue: 1,
        duration: 300,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
      Animated.delay(140),
    ]);

    sequence.current = run;
    run.start(({ finished: didFinish }) => {
      if (didFinish) finish();
    });
    return () => {
      run.stop();
    };
  }, [
    phase,
    reducedMotion,
    finish,
    leftX,
    rightX,
    leftOpacity,
    rightOpacity,
    wordProgress,
    logoOpacity,
    logoY,
    accentScale,
  ]);

  // Choice entrance: one fade for the screen, a short stagger for its actions.
  useEffect(() => {
    if (phase !== 'choice') return;
    if (reducedMotion) {
      choiceOpacity.setValue(1);
      for (const value of choiceActions) value.setValue(1);
      return;
    }
    const run = Animated.sequence([
      Animated.timing(choiceOpacity, {
        toValue: 1,
        duration: 280,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
      Animated.stagger(
        80,
        choiceActions.map((value) =>
          Animated.timing(value, {
            toValue: 1,
            duration: 220,
            easing: EASE_OUT,
            useNativeDriver: true,
          }),
        ),
      ),
    ]);
    run.start();
    return () => {
      run.stop();
    };
  }, [phase, reducedMotion, choiceOpacity, choiceActions]);

  const onSkip = () => {
    sequence.current?.stop();
    finish();
  };

  if (phase === 'choice') {
    return (
      <Animated.View style={[styles.flex, { opacity: choiceOpacity }]}>
        <AuthChoice
          actions={choiceActions}
          onCreate={() => router.push('/(auth)/signup')}
          onSignIn={() => router.push('/(auth)/login')}
        />
      </Animated.View>
    );
  }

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
      {/* The intro is a fixed black canvas, so the status bar must stay light in both themes. */}
      <StatusBar style="light" />
      <View style={styles.skipRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Skip introduction"
          hitSlop={4}
          onPress={onSkip}
          style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
        >
          <Text variant="label" style={{ color: PAPER }}>
            Skip
          </Text>
        </Pressable>
      </View>

      <View style={styles.stage} accessible accessibilityLabel="FitPal. Track your workouts. Own your progress.">
        <View style={styles.taglineClip}>
          <View style={styles.taglineRow}>
            <Animated.Text
              maxFontSizeMultiplier={1.4}
              style={[
                styles.tagline,
                { fontSize: taglineSize, lineHeight: Math.round(taglineSize * 1.06) },
                { opacity: leftOpacity, transform: [{ translateX: leftX }] },
              ]}
            >
              TRACK YOUR
            </Animated.Text>
            <Animated.Text
              maxFontSizeMultiplier={1.4}
              style={[
                styles.tagline,
                { fontSize: taglineSize, lineHeight: Math.round(taglineSize * 1.06) },
                { opacity: rightOpacity, transform: [{ translateX: rightX }] },
              ]}
            >
              WORKOUTS
            </Animated.Text>
          </View>
        </View>

        <View style={styles.ownRow}>
          {OWN_WORDS.map((word, index) => (
            <Animated.Text
              key={word}
              maxFontSizeMultiplier={1.4}
              style={[
                styles.own,
                {
                  fontSize: ownSize,
                  lineHeight: Math.round(ownSize * 1.12),
                  color: index === 1 ? PAPER : LIME,
                  opacity: wordProgress[index],
                  transform: [
                    {
                      translateY: wordProgress[index].interpolate({
                        inputRange: [0, 1],
                        outputRange: [12, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              {word}
            </Animated.Text>
          ))}
        </View>

        <Animated.View
          style={[styles.logo, { opacity: logoOpacity, transform: [{ translateY: logoY }] }]}
        >
          <ThemeScope theme={themes.dark}>
            <BrandLogo size={40} />
          </ThemeScope>
        </Animated.View>

        <Animated.View style={[styles.accentLine, { transform: [{ scaleX: accentScale }] }]} />
      </View>
    </View>
  );
}

function AuthChoice({
  actions,
  onCreate,
  onSignIn,
}: {
  actions: Animated.Value[];
  onCreate: () => void;
  onSignIn: () => void;
}) {
  return (
    <Screen contentContainerStyle={styles.choiceContent}>
      <View style={styles.choiceHeader}>
        <BrandLogo size={44} />
        <Text variant="label" tone="muted" style={styles.choiceEyebrow}>
          Welcome
        </Text>
        <Heading variant="display">Your training starts here</Heading>
        <Text variant="body" tone="secondary">
          Track your workouts. Own your progress.
        </Text>
      </View>

      <View style={styles.choiceFooter}>
        <View style={styles.choiceActions}>
          {[
            { key: 'create', title: 'Create account', onPress: onCreate, variant: 'primary' as const },
            { key: 'signin', title: 'Sign in', onPress: onSignIn, variant: 'secondary' as const },
          ].map((action, index) => (
            <Animated.View
              key={action.key}
              style={{
                opacity: actions[index],
                transform: [
                  {
                    translateY: actions[index].interpolate({
                      inputRange: [0, 1],
                      outputRange: [16, 0],
                    }),
                  },
                ],
              }}
            >
              <Button
                title={action.title}
                variant={action.variant}
                onPress={action.onPress}
                fullWidth
              />
            </Animated.View>
          ))}
        </View>

        <Text variant="caption" tone="muted" style={styles.choiceHint}>
          Signing in keeps your saved routines and history on every device
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
    alignItems: 'center',
    gap: spacing[2],
  },
  taglineClip: {
    width: '100%',
    overflow: 'hidden',
    paddingVertical: spacing[1],
  },
  taglineRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'baseline',
    gap: spacing[2],
  },
  tagline: {
    fontFamily: fontFamilies.display.bold,
    color: PAPER,
    letterSpacing: -0.4,
  },
  ownRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'baseline',
    gap: spacing[2],
  },
  own: {
    fontFamily: fontFamilies.display.bold,
    letterSpacing: -0.2,
  },
  logo: {
    marginTop: spacing[6],
  },
  accentLine: {
    marginTop: spacing[6],
    width: '100%',
    height: 4,
    backgroundColor: LIME,
  },
  choiceContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingTop: spacing[8],
    paddingBottom: spacing[8],
  },
  choiceHeader: {
    gap: spacing[3],
  },
  choiceEyebrow: {
    marginTop: spacing[4],
  },
  choiceFooter: {
    gap: spacing[4],
  },
  choiceActions: {
    gap: spacing[3],
  },
  choiceHint: {
    textAlign: 'center',
  },
});
