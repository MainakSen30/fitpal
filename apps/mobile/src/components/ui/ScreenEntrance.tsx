import type React from "react";
import { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { motion, useReducedMotion } from "../../theme";

interface ScreenEntranceProps {
  children: React.ReactNode;
  /** Stagger delay in ms. */
  delay?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Consistent screen/section entrance: short fade and rise, disabled when
 * reduce motion is on. Only opacity and transform animate.
 */
export function ScreenEntrance({
  children,
  delay = 0,
  style,
}: ScreenEntranceProps) {
  const reduceMotion = useReducedMotion();
  const opacity = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const translateY = useRef(new Animated.Value(reduceMotion ? 0 : 8)).current;

  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(1);
      translateY.setValue(0);
      return;
    }
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: motion.durations.entrance,
        delay,
        easing: Easing.bezier(...motion.easing.standard),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: motion.durations.entrance,
        delay,
        easing: Easing.bezier(...motion.easing.standard),
        useNativeDriver: true,
      }),
    ]).start();
  }, [reduceMotion, delay, opacity, translateY]);

  if (reduceMotion) {
    return <View style={style}>{children}</View>;
  }

  return (
    <Animated.View
      style={[style, styles.base, { opacity, transform: [{ translateY }] }]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {},
});
