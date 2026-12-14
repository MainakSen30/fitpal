/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  getRootIndexRedirect,
  getRootNavigationAccess,
} from "./root-navigation-policy";

const BOUNDARIES = [
  "loading",
  "unauthenticated",
  "error",
  "unresolved",
  "restricted",
  "verified",
] as const;

describe("root navigation access policy", () => {
  it("allows public auth routes only for unauthenticated sessions", () => {
    for (const kind of BOUNDARIES) {
      expect(getRootNavigationAccess(kind).canAccessPublicAuthRoutes).toBe(
        kind === "unauthenticated",
      );
    }
  });

  it("allows protected product routes only for verified sessions", () => {
    for (const kind of BOUNDARIES) {
      expect(getRootNavigationAccess(kind).canAccessProtectedProductRoutes).toBe(
        kind === "verified",
      );
    }
  });

  it("never grants public auth and protected product access at the same time", () => {
    for (const kind of BOUNDARIES) {
      const access = getRootNavigationAccess(kind);
      expect(access.canAccessPublicAuthRoutes && access.canAccessProtectedProductRoutes).toBe(false);
    }
  });
});

describe("root index redirect policy", () => {
  it("redirects unauthenticated users to login and verified users to tabs", () => {
    expect(getRootIndexRedirect("unauthenticated")).toBe("/(auth)/login");
    expect(getRootIndexRedirect("verified")).toBe("/(tabs)");
  });

  it("does not redirect restricted/unresolved/loading/error sessions into app navigation", () => {
    expect(getRootIndexRedirect("restricted")).toBeNull();
    expect(getRootIndexRedirect("unresolved")).toBeNull();
    expect(getRootIndexRedirect("loading")).toBeNull();
    expect(getRootIndexRedirect("error")).toBeNull();
  });
});

describe("root layout route protection configuration", () => {
  const layoutPath = path.resolve(import.meta.dir, "../../app/_layout.tsx");
  const indexPath = path.resolve(import.meta.dir, "../../app/index.tsx");
  const layout = fs.readFileSync(layoutPath, "utf8");
  const index = fs.readFileSync(indexPath, "utf8");

  it("uses Expo Router Stack.Protected guards wired to the session boundary policy", () => {
    expect(layout).toContain("Stack.Protected");
    expect(layout).toContain("guard={access.canAccessPublicAuthRoutes}");
    expect(layout).toContain("guard={access.canAccessProtectedProductRoutes}");
    expect(layout).toContain("getRootNavigationAccess");
    expect(layout).toContain("resolveSessionGateBoundary");
  });

  it("keeps only index public and places auth routes behind the unauthenticated guard", () => {
    const publicGuard = /<Stack\.Protected guard=\{access\.canAccessPublicAuthRoutes\}>([\s\S]*?)<\/Stack\.Protected>/;
    const match = layout.match(publicGuard);
    expect(match).not.toBeNull();
    const block = match?.[1] ?? "";
    expect(block).toContain('name="(auth)"');
    for (const route of ["(tabs)", "routine-builder", "profile/personal", "logbook/[id]"]) {
      expect(block).not.toContain(`name="${route}"`);
    }
  });

  it("places every authenticated product route behind the verified-only guard", () => {
    const productGuard = /<Stack\.Protected guard=\{access\.canAccessProtectedProductRoutes\}>([\s\S]*?)<\/Stack\.Protected>/;
    const match = layout.match(productGuard);
    expect(match).not.toBeNull();
    const block = match?.[1] ?? "";
    for (const route of [
      "(tabs)",
      "routine/[id]",
      "routine-builder",
      "weekly-plan-builder",
      "logbook/[id]",
      "logbook/exercises",
      "logbook/exercise/[id]",
      "logbook/records",
      "profile/personal",
      "profile/health",
      "profile/goals",
      "profile/diet",
      "profile/preferences",
      "profile/security",
    ]) {
      expect(block).toContain(`name="${route}"`);
    }
    expect(block).not.toContain('name="(auth)"');
  });

  it("keeps root index redirect boundary-driven and free of status-only product access", () => {
    expect(index).toContain("getRootIndexRedirect");
    expect(index).toContain("resolveSessionGateBoundary");
    expect(index).not.toContain("state.status === 'authenticated'");
    expect(index).not.toContain("/(tabs) :");
  });
});
