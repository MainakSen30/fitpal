import type React from "react";
import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text as RNText,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  borderWidths,
  componentSizes,
  hardShadow,
  radii,
  spacing,
  typography,
  useTheme,
} from "../../theme";

/** Height the bar occupies above the bottom safe-area inset. */
export const TAB_BAR_CLEARANCE = 78;

/** Shape of the tab bar props supplied by expo-router's bottom tabs. */
type TabBarProps = {
  state: {
    index: number;
    routes: { key: string; name: string; params?: object }[];
  };
  descriptors: Record<
    string,
    {
      options: {
        title?: string;
        tabBarAccessibilityLabel?: string;
        tabBarIcon?: (props: {
          focused: boolean;
          color: string;
          size: number;
        }) => React.ReactNode;
      };
    }
  >;
  navigateToTab: (routeKey: string) => void;
};

/**
 * Theme-aware neo-brutalist tab bar: square bordered surface, hard offset
 * shadow, lime active tile, and 48px touch targets.
 */
export function FloatingTabBar({
  state,
  descriptors,
  navigateToTab,
}: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  return (
    <View
      pointerEvents="box-none"
      style={
        [
          styles.wrapper,
          {
            bottom: insets.bottom + spacing[2],
            paddingHorizontal: spacing[4],
          },
        ] as StyleProp<ViewStyle>
      }
    >
      <View
        accessibilityRole="tablist"
        style={[
          styles.bar,
          {
            backgroundColor: colors.surface1,
            borderColor: colors.borderStrong,
          },
          hardShadow("md", colors.shadow),
        ]}
      >
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const isFocused = state.index === index;
          const isKeyboardFocused = focusedKey === route.key;
          const foreground = isFocused
            ? colors.onAccentPrimary
            : colors.textSecondary;

          const onPress = () => {
            if (!isFocused) {
              navigateToTab(route.key);
            }
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={
                options.tabBarAccessibilityLabel ?? options.title ?? route.name
              }
              hitSlop={4}
              onFocus={() => setFocusedKey(route.key)}
              onBlur={() =>
                setFocusedKey((current) =>
                  current === route.key ? null : current,
                )
              }
              onPress={onPress}
              style={({ pressed }) => [
                styles.tab,
                isFocused && {
                  backgroundColor: colors.accentPrimary,
                  borderColor: colors.borderStrong,
                },
                !isFocused && styles.tabInactive,
                isKeyboardFocused && {
                  outlineWidth: borderWidths.control,
                  outlineOffset: 1,
                  outlineStyle: "solid",
                  outlineColor: colors.focusRing,
                },
                pressed && styles.tabPressed,
              ]}
            >
              {options.tabBarIcon?.({
                color: foreground,
                size: 20,
                focused: isFocused,
              })}
              <RNText
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  styles.label,
                  typography.caption,
                  {
                    color: isFocused
                      ? colors.onAccentPrimary
                      : colors.textMuted,
                  },
                ]}
              >
                {options.title ?? route.name}
              </RNText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    left: 0,
    right: 0,
    padding: 0,
  },
  bar: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing[1],
    padding: spacing[1],
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
  },
  tab: {
    flex: 1,
    minHeight: componentSizes.controlHeight.md,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: spacing[1],
    paddingHorizontal: spacing[1],
    borderRadius: radii.none,
    borderWidth: borderWidths.control,
    borderColor: "transparent",
  },
  tabInactive: {
    backgroundColor: "transparent",
  },
  tabPressed: {
    opacity: 0.7,
  },
  label: {
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.4,
  },
});
