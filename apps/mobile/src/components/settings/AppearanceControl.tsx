import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Check } from "lucide-react-native";
import { Heading, Surface, Text } from "../primitives";
import {
  borderWidths,
  componentSizes,
  hardShadow,
  radii,
  spacing,
  useTheme,
  useThemePreference,
  type ThemePreference,
} from "../../theme";

const OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

/** Device-local appearance selector; ThemeProvider persists the choice. */
export function AppearanceControl() {
  const { colors } = useTheme();
  const { preference, setPreference } = useThemePreference();
  const [focused, setFocused] = useState<ThemePreference | null>(null);
  const currentLabel =
    OPTIONS.find((option) => option.value === preference)?.label ?? "Light";

  return (
    <Surface style={styles.card} shadow="lg">
      <View style={styles.header}>
        <Heading variant="subtitle">Appearance</Heading>
        <Text variant="bodySmall" tone="secondary">
          Choose how FitPal looks on this device.
        </Text>
      </View>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Appearance"
        style={styles.options}
      >
        {OPTIONS.map((option) => {
          const active = preference === option.value;
          const isFocused = focused === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={`${option.label} appearance`}
              accessibilityState={{ checked: active, selected: active }}
              onFocus={() => setFocused(option.value)}
              onBlur={() =>
                setFocused((current) =>
                  current === option.value ? null : current,
                )
              }
              onPress={() => setPreference(option.value)}
              style={({ pressed }) => [
                styles.option,
                {
                  backgroundColor: active
                    ? colors.accentPrimary
                    : colors.surface2,
                  borderColor: colors.borderStrong,
                },
                active ? hardShadow("sm", colors.shadow) : null,
                isFocused && {
                  outlineWidth: borderWidths.control,
                  outlineOffset: 2,
                  outlineStyle: "solid",
                  outlineColor: colors.focusRing,
                },
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.optionLabel}>
                {active ? (
                  <Check
                    size={16}
                    color={colors.onAccentPrimary}
                    strokeWidth={2.5}
                  />
                ) : null}
                <Text
                  variant="label"
                  style={{
                    color: active ? colors.onAccentPrimary : colors.textPrimary,
                  }}
                >
                  {option.label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">
        Selected: {currentLabel}
      </Text>
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing[4],
    gap: spacing[3],
  },
  header: {
    gap: spacing[1],
  },
  options: {
    flexDirection: "row",
    gap: spacing[2],
  },
  option: {
    flex: 1,
    minHeight: componentSizes.touchTarget,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[2],
  },
  optionLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1],
  },
  pressed: {
    opacity: 0.75,
  },
});
