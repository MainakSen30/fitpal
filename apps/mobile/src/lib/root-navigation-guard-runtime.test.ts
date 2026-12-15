/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import * as React from "react";
import {
  GuardContextProvider,
  useGuardRedirect,
} from "expo-router/build/layouts/GuardContext";
import {
  getRootIndexRedirect,
  getRootNavigationAccess,
} from "./root-navigation-policy";
import type { SessionGateBoundary } from "./session";

const { renderToStaticMarkup } = require("react-dom/server") as {
  renderToStaticMarkup: (element: React.ReactNode) => string;
};

const BOUNDARIES = [
  "loading",
  "unauthenticated",
  "error",
  "unresolved",
  "restricted",
  "verified",
] as const satisfies readonly SessionGateBoundary["kind"][];

const layout = fs.readFileSync(
  path.resolve(import.meta.dir, "../../app/_layout.tsx"),
  "utf8",
);

function routesInsideGuard(guardExpression: string): string[] {
  const pattern = new RegExp(
    `<Stack\\.Protected guard=\\{${guardExpression}\\}([\\s\\S]*?)<\\/Stack\\.Protected>`,
  );
  const block = layout.match(pattern)?.[1] ?? "";
  return Array.from(block.matchAll(/<Stack\.Screen name="([^"]+)"/g)).map(
    (match) => match[1],
  );
}

const AUTH_ROUTES = routesInsideGuard("access.canAccessPublicAuthRoutes");
const PRODUCT_ROUTES = routesInsideGuard(
  "access.canAccessProtectedProductRoutes",
);

// Mirrors Expo Router's useFilterScreenChildren rule: a screen inside a
// Protected block is added to guardedRedirects when its guard is false.
function guardedRedirectsFor(kind: SessionGateBoundary["kind"]) {
  const access = getRootNavigationAccess(kind);
  const guarded = new Map<string, undefined>();
  if (!access.canAccessPublicAuthRoutes) {
    for (const route of AUTH_ROUTES) guarded.set(route, undefined);
  }
  if (!access.canAccessProtectedProductRoutes) {
    for (const route of PRODUCT_ROUTES) guarded.set(route, undefined);
  }
  return guarded;
}

type GuardProviderProps = Omit<
  Parameters<typeof GuardContextProvider>[0],
  "children"
> & { children?: React.ReactNode };

const GuardProvider = GuardContextProvider as React.FunctionComponent<GuardProviderProps>;

function GuardProbe({ route }: { route: string }) {
  const redirect = useGuardRedirect(route);
  return React.createElement(
    "span",
    { "data-route": route },
    redirect === undefined ? "accessible" : `redirect:${String(redirect)}`,
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolutionFor(
  kind: SessionGateBoundary["kind"],
  routes: readonly string[],
): Map<string, string> {
  const html = renderToStaticMarkup(
    React.createElement(
      GuardProvider,
      { node: null, guardedRedirects: guardedRedirectsFor(kind) },
      ...routes.map((route) =>
        React.createElement(GuardProbe, { key: route, route }),
      ),
    ),
  );
  const result = new Map<string, string>();
  for (const route of routes) {
    const pattern = new RegExp(
      `<span data-route="${escapeRegExp(route)}">([^<]*)<\\/span>`,
    );
    result.set(route, html.match(pattern)?.[1] ?? "missing");
  }
  return result;
}

describe("Expo Router guard resolution for the root navigation policy", () => {
  it("extracts the production guard route groups from the root layout", () => {
    expect(AUTH_ROUTES).toContain("(auth)");
    expect(PRODUCT_ROUTES).toContain("(tabs)");
    expect(PRODUCT_ROUTES).toContain("profile/personal");
    expect(AUTH_ROUTES).not.toContain("(tabs)");
    expect(PRODUCT_ROUTES).not.toContain("(auth)");
  });

  it("keeps auth routes accessible and redirects product routes for unauthenticated sessions", () => {
    const routes = [...AUTH_ROUTES, ...PRODUCT_ROUTES, "index"];
    const resolution = resolutionFor("unauthenticated", routes);

    for (const route of AUTH_ROUTES) {
      expect(resolution.get(route)).toBe("accessible");
    }
    for (const route of PRODUCT_ROUTES) {
      // Expo Router resolves a failed guard to the navigator fallback (index).
      expect(resolution.get(route)).toBe("redirect:/");
    }
    expect(resolution.get("index")).toBe("accessible");
    expect(getRootIndexRedirect("unauthenticated")).toBe("/(auth)/login");
  });

  it("keeps product routes accessible and guards auth routes for verified sessions", () => {
    const routes = [...AUTH_ROUTES, ...PRODUCT_ROUTES, "index"];
    const resolution = resolutionFor("verified", routes);

    for (const route of PRODUCT_ROUTES) {
      expect(resolution.get(route)).toBe("accessible");
    }
    for (const route of AUTH_ROUTES) {
      expect(resolution.get(route)).toBe("redirect:/");
    }
    expect(resolution.get("index")).toBe("accessible");
    expect(getRootIndexRedirect("verified")).toBe("/(tabs)");
  });

  it("guards both route groups for boundary kinds that mount no navigation", () => {
    for (const kind of BOUNDARIES) {
      if (kind === "unauthenticated" || kind === "verified") continue;
      const resolution = resolutionFor(kind, [
        AUTH_ROUTES[0],
        PRODUCT_ROUTES[0],
        "index",
      ]);
      expect(resolution.get(AUTH_ROUTES[0])).toBe("redirect:/");
      expect(resolution.get(PRODUCT_ROUTES[0])).toBe("redirect:/");
      expect(resolution.get("index")).toBe("accessible");
    }
  });

  it("re-evaluates product access when a verified session becomes restricted or unresolved", () => {
    const route = PRODUCT_ROUTES[0];
    const verified = resolutionFor("verified", [route]);
    const restricted = resolutionFor("restricted", [route]);
    const unresolved = resolutionFor("unresolved", [route]);

    expect(verified.get(route)).toBe("accessible");
    expect(restricted.get(route)).toBe("redirect:/");
    expect(unresolved.get(route)).toBe("redirect:/");
  });

  it("re-evaluates auth and product access when an unauthenticated session becomes verified", () => {
    const authRoute = AUTH_ROUTES[0];
    const productRoute = PRODUCT_ROUTES[0];
    const before = resolutionFor("unauthenticated", [authRoute, productRoute]);
    const after = resolutionFor("verified", [authRoute, productRoute]);

    expect(before.get(authRoute)).toBe("accessible");
    expect(before.get(productRoute)).toBe("redirect:/");
    expect(after.get(authRoute)).toBe("redirect:/");
    expect(after.get(productRoute)).toBe("accessible");
  });
});
