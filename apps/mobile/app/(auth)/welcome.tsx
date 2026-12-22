import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  DevSettings,
  Easing,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { BrandLogo } from '../../src/components/ui/BrandLogo';
import { Button, Heading, Screen, Text } from '../../src/components/primitives';
import { useWelcome } from '../../src/components/welcome/WelcomeProvider';
import {
  fontFamilies,
  spacing,
  ThemeScope,
  themes,
  useReducedMotionPreference,
} from '../../src/theme';

const INK = '#0B0B0B';
const LIME = '#C8FF00';
const PAPER = '#FAF8F5';
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { reducedMotion, resolved: motionResolved } = useReducedMotionPreference();
  const { completed, complete, reset } = useWelcome();
  const params = useLocalSearchParams<{ replay?: string }>();
  const [phase, setPhase] = useState<'intro' | 'choice'>(completed ? 'choice' : 'intro');

  // The longest line is "TRACK YOUR" (10 glyphs); 0.135 keeps it inside the
  // gutters at 320pt while staying oversized on larger phones.
  const statementSize = Math.min(64, Math.max(36, Math.round(width * 0.135)));
  const statementLineHeight = Math.round(statementSize * 0.92);

  const trackX = useRef(new Animated.Value(-width)).current;
  const trackY = useRef(new Animated.Value(-72)).current;
  const trackOpacity = useRef(new Animated.Value(0)).current;
  const ownX = useRef(new Animated.Value(width)).current;
  const ownY = useRef(new Animated.Value(72)).current;
  const ownOpacity = useRef(new Animated.Value(0)).current;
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

  // Development-only replay: clears the welcome key, then reloads so the real
  // intro mounts from its initial values. No session or theme data is touched.
  useEffect(() => {
    if (!__DEV__ || params.replay !== '1' || !completed) return;
    void reset().finally(() => DevSettings.reload());
  }, [params.replay, completed, reset]);

  // The cinematic pass. Native-driven opacity/translate only; reduced motion
  // goes straight to the choice so nothing waits on an animation callback.
  useEffect(() => {
    if (phase !== 'intro' || !motionResolved) return;
    if (reducedMotion) {
      finish();
      return;
    }
    finished.current = false;

    const run = Animated.sequence([
      Animated.delay(200),
      Animated.parallel([
        Animated.timing(trackX, {
          toValue: 0,
          duration: 650,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(trackY, {
          toValue: 0,
          duration: 650,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(trackOpacity, {
          toValue: 1,
          duration: 240,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
      ]),
      Animated.delay(120),
      Animated.parallel([
        Animated.timing(ownX, {
          toValue: 0,
          duration: 650,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(ownY, {
          toValue: 0,
          duration: 650,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(ownOpacity, {
          toValue: 1,
          duration: 240,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
      ]),
      Animated.delay(240),
      Animated.timing(accentScale, {
        toValue: 1,
        duration: 300,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
      Animated.delay(160),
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
    motionResolved,
    finish,
    trackX,
    trackY,
    trackOpacity,
    ownX,
    ownY,
    ownOpacity,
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

      <View style={styles.stage}>
        <View style={styles.statements}>
          <Animated.View
            accessible
            accessibilityLabel="Track your workouts"
            style={[
              styles.statement,
              {
                opacity: trackOpacity,
                transform: [{ translateX: trackX }, { translateY: trackY }],
              },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={[
                styles.statementLine,
                { fontSize: statementSize, lineHeight: statementLineHeight },
              ]}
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
              {
                opacity: ownOpacity,
                transform: [{ translateX: ownX }, { translateY: ownY }],
              },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={[
                styles.statementLine,
                { fontSize: statementSize, lineHeight: statementLineHeight },
              ]}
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
