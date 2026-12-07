import { Stack, type ErrorBoundaryProps } from "expo-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { SessionGate } from "../src/components/SessionGate";
import { ErrorFallback } from "../src/components/ui/ErrorFallback";

// Expo Router renders this when anything below the root layout throws during
// render, instead of leaving the user on a blank screen.
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorFallback {...props} />;
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <SessionGate>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: "fade_from_bottom",
            animationDuration: 280,
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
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
          <Stack.Screen name="offline-workout" />
        </Stack>
      </SessionGate>
    </QueryClientProvider>
  );
}
