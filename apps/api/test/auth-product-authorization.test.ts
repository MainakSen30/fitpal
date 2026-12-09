import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { hash } from "@node-rs/bcrypt";
import { users, type User } from "@fitpal/database";
import crypto from "node:crypto";
import { inArray } from "drizzle-orm";
import { app } from "../src/app";
import { db } from "../src/db";
import { redis } from "../src/lib/redis";
import { createSession, destroySession, validateSession } from "../src/services/auth";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeDb = hasDb ? describe : describe.skip;
const run = crypto.randomUUID().slice(0, 8);
const createdEmails: string[] = [];
const createdSessions: string[] = [];

const PRODUCT_PREFIXES = [
  "/api/v1/workouts",
  "/api/v1/routines",
  "/api/v1/exercises",
  "/api/v1/progress",
  "/api/v1/foods",
  "/api/v1/meals",
  "/api/v1/nutrition",
  "/api/v1/meal-plans",
  "/api/v1/weekly-plan",
  "/api/v1/logbook",
  "/api/v1/profile",
];

const PUBLIC_AUTH_ENDPOINTS = new Set([
  "GET /api/v1/auth/csrf",
  "POST /api/v1/auth/register",
  "POST /api/v1/auth/signup/verify",
  "POST /api/v1/auth/signup/resend",
  "POST /api/v1/auth/otp/send",
  "POST /api/v1/auth/otp/verify",
  "POST /api/v1/auth/login",
  "GET /api/v1/auth/google",
  "GET /api/v1/auth/google/callback",
  "POST /api/v1/auth/google/exchange",
  "POST /api/v1/auth/recovery/send",
  "POST /api/v1/auth/recovery/verify",
  "POST /api/v1/auth/recovery/reset",
  "POST /api/v1/auth/forgot-password",
  "POST /api/v1/auth/reset-password",
  "POST /api/v1/auth/logout",
]);

const SESSION_ONLY_AUTH_ENDPOINTS = new Set([
  "GET /api/v1/auth/me",
  "DELETE /api/v1/auth/account",
  "POST /api/v1/auth/verification/send",
  "POST /api/v1/auth/verification/verify",
]);

type Endpoint = { method: string; path: string };

function key({ method, path }: Endpoint): string {
  return `${method} ${path}`;
}

function registeredEndpoints(): Endpoint[] {
  const seen = new Set<string>();
  const endpoints: Endpoint[] = [];
  for (const route of app.routes) {
    if (route.method === "ALL" || !route.path.startsWith("/api/v1/")) continue;
    const endpoint = { method: route.method, path: route.path };
    const id = key(endpoint);
    if (seen.has(id)) continue;
    seen.add(id);
    endpoints.push(endpoint);
  }
  return endpoints;
}

function isProductPath(path: string): boolean {
  return PRODUCT_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function materialize(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, "00000000-0000-0000-0000-000000000000");
}

async function request(
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function trackSession(token: string): string {
  createdSessions.push(token);
  return token;
}

type UserOptions = {
  emailVerified?: boolean;
  phoneVerified?: boolean;
  phone?: string | null;
};

async function createUser(label: string, options: UserOptions = {}): Promise<User> {
  const email = `phase1-${run}-${label}@authz.test`;
  createdEmails.push(email);
  const [user] = await db
    .insert(users)
    .values({
      email,
      name: `Phase 1 ${label}`,
      phone: options.phone ?? null,
      passwordHash: await hash("password123", 4),
      emailVerified: options.emailVerified ?? false,
      phoneVerified: options.phoneVerified ?? false,
    })
    .returning();
  return user;
}

afterAll(async () => {
  for (const token of createdSessions) await destroySession(token);
  if (createdEmails.length > 0) {
    await db.delete(users).where(inArray(users.email, createdEmails));
  }
});

describe("API route authorization manifest", () => {
  it("classifies every registered /api/v1 endpoint explicitly", () => {
    const unclassified = registeredEndpoints().filter((endpoint) => {
      if (isProductPath(endpoint.path)) return false;
      const id = key(endpoint);
      return !PUBLIC_AUTH_ENDPOINTS.has(id) && !SESSION_ONLY_AUTH_ENDPOINTS.has(id);
    });
    expect(unclassified).toEqual([]);
  });

  it("keeps public and session-only auth endpoints disjoint", () => {
    for (const endpoint of PUBLIC_AUTH_ENDPOINTS) {
      expect(SESSION_ONLY_AUTH_ENDPOINTS.has(endpoint)).toBe(false);
    }
  });

  it("registers every product router in the classification", () => {
    const paths = registeredEndpoints().map((endpoint) => endpoint.path);
    for (const prefix of PRODUCT_PREFIXES) {
      expect(paths.some((path) => path === prefix || path.startsWith(`${prefix}/`))).toBe(true);
    }
  });
});

describeDb("product authorization", () => {
  let unverifiedUser: User;
  let unverifiedToken: string;

  beforeAll(async () => {
    unverifiedUser = await createUser("unverified");
    unverifiedToken = trackSession(await createSession(unverifiedUser.id));
  });

  it("restores an eligible unverified session without deleting it", async () => {
    const response = await request("GET", "/api/v1/auth/me", unverifiedToken);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { id: unverifiedUser.id, emailVerified: false, phoneVerified: false },
    });
    expect(await redis.get(`session:${unverifiedToken}`)).not.toBeNull();
    expect(await validateSession(unverifiedToken)).toMatchObject({
      userId: unverifiedUser.id,
      emailVerified: false,
      phoneVerified: false,
    });
  });

  it("returns 403 EMAIL_VERIFICATION_REQUIRED for every product endpoint", async () => {
    const endpoints = registeredEndpoints().filter((endpoint) => isProductPath(endpoint.path));
    expect(endpoints.length).toBeGreaterThan(0);
    for (const endpoint of endpoints) {
      const id = key(endpoint);
      const response = await request(endpoint.method, materialize(endpoint.path), unverifiedToken);
      expect({ route: id, status: response.status }).toEqual({ route: id, status: 403 });
      expect({ route: id, body: await response.json() }).toEqual({
        route: id,
        body: {
          error: "Email verification required",
          code: "EMAIL_VERIFICATION_REQUIRED",
        },
      });
    }
    expect(await redis.get(`session:${unverifiedToken}`)).not.toBeNull();

    const cookieResponse = await app.request("/api/v1/workouts", {
      headers: { Cookie: `session=${unverifiedToken}` },
    });
    expect(cookieResponse.status).toBe(403);
  });

  it("keeps missing and invalid sessions at 401", async () => {
    const endpoints = registeredEndpoints().filter((endpoint) => isProductPath(endpoint.path));
    for (const endpoint of endpoints) {
      const id = key(endpoint);
      const path = materialize(endpoint.path);
      expect({ route: id, status: (await request(endpoint.method, path)).status }).toEqual({
        route: id,
        status: 401,
      });
      expect({ route: id, status: (await request(endpoint.method, path, "invalid-session")).status }).toEqual({
        route: id,
        status: 401,
      });
    }
  });

  it("lets an unverified session reach only the approved verification surface", async () => {
    const me = await request("GET", "/api/v1/auth/me", unverifiedToken);
    expect(me.status).toBe(200);

    const send = await request("POST", "/api/v1/auth/verification/send", unverifiedToken, {});
    expect(send.status).toBe(400);
    const verify = await request("POST", "/api/v1/auth/verification/verify", unverifiedToken, {});
    expect(verify.status).toBe(400);
  });

  it("restricts a phone-verified but email-unverified session", async () => {
    const phoneUser = await createUser("phone-only", {
      phone: `+91${crypto.randomInt(6, 10)}${crypto.randomInt(100_000_000, 999_999_999)}`,
      phoneVerified: true,
      emailVerified: false,
    });
    const token = trackSession(await createSession(phoneUser.id));
    const me = await request("GET", "/api/v1/auth/me", token);
    expect(await me.json()).toMatchObject({
      user: { id: phoneUser.id, emailVerified: false, phoneVerified: true },
    });
    expect((await request("GET", "/api/v1/workouts", token)).status).toBe(403);
  });

  it("keeps verified product access unchanged", async () => {
    const verified = await createUser("verified", { emailVerified: true });
    const token = trackSession(await createSession(verified.id));
    expect((await request("GET", "/api/v1/workouts", token)).status).toBe(200);
    expect((await request("GET", "/api/v1/profile", token)).status).toBe(200);
  });

  it("fails closed when a Redis session record contains a forged verification field", async () => {
    const redisKey = `session:${unverifiedToken}`;
    const raw = await redis.get(redisKey);
    expect(raw).not.toBeNull();
    const record = JSON.parse(raw as string) as Record<string, unknown>;
    await redis.set(redisKey, JSON.stringify({ ...record, emailVerified: true }), "EX", 60);

    expect((await request("GET", "/api/v1/workouts", unverifiedToken)).status).toBe(403);
  });

  it("keeps logout available and idempotent for unverified sessions", async () => {
    const user = await createUser("logout");
    const token = trackSession(await createSession(user.id));
    expect((await request("POST", "/api/v1/auth/logout", token)).status).toBe(200);
    expect(await (await request("GET", "/api/v1/auth/me", token)).json()).toEqual({ user: null });
  });

  it("allows unverified account deletion under session-only policy", async () => {
    const user = await createUser("delete");
    const token = trackSession(await createSession(user.id));
    expect((await request("DELETE", "/api/v1/auth/account", token)).status).toBe(200);
    expect(await (await request("GET", "/api/v1/auth/me", token)).json()).toEqual({ user: null });
  });
});
