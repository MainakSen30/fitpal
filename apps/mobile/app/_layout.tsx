import { Stack, type ErrorBoundaryProps } from "expo-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { View } from "react-native";
import { SessionGate } from "../src/components/SessionGate";
import { ErrorFallback } from "../src/components/ui/ErrorFallback";
import { getRootNavigationAccess } from "../src/lib/root-navigation-policy";
import { resolveSessionGateBoundary, useSessionSnapshot } from "../src/lib/session";
import { ThemeProvider, useTheme, useThemePreference } from "../src/theme";
import { useAppFonts } from "../src/theme/fonts";

// Expo Router renders this when anything below the root layout throws during
// render, instead of leaving the user on a blank screen.
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorFallback {...props} />;
}

function RootNavigator() {
  // Same source of truth as SessionGate; Stack only mounts for verified/unauthenticated.
  const boundary = resolveSessionGateBoundary(useSessionSnapshot());
  const access = getRootNavigationAccess(boundary.kind);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: "fade_from_bottom",
        animationDuration: 280,
      }}
    >
      <Stack.Screen name="index" />

      <Stack.Protected guard={access.canAccessPublicAuthRoutes}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>

      <Stack.Protected guard={access.canAccessProtectedProductRoutes}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="routine/[id]" />
        <Stack.Screen name="routine-builder" />
        <Stack.Screen name="weekly-plan-builder" />
        <Stack.Screen name="logbook/[id]" />
        <Stack.Screen name="logbook/exercises" />
        <Stack.Screen name="logbook/exercise/[id]" />
        <Stack.Screen name="logbook/records" />
        <Stack.Screen name="profile/personal" />
        <Stack.Screen name="profile/health" />
        <Stack.Screen name="profile/goals" />
        <Stack.Screen name="profile/diet" />
        <Stack.Screen name="profile/preferences" />
        <Stack.Screen name="profile/security" />
      </Stack.Protected>
    </Stack>
  );
}

function AppShell() {
  const { ready } = useAppFonts();
  const theme = useTheme();
  const { hydrated } = useThemePreference();

  if (!ready || !hydrated) {
    return (
      <>
        <StatusBar style={theme.statusBarStyle} />
        <View style={{ flex: 1, backgroundColor: theme.colors.canvas }} />
      </>
    );
  }

  return (
    <>
      <StatusBar style={theme.statusBarStyle} />
      <SessionGate>
        <RootNavigator />
      </SessionGate>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AppShell />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
