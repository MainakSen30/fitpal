import {
  View,
  StyleSheet,
  Alert,
  Linking,
  type TextInputInstance,
} from "react-native";
import * as WebBrowser from "expo-web-browser";
import Constants from "expo-constants";
import { useState, useRef } from "react";
import { router } from "expo-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import axios from "axios";
import { API_URL, publicApi } from "../../src/lib/api";
import { establishPersistedSession } from "../../src/lib/session";
import {
  loginSchema,
  toLoginRequest,
  type LoginForm,
} from "../../src/lib/login";
import {
  AuthBrand,
  AuthButton,
  AuthDivider,
  AuthField,
  AuthFooter,
  AuthHeading,
  AuthPasswordField,
  AuthScreen,
  AuthTextButton,
} from "../../src/components/auth/AuthUI";
import { GoogleMark } from "../../src/components/ui/GoogleMark";
import { ScreenEntrance } from "../../src/components/ui/ScreenEntrance";
import { spacing } from "../../src/theme/tokens";

const GOOGLE_EXCHANGE_CODE_RE = /^[A-Za-z0-9_-]{43}$/;

type GoogleCallback =
  | { kind: "error" }
  | { kind: "missing-code" }
  | { kind: "invalid-code" }
  | { kind: "code"; code: string };

/** Reads a search param from an arbitrary URL (RN has no WHATWG URLSearchParams). */
function paramFromUrl(url: string, key: string): string | null {
  const qIndex = url.indexOf("?");
  if (qIndex === -1) return null;
  for (const part of url
    .slice(qIndex + 1)
    .split("#")[0]
    .split("&")) {
    const [k, v] = part.split("=");
    if (k === key) return decodeURIComponent((v ?? "").replace(/\+/g, " "));
  }
  return null;
}

/** Only the one-time exchange code is accepted; a token in the URL is ignored. */
function parseGoogleCallback(url: string): GoogleCallback {
  if (paramFromUrl(url, "error")) return { kind: "error" };
  const code = paramFromUrl(url, "code");
  if (!code) return { kind: "missing-code" };
  if (!GOOGLE_EXCHANGE_CODE_RE.test(code)) return { kind: "invalid-code" };
  return { kind: "code", code };
}

function exchangeErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error) && error.response?.status === 400) {
    return "That Google Sign-In session has expired or was already used. Please try again.";
  }
  return "Could not complete Google Sign-In. Please try again.";
}

export default function LoginScreen() {
  const [loading, setLoading] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const submittingRef = useRef(false);
  const passwordRef = useRef<TextInputInstance>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginForm) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLoading(true);
    try {
      const response = await publicApi.post(
        "/auth/login",
        toLoginRequest(data),
      );
      const token = response.data?.token;
      if (response.data.user && typeof token === "string" && token) {
        await establishPersistedSession(token, response.data.user);
        router.replace("/(tabs)");
      }
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.error
        : undefined;
      Alert.alert("Error", message || "Login failed");
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  const handleGoogleSignIn = async () => {
    setLoadingGoogle(true);
    // Expo Go claims only "exp"; dev/standalone builds register "fitpal"
    // from app.json. Both are allowlisted by the backend for local development.
    const scheme = Constants.appOwnership === "expo" ? "exp" : "fitpal";
    let callbackUrl: string | null = null;

    // Capture on whichever channel gets there first: the auth-session promise
    // or a deep link that re-opens the app directly.
    const subscription = Linking.addEventListener("url", ({ url }) => {
      if (!callbackUrl && url.startsWith(`${scheme}://auth/callback`)) {
        callbackUrl = url;
      }
    });

    try {
      try {
        const result = await WebBrowser.openAuthSessionAsync(
          `${API_URL}/api/v1/auth/google?scheme=${encodeURIComponent(scheme)}`,
          scheme,
        );
        if (!callbackUrl && result.type === "success") {
          callbackUrl = result.url;
        }
      } catch {
        Alert.alert("Error", "Could not open Google Sign-In");
        return;
      }

      // No callback means the user dismissed the browser; never exchange here.
      if (!callbackUrl) return;

      const outcome = parseGoogleCallback(callbackUrl);
      if (outcome.kind === "error") {
        Alert.alert(
          "Google Sign-In failed",
          "Google did not authorize the session. Please try again.",
        );
        return;
      }
      if (outcome.kind !== "code") {
        Alert.alert(
          "Google Sign-In failed",
          "No valid sign-in link was returned. Please try again.",
        );
        return;
      }

      let token: string;
      try {
        const response = await publicApi.post("/auth/google/exchange", {
          code: outcome.code,
          scheme,
        });
        const candidate = response.data?.token;
        if (typeof candidate !== "string" || !candidate.trim()) {
          Alert.alert(
            "Google Sign-In failed",
            "No session was returned. Please try again.",
          );
          return;
        }
        token = candidate;
      } catch (error) {
        Alert.alert("Google Sign-In failed", exchangeErrorMessage(error));
        return;
      }

      try {
        await establishPersistedSession(token);
      } catch {
        Alert.alert("Error", "Sign-in could not be saved. Please try again.");
        return;
      }
      router.replace("/(tabs)");
    } finally {
      subscription.remove();
      setLoadingGoogle(false);
    }
  };

  return (
    <AuthScreen>
      <ScreenEntrance>
        <AuthBrand />
        <AuthHeading
          title="Sign in to FitPal"
          subtitle="Log your next set and follow your progress."
        />
      </ScreenEntrance>

      <ScreenEntrance delay={80}>
        <View style={styles.form}>
          <Controller
            control={control}
            name="identifier"
            render={({ field: { onChange, value, onBlur } }) => (
              <AuthField
                label="Email or phone"
                placeholder="you@example.com or +14155550123"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="none"
                autoComplete="username"
                keyboardType="email-address"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                error={errors.identifier?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, value, onBlur } }) => (
              <AuthPasswordField
                inputRef={passwordRef}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="none"
                autoComplete="current-password"
                returnKeyType="done"
                onSubmitEditing={() => {
                  handleSubmit(onSubmit)();
                }}
                error={errors.password?.message}
              />
            )}
          />

          <AuthTextButton
            label="Forgot password?"
            href="/(auth)/forgot-password"
          />

          <AuthButton
            title={loading ? "Signing in" : "Sign in"}
            loading={loading}
            onPress={handleSubmit(onSubmit)}
            style={styles.primary}
          />

          <AuthDivider />

          <AuthButton
            title="Continue with Google"
            variant="secondary"
            loading={loadingGoogle}
            onPress={handleGoogleSignIn}
            icon={<GoogleMark size={20} />}
          />
        </View>
      </ScreenEntrance>

      <ScreenEntrance delay={160}>
        <AuthFooter
          prompt="New to FitPal?"
          action="Sign up"
          href="/(auth)/signup"
        />
      </ScreenEntrance>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 20,
    marginTop: spacing.xl,
  },
  primary: {
    marginTop: spacing.sm,
  },
});
