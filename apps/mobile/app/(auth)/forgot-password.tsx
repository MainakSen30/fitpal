import { useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { router } from "expo-router";
import { Mail } from "lucide-react-native";
import {
  AuthBrand,
  AuthButton,
  AuthField,
  AuthHeading,
  AuthScreen,
  AuthTextButton,
} from "../../src/components/auth/AuthUI";
import { ScreenEntrance } from "../../src/components/ui/ScreenEntrance";
import { publicApi } from "../../src/lib/api";
import { createRecoveryPost, sendRecoveryCode } from "../../src/lib/recovery";
import { spacing, useTheme } from "../../src/theme";

const recoveryPost = createRecoveryPost(publicApi);

export default function ForgotPasswordScreen() {
  const { colors } = useTheme();
  const [identifier, setIdentifier] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sendingRef = useRef(false);

  const onSubmit = async () => {
    if (sendingRef.current) return;
    const value = identifier.trim();
    if (!value) {
      setError("Enter your email or phone number.");
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      const result = await sendRecoveryCode(value, recoveryPost);
      if (result.kind === "sent") {
        router.push({
          pathname: "/(auth)/verify-recovery",
          params: { identifier: value },
        });
        return;
      }
      setError(result.message);
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  };

  return (
    <AuthScreen>
      <ScreenEntrance>
        <AuthBrand />
        <AuthHeading
          title="Reset your password"
          subtitle="Enter the email or phone tied to your account. We'll send a code to its verified email."
        />
      </ScreenEntrance>

      <ScreenEntrance delay={80}>
        <AuthField
          label="Email or phone"
          value={identifier}
          onChangeText={(value) => {
            setIdentifier(value);
            setError(null);
          }}
          placeholder="you@example.com or +14155550123"
          leftAccessory={
            <Mail size={18} color={colors.textMuted} strokeWidth={1.6} />
          }
          autoCapitalize="none"
          keyboardType="email-address"
          returnKeyType="done"
          onSubmitEditing={onSubmit}
          error={error ?? undefined}
        />

        <AuthButton
          title={sending ? "Sending code" : "Send code"}
          loading={sending}
          disabled={sending}
          onPress={onSubmit}
          style={styles.cta}
        />

        <AuthTextButton label="Back to sign in" href="/(auth)/login" />
      </ScreenEntrance>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  cta: {
    marginTop: spacing[4],
  },
});
