import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Text } from "../primitives";
import { borderWidths, hardShadow, spacing, useTheme } from "../../theme";

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
}

/** Flat FitPal lockup: lime mark tile plus the display wordmark. */
export function BrandLogo({ size = 44, showWordmark = true }: BrandLogoProps) {
  const { colors } = useTheme();
  const glyphSize = Math.round(size * 0.56);
  const wordmarkSize = Math.round(size * 0.82);

  return (
    <View style={styles.row}>
      <View
        style={[
          styles.tile,
          {
            width: size,
            height: size,
            backgroundColor: colors.accentPrimary,
            borderColor: colors.borderStrong,
          },
          hardShadow("sm", colors.shadow),
        ]}
      >
        <Svg width={glyphSize} height={glyphSize} viewBox="0 0 24 24">
          <Path
            fill={colors.onAccentPrimary}
            d="M12.22 2.05c-.32-.23-.74-.23-1.06-.01C9.62 3.12 6.54 5.72 6.54 9.9c0 2.22.89 3.82 1.83 4.96.22.27.18.66-.08.88-.26.21-.65.18-.87-.09-1.12-1.35-2.08-3.21-2.08-5.75 0-.41-.42-.69-.8-.54C3.65 9.77 2 12.3 2 15.17 2 20.04 6.03 24 11 24c5.52 0 10-4.48 10-10 0-4.83-2.88-8.99-6.9-10.95-.38-.19-.83.05-.88.47-.11.96-.54 2.21-1.46 3.11-.27.26-.71.22-.92-.09-.2-.3-.15-.71.12-.96.9-1.03 1.26-2.31 1.26-3.53 0-.01 0 0 0 0z"
          />
        </Svg>
      </View>
      {showWordmark ? (
        <Text
          variant="title"
          style={{
            fontSize: wordmarkSize,
            lineHeight: Math.round(size * 0.92),
            letterSpacing: -0.6,
          }}
        >
          FitPal
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
  },
  tile: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: borderWidths.control,
  },
});
