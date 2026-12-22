import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { CloudOff, RotateCcw, ShieldAlert } from "lucide-react-native";
import { ActivityIndicator, Alert, StyleSheet, View } from "react-native";
import { Button, Heading, Screen, Surface, Text } from "./primitives";
import { BrandLogo } from "./ui/BrandLogo";
import { canEnterOfflineRecovery } from "../lib/offline-recovery-session";
import { profileLogoutService } from "../lib/profileLogout";
import {
  resolveSessionGateBoundary,
  session,
  useSessionSnapshot,
  type SessionErrorReason,
} from "../lib/session";
import { borderWidths, hardShadow, radii, spacing, useTheme } from "../theme";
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
  const { colors } = useTheme();
  return (
    <Screen
      scroll={false}
      testID="session-gate-loading"
      contentContainerStyle={styles.centered}
    >
      <BrandLogo size={48} />
      <View style={styles.loadingRow}>
        <ActivityIndicator size="small" color={colors.textPrimary} />
        <Text variant="label" tone="muted">
          Checking your session
        </Text>
      </View>
    </Screen>
  );
}

function GateCard({
  icon,
  title,
  message,
  children,
  testID,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  children: React.ReactNode;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Screen
      scroll={false}
      testID={testID}
      contentContainerStyle={styles.centered}
    >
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
          {icon}
        </View>
        <Heading variant="title">{title}</Heading>
        <Text variant="body" tone="secondary">
          {message}
        </Text>
        <View style={styles.actions}>{children}</View>
      </Surface>
    </Screen>
  );
}

export function SessionGate({ children }: { children: React.ReactNode }) {
  const state = useSessionSnapshot();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { colors } = useTheme();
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
      try {
        router.replace("/(auth)/login");
      } catch {
        /* Stack mounts via unauthenticated gate */
      }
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
      <GateCard
        testID="session-gate-error"
        icon={
          <CloudOff
            size={24}
            color={colors.onAccentHighlight}
            strokeWidth={1.5}
          />
        }
        title={copy.title}
        message={copy.message}
      >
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
          onPress={() => void retry()}
        />
      </GateCard>
    );
  }

  // Known unverified identity: no product navigation, no offline recovery, no resend/verify flow (Phase 4.1C).
  if (boundary.kind === "restricted") {
    return (
      <GateCard
        testID="session-gate-restricted"
        icon={
          <ShieldAlert
            size={24}
            color={colors.onAccentHighlight}
            strokeWidth={1.5}
          />
        }
        title="Verify your email"
        message={
          boundary.email
            ? `Verify ${boundary.email} before using FitPal. This keeps your account secure.`
            : "Verify your email address before using FitPal. This keeps your account secure."
        }
      >
        <Button
          title={signingOut ? "Signing out..." : "Sign out"}
          fullWidth
          onPress={() => void signOut()}
        />
      </GateCard>
    );
  }

  // Authenticated but not provably verified (token-only bootstrap, missing/malformed
  // emailVerified, or transient identity resolution failure). Never mount product navigation.
  if (boundary.kind === "unresolved") {
    const copy = UNRESOLVED_COPY[boundary.reason];
    return (
      <GateCard
        testID="session-gate-unresolved"
        icon={
          <CloudOff
            size={24}
            color={colors.onAccentHighlight}
            strokeWidth={1.5}
          />
        }
        title={copy.title}
        message={copy.message}
      >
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
          onPress={() => void retry()}
        />
        <Button
          title={signingOut ? "Signing out..." : "Sign out"}
          variant="secondary"
          fullWidth
          onPress={() => void signOut()}
        />
      </GateCard>
    );
  }

  // Only verified sessions mount the product navigation tree.
  if (boundary.kind === "verified") {
    return (
      <View style={styles.content} testID="session-gate-product">
        {children}
      </View>
    );
  }

  // Unauthenticated: render the navigation tree so auth routes are reachable.
  return (
    <View style={styles.content} testID="session-gate-unauthenticated">
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[6],
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
  },
  card: {
    width: "100%",
    maxWidth: 440,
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
    borderRadius: radii.none,
  },
  actions: {
    gap: spacing[3],
    marginTop: spacing[2],
  },
});
