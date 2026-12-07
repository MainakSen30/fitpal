import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RotateCcw } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppBackground } from "./ui/AppBackground";
import { BrandLogo } from "./ui/BrandLogo";
import { GlassCard } from "./ui/GlassCard";
import { GradientText } from "./ui/GradientText";
import { PrimaryButton } from "./ui/PrimaryButton";
import { canEnterOfflineRecovery } from "../lib/offline-recovery-session";
import {
  resolveSessionGateView,
  session,
  useSessionSnapshot,
  type SessionErrorReason,
} from "../lib/session";
import { colors, glow, radii, spacing } from "../theme/tokens";
import { OfflineWorkoutScreen } from "./offline/OfflineWorkoutScreen";

const ERROR_COPY: Record<
  SessionErrorReason,
  { title: string; message: string }
> = {
  network: {
    title: "Connection lost",
    message:
      "We could not check your saved sign-in. Nothing was cleared. Try again.",
  },
  server: {
    title: "Sign-in check unavailable",
    message:
      "The service is temporarily unavailable. Your saved sign-in is unchanged.",
  },
  "storage-read": {
    title: "Saved sign-in unavailable",
    message:
      "We could not read your saved sign-in on this device. Nothing was changed. Try again.",
  },
  cleanup: {
    title: "Sign-out needs another try",
    message:
      "Your session was ended, but we could not clear it from this device. Try again to finish signing out.",
  },
};

export function SessionGate({ children }: { children: React.ReactNode }) {
  const state = useSessionSnapshot();
  const queryClient = useQueryClient();
  const router = useRouter();

  React.useEffect(() => {
    void session.restore();
  }, []);

  // Never let one account's cached profile, plans or logs survive a sign-out.
  React.useEffect(() => {
    if (state.status === "unauthenticated") queryClient.clear();
  }, [state.status, queryClient]);

  // A cleanup retry can finish a sign-out started from a protected screen, so
  // leave that screen instead of showing it without an authenticated session.
  const retry = async () => {
    const recovered = await session.retry();
    if (recovered && session.getSnapshot().status === "unauthenticated") {
      router.replace("/(auth)/login");
    }
  };

  const view = resolveSessionGateView(state);

  if (view.kind === "loading") {
    return (
      <View style={styles.splash}>
        <AppBackground />
        <View style={styles.splashInner}>
          <BrandLogo size={48} />
        </View>
      </View>
    );
  }

  if (view.kind === "blocking-error") {
    // A genuine network failure is the only session state that may offer the
    // restricted offline route; it renders in place of the tab navigator so no
    // authenticated screen is ever mounted behind it. Any other error keeps the
    // ordinary blocking card and cannot reach saved-workout access.
    if (canEnterOfflineRecovery(state)) {
      return <OfflineWorkoutScreen onRetry={retry} />;
    }
    const copy = ERROR_COPY[view.reason];
    return (
      <SafeAreaView style={styles.safe}>
        <AppBackground />
        <View style={styles.errorContent}>
          <GlassCard accent style={styles.errorCard}>
            <GradientText style={styles.title}>{copy.title}</GradientText>
            <Text style={styles.message}>{copy.message}</Text>
            <PrimaryButton
              title="Try Again"
              icon={<RotateCcw size={16} color="#ffffff" strokeWidth={2} />}
              onPress={() => void retry()}
              style={styles.retry}
            />
          </GlassCard>
        </View>
      </SafeAreaView>
    );
  }

  const retryCopy = view.identityRetryReason
    ? ERROR_COPY[view.identityRetryReason]
    : null;

  return (
    <View style={styles.root}>
      {retryCopy ? (
        <SafeAreaView edges={["top"]} style={styles.bannerSafe}>
          <GlassCard accent style={styles.bannerCard}>
            <Text style={styles.bannerTitle}>{retryCopy.title}</Text>
            <Text style={styles.bannerMessage}>{retryCopy.message}</Text>
            <PrimaryButton
              title="Try Again"
              icon={<RotateCcw size={14} color="#ffffff" strokeWidth={2} />}
              onPress={() => void retry()}
              style={styles.bannerRetry}
            />
          </GlassCard>
        </SafeAreaView>
      ) : null}
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  splashInner: {
    alignItems: "center",
    justifyContent: "center",
  },
  safe: {
    flex: 1,
  },
  errorContent: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  errorCard: {
    padding: spacing.lg,
    gap: spacing.sm,
    ...glow.card,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  message: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 21,
  },
  retry: {
    marginTop: spacing.md,
    borderRadius: radii.xl,
  },
  bannerSafe: {
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  bannerCard: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  bannerTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  bannerMessage: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  bannerRetry: {
    marginTop: spacing.xs,
    borderRadius: radii.xl,
  },
});
