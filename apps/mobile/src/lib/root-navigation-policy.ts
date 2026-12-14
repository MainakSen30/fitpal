import type { SessionGateBoundary } from "./session";

export type RootNavigationAccess = {
  canAccessPublicAuthRoutes: boolean;
  canAccessProtectedProductRoutes: boolean;
};

/**
 * Root Stack route groups. Auth routes stay public; every authenticated product
 * route is isolated behind the verified-only guard.
 */
export function getRootNavigationAccess(
  boundaryKind: SessionGateBoundary["kind"],
): RootNavigationAccess {
  return {
    canAccessPublicAuthRoutes: boundaryKind === "unauthenticated",
    canAccessProtectedProductRoutes: boundaryKind === "verified",
  };
}

export function getRootIndexRedirect(
  boundaryKind: SessionGateBoundary["kind"],
): "/(tabs)" | "/(auth)/login" | null {
  if (boundaryKind === "verified") return "/(tabs)";
  if (boundaryKind === "unauthenticated") return "/(auth)/login";
  return null;
}
