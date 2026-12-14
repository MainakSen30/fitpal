import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { RotateCcw } from "lucide-react-native";
import { Alert, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppBackground } from "./ui/AppBackground";
import { BrandLogo } from "./ui/BrandLogo";
import { GlassCard } from "./ui/GlassCard";
import { GradientText } from "./ui/GradientText";
import { PrimaryButton } from "./ui/PrimaryButton";
import { canEnterOfflineRecovery } from "../lib/offline-recovery-session";
import { profileLogoutService } from "../lib/profileLogout";
import {
  resolveSessionGateBoundary,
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

const UNRESOLVED_COPY = {
  network: {
    title: "Connection lost",
    message:
      "We could not confirm your account's access right now. Your sign-in is unchanged. Try again.",
  },
  server: {
    title: "Access check unavailable",
    message:
      "We could not confirm your account's access right now. Your sign-in is unchanged. Try again.",
  },
  unknown: {
    title: "Confirming account access",
    message:
      "We could not confirm your account's access status yet. Try again, or sign out.",
  },
} as const;

function GateLoading() {
  return (
    <View style={styles.splash} testID="session-gate-loading">
      <AppBackground />
      <View style={styles.splashInner}>
        <BrandLogo size={48} />
      </View>
    </View>
  );
}

function GateErrorCard({
  title,
  message,
  onRetry,
  primaryTitle = "Try Again",
  testID,
  secondaryTitle,
  onSecondary,
}: {
  title: string;
  message: string;
  onRetry: () => void | Promise<void>;
  primaryTitle?: string;
  testID: string;
  secondaryTitle?: string;
  onSecondary?: () => void | Promise<void>;
}) {
  return (
    <SafeAreaView style={styles.safe} testID={testID}>
      <AppBackground />
      <View style={styles.errorContent}>
        <GlassCard accent style={styles.errorCard}>
          <GradientText style={styles.title}>{title}</GradientText>
          <Text style={styles.message}>{message}</Text>
          <PrimaryButton
            title={primaryTitle}
            icon={<RotateCcw size={16} color="#ffffff" strokeWidth={2} />}
            onPress={() => void onRetry()}
            style={styles.retry}
          />
          {secondaryTitle && onSecondary ? (
            <PrimaryButton
              title={secondaryTitle}
              onPress={() => void onSecondary()}
              style={styles.secondaryAction}
            />
          ) : null}
        </GlassCard>
      </View>
    </SafeAreaView>
  );
}

export function SessionGate({ children }: { children: React.ReactNode }) {
  const state = useSessionSnapshot();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [signingOut, setSigningOut] = React.useState(false);

  React.useEffect(() => {
    void session.restore();
  }, []);

  // Never let one account's cached profile, plans or logs survive a sign-out.
  React.useEffect(() => {
    if (state.status === "unauthenticated") queryClient.clear();
  }, [state.status, queryClient]);

  // A cleanup retry can finish a sign-out started from a protected screen, so
  // leave that screen instead of showing it without an authenticated session.
  // Only navigate when the product/auth Stack is mounted (unauthenticated renders children).
  const retry = async () => {
    const recovered = await session.retry();
    const next = session.getSnapshot();
    if (recovered && next.status === "unauthenticated") {
      // Gate will render the Stack on the next tick; index redirects to login.
      // Best-effort for the case where Stack is already mounted.
      try {
        router.replace("/(auth)/login");
      } catch {
        /* gate re-render mounts auth stack; index handles redirect */
      }
    }
  };

  // Central access decision: only a verified, server-resolved session mounts product navigation.
  const boundary = resolveSessionGateBoundary(state);

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const result = await profileLogoutService.revoke();
      if (result === "cleanup-failed") {
        Alert.alert(
          "Could not sign out",
          "We could not clear protected local session data on this device, so your session was kept. Please try again.",
        );
        return;
      }
      if (result === "local-cleanup-failed") {
        session.localCleanupFailed();
        return;
      }
      if (result === "failed") {
        Alert.alert(
          "Unable to sign out",
          "Check your connection and try again.",
        );
        return;
      }
      session.logoutCompleted();
      queryClient.clear();
      // If the auth Stack is already mounted this navigates immediately; otherwise index redirects on mount.
      try { router.replace("/(auth)/login"); } catch { /* Stack mounts via unauthenticated gate */ }
    } finally {
      setSigningOut(false);
    }
  };

  if (boundary.kind === "loading") {
    return <GateLoading />;
  }

  // Error states are transport/bootstrap failures. Preserve the existing network
  // offline-recovery carveout; never mount product navigation.
  if (boundary.kind === "error") {
    if (canEnterOfflineRecovery(state)) {
      return <OfflineWorkoutScreen onRetry={retry} />;
    }
    const copy = ERROR_COPY[boundary.reason];
    return (
      <GateErrorCard
        testID="session-gate-error"
        title={copy.title}
        message={copy.message}
        onRetry={retry}
      />
    );
  }

  // Known unverified identity: no product navigation, no offline recovery, no resend/verify flow (Phase 4.1C).
  if (boundary.kind === "restricted") {
    return (
      <SafeAreaView style={styles.safe} testID="session-gate-restricted">
        <AppBackground />
        <View style={styles.errorContent}>
          <GlassCard accent style={styles.errorCard}>
            <GradientText style={styles.title}>Verify your email</GradientText>
            <Text style={styles.message}>
              {boundary.email
                ? `Verify ${boundary.email} before using FitPal. This keeps your account secure.`
                : "Verify your email address before using FitPal. This keeps your account secure."}
            </Text>
            <PrimaryButton
              title={signingOut ? "Signing out..." : "Sign out"}
              onPress={() => void signOut()}
              style={styles.retry}
            />
          </GlassCard>
        </View>
      </SafeAreaView>
    );
  }

  // Authenticated but not provably verified (token-only bootstrap, missing/malformed
  // emailVerified, or transient identity resolution failure). Never mount product navigation.
  if (boundary.kind === "unresolved") {
    const copy = UNRESOLVED_COPY[boundary.reason];
    return (
      <GateErrorCard
        testID="session-gate-unresolved"
        title={copy.title}
        message={copy.message}
        onRetry={retry}
        secondaryTitle={signingOut ? "Signing out..." : "Sign out"}
        onSecondary={signOut}
      />
    );
  }

  // Only verified sessions mount the product navigation tree.
  if (boundary.kind === "verified") {
    return <View style={styles.content} testID="session-gate-product">{children}</View>;
  }

  // Unauthenticated: render the navigation tree so auth routes are reachable.
  return <View style={styles.content} testID="session-gate-unauthenticated">{children}</View>;
}

const styles = StyleSheet.create({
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
  secondaryAction: {
    marginTop: spacing.xs,
    borderRadius: radii.xl,
  },
});
