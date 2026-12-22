import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, usePathname } from "expo-router";
import { Pause, Timer } from "lucide-react-native";
import {
  formatRestTimerRemaining,
  shouldShowRestTimerPill,
  useRestTimerOptional,
} from "../../lib/rest-timer-provider";
import { getRestTimerHydrationUi } from "../../lib/rest-timer-ui";
import {
  borderWidths,
  componentSizes,
  hardShadow,
  radii,
  spacing,
  useTheme,
} from "../../theme";
import { Text } from "../primitives";
import { TAB_BAR_CLEARANCE } from "../navigation/FloatingTabBar";

export function RestTimerPill() {
  const timer = useRestTimerOptional();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  if (!timer) return null;
  if (!getRestTimerHydrationUi(timer.hydrationStatus).pillVisible) return null;
  if (!shouldShowRestTimerPill(timer.status)) return null;

  const isWorkout = pathname === "/workout" || pathname === "/(tabs)/workout";
  const remaining =
    timer.status === "complete"
      ? "Done"
      : formatRestTimerRemaining(timer.remainingMs);
  const label =
    timer.status === "complete"
      ? "Rest complete. Open workout timer"
      : timer.status === "paused"
        ? `Rest paused ${remaining}. Open workout timer`
        : `Rest timer ${remaining}. Open workout timer`;

  const complete = timer.status === "complete";
  const paused = timer.status === "paused";
  const foreground = complete
    ? colors.onAccentPrimary
    : paused
      ? colors.onAccentHighlight
      : colors.textPrimary;
  const background = complete
    ? colors.accentPrimary
    : paused
      ? colors.accentHighlight
      : colors.surface1;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        { right: spacing[4], bottom: insets.bottom + TAB_BAR_CLEARANCE },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => {
          if (!isWorkout) router.navigate("/(tabs)/workout");
        }}
        style={({ pressed }) => [
          styles.pill,
          {
            backgroundColor: background,
            borderColor: colors.borderStrong,
          },
          hardShadow("sm", colors.shadow),
          pressed && styles.pressed,
        ]}
      >
        {paused ? (
          <Pause size={14} color={foreground} strokeWidth={2} />
        ) : (
          <Timer size={14} color={foreground} strokeWidth={2} />
        )}
        <Text variant="label" style={{ color: foreground }}>
          {paused ? "Paused" : "Rest"}
        </Text>
        <Text variant="label" style={[styles.time, { color: foreground }]}>
          {remaining}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    alignItems: "flex-end",
  },
  pill: {
    minHeight: componentSizes.touchTarget,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radii.none,
    borderWidth: borderWidths.control,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
  },
  pressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  time: {
    fontVariant: ["tabular-nums"],
  },
});
