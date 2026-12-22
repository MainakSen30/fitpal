import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
  type Edge,
} from "react-native-safe-area-context";
import { spacing, useResponsiveLayout, useTheme } from "../../theme";

export type ScreenProps = {
  children: ReactNode;
  scroll?: boolean;
  edges?: readonly Edge[];
  keyboardAvoiding?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  scrollViewProps?: Omit<ScrollViewProps, "style" | "contentContainerStyle">;
  testID?: string;
};

const SCROLL_EDGES: readonly Edge[] = ["top", "left", "right"];
const STATIC_EDGES: readonly Edge[] = ["top", "left", "right", "bottom"];

/**
 * Screen shell for future redesigns: canvas background, safe areas, responsive
 * gutters, optional scrolling and keyboard avoidance. Status bar styling is
 * owned by the root layout so it follows the active theme everywhere.
 */
export function Screen({
  children,
  scroll = true,
  edges,
  keyboardAvoiding = false,
  contentContainerStyle,
  style,
  scrollViewProps,
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { horizontalPadding } = useResponsiveLayout();
  const resolvedEdges = edges ?? (scroll ? SCROLL_EDGES : STATIC_EDGES);

  const contentStyle = {
    paddingHorizontal: horizontalPadding,
    paddingBottom: scroll ? insets.bottom + spacing[6] : spacing[6],
  };

  const content = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[
        styles.scrollContent,
        contentStyle,
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      {...scrollViewProps}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex, contentStyle, contentContainerStyle]}>
      {children}
    </View>
  );

  return (
    <SafeAreaView
      testID={testID}
      edges={[...resolvedEdges]}
      style={[styles.screen, { backgroundColor: colors.canvas }, style]}
    >
      {keyboardAvoiding ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
});
