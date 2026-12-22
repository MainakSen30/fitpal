import type { ErrorBoundaryProps } from "expo-router";
import { AlertTriangle, RotateCcw } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { Button, Heading, Screen, Surface, Text } from "../primitives";
import {
  borderWidths,
  hardShadow,
  spacing,
  themes,
  ThemeScope,
  useOptionalTheme,
  useTheme,
} from "../../theme";

interface ErrorFallbackProps extends ErrorBoundaryProps {
  /** Screen-specific headline; defaults to a generic one. */
  title?: string;
}

function ErrorFallbackContent({
  error,
  retry,
  title = "Something gave out",
}: ErrorFallbackProps) {
  const { colors } = useTheme();
  return (
    <Screen contentContainerStyle={styles.content}>
      <Surface style={styles.card} shadow="lg">
        <View
          style={[
            styles.iconBox,
            {
              backgroundColor: colors.accentHighlight,
              borderColor: colors.borderStrong,
            },
            hardShadow("sm", colors.shadow),
          ]}
        >
          <AlertTriangle
            size={24}
            color={colors.onAccentHighlight}
            strokeWidth={1.5}
          />
        </View>

        <Heading variant="headline">{title}</Heading>
        <Text variant="body" tone="secondary">
          The screen hit an unexpected error. Your saved workouts are safe. Try
          again, and if it keeps happening, restart the app.
        </Text>

        {__DEV__ && error.message ? (
          <Surface
            tone="surface2"
            shadow="none"
            padded={false}
            style={styles.detailCard}
          >
            <Text variant="label" tone="muted">
              Details
            </Text>
            <Text variant="bodySmall" tone="secondary">
              {error.message}
            </Text>
          </Surface>
        ) : null}

        <Button
          title="Try Again"
          fullWidth
          icon={
            <RotateCcw
              size={18}
              color={colors.onAccentPrimary}
              strokeWidth={1.5}
            />
          }
          onPress={() => {
            void retry();
          }}
        />
      </Surface>
    </Screen>
  );
}

/**
 * Full-screen fallback rendered by Expo Router's ErrorBoundary export when a
 * route throws during render. It also works above ThemeProvider with the
 * default light palette.
 */
export function ErrorFallback(props: ErrorFallbackProps) {
  const theme = useOptionalTheme();
  if (theme) return <ErrorFallbackContent {...props} />;
  return (
    <ThemeScope theme={themes.light}>
      <ErrorFallbackContent {...props} />
    </ThemeScope>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: spacing[8],
  },
  card: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    padding: spacing[6],
    gap: spacing[4],
  },
  iconBox: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: borderWidths.control,
    borderRadius: 0,
  },
  detailCard: {
    padding: spacing[4],
    gap: spacing[2],
    borderWidth: borderWidths.chip,
  },
});
