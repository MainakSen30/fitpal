import { hash, verify } from "@node-rs/bcrypt";
import {
  otpChallenges,
  otpVerificationStates,
  passwordResetTokens,
  users,
  type User,
} from "@fitpal/database";
import { afterAll, describe, expect, it } from "bun:test";
import crypto from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { app as productApp } from "../src/app";
import { db } from "../src/db";
import { redis } from "../src/lib/redis";
import { createAuthRoutes } from "../src/routes/auth";
import { createSession, deleteAccount, validateSession } from "../src/services/auth";
import { createLoginService } from "../src/services/login";
import { noPasswordLoginLimiter } from "../src/services/login-rate-limit";
import { loadOtpConfig } from "../src/services/otp/config";
import { OtpEngine } from "../src/services/otp/engine";
import { noIpLimiter } from "../src/services/otp/ip-limit";
import type { OtpPurpose } from "../src/services/otp/types";
import { createRecoveryService, type RecoveryService } from "../src/services/recovery";
import { createSignupService, signupService } from "../src/services/signup";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeDb = hasDb ? describe : describe.skip;

const pepper = "test-only-otp-pepper-at-least-32-characters-long";
const config = loadOtpConfig({ OTP_PEPPER: pepper });
const run = crypto.randomUUID().slice(0, 8);
const createdEmails: string[] = [];
const createdSessions: string[] = [];
const createdUserIds: string[] = [];

type Sent = {
  email: Array<{ to: string; code: string; purpose: string }>;
  sms: Array<{ to: string; code: string; purpose: string }>;
};

type UserOptions = {
  emailVerified?: boolean;
  phoneVerified?: boolean;
  withPassword?: boolean;
  withPhone?: boolean;
  google?: boolean;
};

function phone() {
  return `+91${crypto.randomInt(6, 10)}${crypto.randomInt(100_000_000, 999_999_999)}`;
}

async function createUser(label: string, options: UserOptions = {}): Promise<User> {
  const email = `phase9-${run}-${label}@recovery.test`;
  const userPhone = options.withPhone === false ? null : phone();
  createdEmails.push(email);
  const [user] = await db
    .insert(users)
    .values({
      email,
      name: `Recovery ${label}`,
      phone: userPhone,
      passwordHash: options.withPassword === false ? null : await hash("old-password123", 4),
      emailVerified: options.emailVerified ?? false,
      phoneVerified: options.phoneVerified ?? false,
      googleId: options.google ? `google-${run}-${label}` : null,
    })
    .returning();
  createdUserIds.push(user.id);
  return user;
}

function makeEngine(emailSender?: (input: { to: string; code: string; purpose: string }) => Promise<void>) {
  const sent: Sent = { email: [], sms: [] };
  const clock = { value: Date.now() };
  const engine = new OtpEngine({
    config,
    now: () => new Date(clock.value),
    ipLimiter: noIpLimiter,
    emailSender: async ({ to, code, purpose }) => {
      sent.email.push({ to, code, purpose });
      if (emailSender) await emailSender({ to, code, purpose });
    },
    smsSender: async ({ to, code, purpose }) => {
      sent.sms.push({ to, code, purpose });
      return { status: "delivered", provider: "test-sms" };
    },
  });
  return { engine, sent, clock };
}

function makeService(engine: OtpEngine, clock: { value: number }): RecoveryService {
  return createRecoveryService({
    otp: engine,
    hashPassword: (password) => hash(password, 4),
    now: () => new Date(clock.value),
    pepper,
  });
}

function appFor(engine: OtpEngine, recovery: RecoveryService) {
  const login = createLoginService({ otp: engine, limiter: noPasswordLoginLimiter });
  return new Hono()
    .basePath("/api/v1")
    .route("/auth", createAuthRoutes(signupService, login, recovery));
}

async function api(
  app: Hono,
  method: string,
  path: string,
  payload?: unknown,
  headers: Record<string, string> = {},
) {
  return app.request(`/api/v1${path}`, {
    method,
    headers: {
      ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}

async function json(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

function track(token: string) {
  createdSessions.push(token);
  return token;
}

function latestSentCode(sent: Sent, to: string) {
  return sent.email.filter((item) => item.to === to).at(-1)?.code as string;
}

async function issueGrant(app: Hono, identifier: string, otp: string) {
  const response = await api(app, "POST", "/auth/recovery/verify", { identifier, otp });
  expect(response.status).toBe(200);
  expect(response.headers.get("set-cookie")).toBeNull();
  const body = await json(response);
  expect(body.expiresIn).toBe(600);
  expect(body.verified).toBe(true);
  return body.resetToken as string;
}

async function latestChallenge(userId: string, purpose: OtpPurpose) {
  const [row] = await db
    .select()
    .from(otpChallenges)
    .where(and(eq(otpChallenges.userId, userId), eq(otpChallenges.purpose, purpose)))
    .orderBy(desc(otpChallenges.sequence))
    .limit(1);
  return row;
}

async function verificationState(userId: string, purpose: OtpPurpose) {
  const [row] = await db
    .select()
    .from(otpVerificationStates)
    .where(
      and(eq(otpVerificationStates.userId, userId), eq(otpVerificationStates.purpose, purpose)),
    )
    .limit(1);
  return row;
}

async function currentUser(userId: string) {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return row;
}

function sessionVersionCacheKey(userId: string) {
  return `session:version:${crypto.createHash("sha256").update(userId).digest("hex")}`;
}

function expectedGrantHash(token: string) {
  return crypto
    .createHmac("sha256", pepper)
    .update(`password-reset-grant\0${token}`)
    .digest("hex");
}

async function issueLegacyToken(userId: string) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await db.insert(passwordResetTokens).values({
    userId,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return token;
}

afterAll(async () => {
  for (const token of createdSessions) await redis.del(`session:${token}`);
  for (const userId of createdUserIds) await redis.del(sessionVersionCacheKey(userId));
  if (createdEmails.length > 0) {
    await db.delete(users).where(inArray(users.email, createdEmails));
  }
});

describeDb("verified-email password recovery", () => {
  it("locates eligible accounts by email or phone and always sends to the stored email", async () => {
    const emailUser = await createUser("email-eligible", { emailVerified: true });
    const phoneUser = await createUser("phone-eligible", {
      emailVerified: true,
      phoneVerified: true,
    });
    const unverifiedEmail = await createUser("email-unverified");
    const googleOnly = await createUser("email-google", {
      emailVerified: true,
      withPassword: false,
      google: true,
    });
    const unverifiedPhone = await createUser("phone-unverified");

    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));
    const identifiers = [
      emailUser.email,
      phoneUser.phone as string,
      unverifiedEmail.email,
      unverifiedPhone.phone as string,
      googleOnly.email,
      `missing-${run}@recovery.test`,
    ];

    const responses = await Promise.all(
      identifiers.map((identifier) => api(app, "POST", "/auth/recovery/send", { identifier })),
    );
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(await json(response)).toEqual({ success: true });
      expect(response.headers.get("set-cookie")).toBeNull();
    }

    expect(sent.email.map((item) => item.to).sort()).toEqual(
      [emailUser.email, phoneUser.email, unverifiedEmail.email].sort(),
    );
    expect(sent.sms).toEqual([]);
    for (const user of [emailUser, phoneUser, unverifiedEmail]) {
      const challenge = await latestChallenge(user.id, "password_recovery");
      expect(challenge).toMatchObject({
        channel: "email",
        destination: user.email,
        status: "active",
      });
    }
    for (const userId of [unverifiedPhone.id, googleOnly.id]) {
      expect(await latestChallenge(userId, "password_recovery")).toBeUndefined();
      expect(await latestChallenge(userId, "phone_password_recovery")).toBeUndefined();
    }
  });

  it("ignores client-supplied destinations, purposes and reset links", async () => {
    const user = await createUser("caller-destination", { emailVerified: true });
    const attacker = `attacker-${run}@recovery.test`;
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    for (const payload of [
      { identifier: user.email, email: attacker },
      { identifier: user.email, destination: attacker, purpose: "login" },
      { identifier: user.email, email: attacker, resetToken: "attacker-grant" },
    ]) {
      const response = await api(app, "POST", "/auth/recovery/send", payload);
      expect(response.status).toBe(200);
    }
    expect(sent.email.every((item) => item.to === user.email)).toBe(true);
    expect(sent.email.some((item) => item.to === attacker)).toBe(false);
    expect(sent.email.some((item) => item.code.includes("reset-password"))).toBe(false);
  });

  it("enforces the 60-second resend cooldown and keeps only the latest OTP active", async () => {
    const user = await createUser("cooldown", { emailVerified: true });
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    expect(sent.email).toHaveLength(1);

    clock.value += 61_000;
    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    expect(sent.email).toHaveLength(2);

    const challenges = await db
      .select()
      .from(otpChallenges)
      .where(and(
        eq(otpChallenges.userId, user.id),
        eq(otpChallenges.purpose, "password_recovery"),
      ))
      .orderBy(desc(otpChallenges.sequence));
    expect(challenges.map((row) => row.status)).toEqual(["active", "superseded"]);
  });

  it("stays generic on delivery failure and leaves no usable OTP", async () => {
    const user = await createUser("delivery-failure", { emailVerified: true });
    const { engine, clock } = makeEngine(async () => {
      throw new Error("simulated provider rejection");
    });
    const app = appFor(engine, makeService(engine, clock));

    const response = await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ success: true });
    expect((await latestChallenge(user.id, "password_recovery"))?.status).toBe("failed");

    const verify = await api(app, "POST", "/auth/recovery/verify", {
      identifier: user.email,
      otp: "123456",
    });
    expect(verify.status).toBe(401);
  });

  it("rejects wrong, crossed-purpose, expired and replayed OTPs", async () => {
    const user = await createUser("otp-lifecycle", { emailVerified: true });
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));
    const login = createLoginService({ otp: engine, limiter: noPasswordLoginLimiter });

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const recoveryCode = latestSentCode(sent, user.email);
    await login.sendLoginOtp(user.email);
    const loginCode = latestSentCode(sent, user.email);

    for (const otp of [loginCode, recoveryCode === "000000" ? "111111" : "000000"]) {
      const response = await api(app, "POST", "/auth/recovery/verify", {
        identifier: user.email,
        otp,
      });
      expect(response.status).toBe(401);
      expect(await json(response)).toMatchObject({ code: "OTP_INVALID_OR_EXPIRED" });
    }
    expect((await verificationState(user.id, "password_recovery"))?.failedAttempts).toBe(2);

    const grant = await issueGrant(app, user.email, recoveryCode);
    expect(grant).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(expectedGrantHash(grant));
    expect(rows[0]?.tokenHash).not.toContain(grant);
    expect(rows[0]?.usedAt).toBeNull();

    const replay = await api(app, "POST", "/auth/recovery/verify", {
      identifier: user.email,
      otp: recoveryCode,
    });
    expect(replay.status).toBe(401);
    expect(await json(replay)).toMatchObject({ code: "OTP_INVALID_OR_EXPIRED" });

    clock.value += 11 * 60 * 1000;
    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const expiredCode = latestSentCode(sent, user.email);
    clock.value += 11 * 60 * 1000;
    const expired = await api(app, "POST", "/auth/recovery/verify", {
      identifier: user.email,
      otp: expiredCode,
    });
    expect(expired.status).toBe(401);
    expect(await json(expired)).toMatchObject({ code: "OTP_INVALID_OR_EXPIRED" });
  });

  it("locks recovery verification without blocking password login", async () => {
    const user = await createUser("lockout", { emailVerified: true });
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const code = latestSentCode(sent, user.email);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      const response = await api(app, "POST", "/auth/recovery/verify", {
        identifier: user.email,
        otp: wrong,
      });
      expect(response.status).toBe(401);
    }
    const locked = await api(app, "POST", "/auth/recovery/verify", {
      identifier: user.email,
      otp: code,
    });
    expect(locked.status).toBe(400);
    expect(await json(locked)).toMatchObject({ code: "OTP_LOCKED" });
    expect((await verificationState(user.id, "password_recovery"))?.failedAttempts).toBe(5);

    const login = createLoginService({ limiter: noPasswordLoginLimiter });
    await expect(login.loginWithIdentifier(user.email, "old-password123")).resolves.toMatchObject({
      id: user.id,
    });
  });

  it("consumes a grant once, changes the password and revokes sessions without signing in", async () => {
    const user = await createUser("reset", { emailVerified: true });
    const other = await createUser("unrelated", { emailVerified: true });
    const sessions = [track(await createSession(user.id)), track(await createSession(user.id))];
    const otherSession = track(await createSession(other.id));
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const grant = await issueGrant(app, user.email, latestSentCode(sent, user.email));

    const reset = await api(app, "POST", "/auth/recovery/reset", {
      resetToken: grant,
      newPassword: "brand-new-password",
    });
    expect(reset.status).toBe(200);
    expect(await json(reset)).toEqual({ success: true });
    expect(reset.headers.get("set-cookie")).toBeNull();

    const updated = await currentUser(user.id);
    expect(await verify("brand-new-password", updated?.passwordHash as string)).toBe(true);
    expect(await verify("old-password123", updated?.passwordHash as string)).toBe(false);
    expect(updated?.sessionVersion).toBe(1);
    expect((await latestChallenge(user.id, "password_recovery"))?.status).toBe("consumed");

    for (const session of sessions) {
      expect(await validateSession(session)).toBeNull();
      expect(await json(await api(app, "GET", "/auth/me", undefined, {
        Authorization: `Bearer ${session}`,
      }))).toEqual({ user: null });
    }
    expect(await validateSession(otherSession)).not.toBeNull();

    const replay = await api(app, "POST", "/auth/recovery/reset", {
      resetToken: grant,
      newPassword: "replay-password",
    });
    expect(replay.status).toBe(400);
    expect(await json(replay)).toMatchObject({ code: "RESET_GRANT_INVALID" });
    expect(await verify("brand-new-password", (await currentUser(user.id))?.passwordHash as string))
      .toBe(true);
    expect(await redis.keys("*").then((keys) => keys.some((key) => key.includes(user.email))))
      .toBe(false);
  });

  it("rejects grants with the wrong hash context, expired grants and non-grant tokens", async () => {
    const user = await createUser("grant-validation", { emailVerified: true });
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));
    const service = makeService(engine, clock);

    const legacy = await issueLegacyToken(user.id);
    await expect(service.resetPassword(legacy, "legacy-password")).rejects.toThrow(
      "Invalid or expired reset grant",
    );
    await expect(service.resetPassword(track(await createSession(user.id)), "session-password"))
      .rejects.toThrow("Invalid or expired reset grant");

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const grant = await issueGrant(app, user.email, latestSentCode(sent, user.email));
    clock.value += 11 * 60 * 1000;
    await expect(service.resetPassword(grant, "expired-password")).rejects.toThrow(
      "Invalid or expired reset grant",
    );
    expect(await verify("old-password123", (await currentUser(user.id))?.passwordHash as string))
      .toBe(true);
  });

  it("allows only one concurrent use of a grant and invalidates sibling grants", async () => {
    const user = await createUser("grant-races", { emailVerified: true });
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const firstGrant = await issueGrant(app, user.email, latestSentCode(sent, user.email));
    const results = await Promise.allSettled([
      api(app, "POST", "/auth/recovery/reset", {
        resetToken: firstGrant,
        newPassword: "concurrent-one",
      }),
      api(app, "POST", "/auth/recovery/reset", {
        resetToken: firstGrant,
        newPassword: "concurrent-two",
      }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    const statuses = results
      .map((result) => (result.status === "fulfilled" ? result.value.status : 0))
      .sort();
    expect(statuses).toEqual([200, 400]);
    expect((await currentUser(user.id))?.sessionVersion).toBe(1);

    clock.value += 61_000;
    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const siblingGrant = await issueGrant(app, user.email, latestSentCode(sent, user.email));
    clock.value += 61_000;
    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const laterGrant = await issueGrant(app, user.email, latestSentCode(sent, user.email));

    const siblingReset = await api(app, "POST", "/auth/recovery/reset", {
      resetToken: siblingGrant,
      newPassword: "sibling-password",
    });
    expect(siblingReset.status).toBe(200);
    const blocked = await api(app, "POST", "/auth/recovery/reset", {
      resetToken: laterGrant,
      newPassword: "later-password",
    });
    expect(blocked.status).toBe(400);
    expect((await currentUser(user.id))?.sessionVersion).toBe(2);
  });

  it("rolls back grant consumption when the password-change transaction fails", async () => {
    const user = await createUser("rollback", { emailVerified: true });
    await db.update(users).set({ sessionVersion: 2_147_483_647 }).where(eq(users.id, user.id));
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const grant = await issueGrant(app, user.email, latestSentCode(sent, user.email));
    const reset = await api(app, "POST", "/auth/recovery/reset", {
      resetToken: grant,
      newPassword: "should-not-apply",
    });
    expect(reset.status).toBe(500);

    const updated = await currentUser(user.id);
    expect(await verify("old-password123", updated?.passwordHash as string)).toBe(true);
    expect(updated?.sessionVersion).toBe(2_147_483_647);
    const [row] = await db
      .select()
      .from(passwordResetTokens)
      .where(and(
        eq(passwordResetTokens.userId, user.id),
        eq(passwordResetTokens.tokenHash, expectedGrantHash(grant)),
      ));
    expect(row?.usedAt).toBeNull();
    expect(await db.select().from(passwordResetTokens)
      .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt))))
      .toHaveLength(1);
  });

  it("invalidates old email-link tokens when a recovery grant is used", async () => {
    const user = await createUser("legacy-invalidation", { emailVerified: true });
    await issueLegacyToken(user.id);
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const grant = await issueGrant(app, user.email, latestSentCode(sent, user.email));
    expect((await api(app, "POST", "/auth/recovery/reset", {
      resetToken: grant,
      newPassword: "recovery-password",
    })).status).toBe(200);

    const rows = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, user.id));
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.usedAt).not.toBeNull();
  });

  it("disables the legacy email-link endpoints", async () => {
    const { engine, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    const forgot = await api(app, "POST", "/auth/forgot-password", {
      email: "someone@example.com",
    });
    expect(forgot.status).toBe(410);
    expect(await json(forgot)).toMatchObject({ code: "RECOVERY_LINK_FLOW_DISABLED" });

    const reset = await api(app, "POST", "/auth/reset-password", {
      token: "legacy-token",
      password: "password123",
    });
    expect(reset.status).toBe(410);
    expect(await json(reset)).toMatchObject({ code: "RECOVERY_LINK_FLOW_DISABLED" });
  });
});

describeDb("legacy unverified recovery", () => {
  it("recovers an unverified legacy account without verifying email or granting product access", async () => {
    const user = await createUser("legacy-unverified", { emailVerified: false });
    const oldSession = track(await createSession(user.id));
    const { engine, sent, clock } = makeEngine();
    const recovery = makeService(engine, clock);
    const app = appFor(engine, recovery);

    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const recoveryCode = sent.email.find(
      (item) => item.to === user.email && item.purpose === "password_recovery",
    )?.code as string;
    expect(recoveryCode).toMatch(/^\d{6}$/);

    const grant = await issueGrant(app, user.email, recoveryCode);
    const reset = await api(app, "POST", "/auth/recovery/reset", {
      resetToken: grant,
      newPassword: "new-password123",
    });
    expect(reset.status).toBe(200);
    expect(await json(reset)).toEqual({ success: true });

    const updated = await currentUser(user.id);
    expect(updated?.emailVerified).toBe(false);
    expect(updated?.sessionVersion).toBe(1);
    expect(await verify("new-password123", updated?.passwordHash as string)).toBe(true);
    expect(await verify("old-password123", updated?.passwordHash as string)).toBe(false);
    expect(await validateSession(oldSession)).toBeNull();

    const oldLogin = await api(app, "POST", "/auth/login", {
      identifier: user.email,
      password: "old-password123",
    });
    expect(oldLogin.status).toBe(401);
    const newLogin = await api(app, "POST", "/auth/login", {
      identifier: user.email,
      password: "new-password123",
    });
    expect(newLogin.status).toBe(200);
    const freshSession = track((await json(newLogin)).token as string);
    expect((await api(productApp, "GET", "/workouts", undefined, {
      Authorization: `Bearer ${freshSession}`,
    })).status).toBe(403);

    const signup = createSignupService(engine);
    await signup.requestLaterVerification(user.id, "email");
    const verificationCode = sent.email.filter(
      (item) => item.to === user.email && item.purpose === "email_verification",
    ).at(-1)?.code as string;
    const verified = await signup.verifyLaterVerification(user.id, {
      channel: "email",
      code: verificationCode,
    });
    expect(verified.user).toMatchObject({ emailVerified: true });
  });

  it("rejects pending signups and accounts without a usable stored email", async () => {
    const pending = await createUser("legacy-pending");
    await db.insert(otpChallenges).values({
      id: crypto.randomUUID(),
      userId: pending.id,
      destination: pending.email,
      channel: "email",
      purpose: "signup_email_verification",
      codeHash: "a".repeat(64),
      status: "active",
      expiresAt: new Date(Date.now() + 600_000),
    });

    const invalidEmail = `invalid-email-${run}`;
    createdEmails.push(invalidEmail);
    const [noEmailUser] = await db.insert(users).values({
      email: invalidEmail,
      name: "Invalid stored email",
      phone: phone(),
      phoneVerified: true,
      passwordHash: await hash("old-password123", 4),
      emailVerified: false,
    }).returning();
    createdUserIds.push(noEmailUser.id);

    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    const pendingResponse = await api(app, "POST", "/auth/recovery/send", {
      identifier: pending.email,
    });
    expect(pendingResponse.status).toBe(200);
    expect(await json(pendingResponse)).toEqual({ success: true });

    const noEmailResponse = await api(app, "POST", "/auth/recovery/send", {
      identifier: noEmailUser.phone,
    });
    expect(noEmailResponse.status).toBe(200);
    expect(await json(noEmailResponse)).toEqual({ success: true });

    expect(sent.email).toHaveLength(0);
    expect(await latestChallenge(pending.id, "password_recovery")).toBeUndefined();
    expect(await latestChallenge(noEmailUser.id, "password_recovery")).toBeUndefined();
  });

  it("keeps recovery OTP state isolated from email verification", async () => {
    const user = await createUser("legacy-isolation", { emailVerified: false });
    const { engine, sent, clock } = makeEngine();
    const app = appFor(engine, makeService(engine, clock));

    await engine.send({
      userId: user.id,
      destination: user.email,
      channel: "email",
      purpose: "email_verification",
    });
    const verificationCode = sent.email.at(-1)?.code as string;
    await api(app, "POST", "/auth/recovery/send", { identifier: user.email });
    const recoveryCode = sent.email.filter(
      (item) => item.to === user.email && item.purpose === "password_recovery",
    ).at(-1)?.code as string;
    await issueGrant(app, user.email, recoveryCode);

    expect((await latestChallenge(user.id, "email_verification"))?.status).toBe("active");
    expect(await engine.verify({
      userId: user.id,
      destination: user.email,
      channel: "email",
      purpose: "email_verification",
      code: verificationCode,
    })).toEqual({ status: "success" });
  });
});
