import { eq, and, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { users, passwordResetTokens } from "@fitpal/database";
import { redis } from "../lib/redis";
import { hash } from "@node-rs/bcrypt";
import crypto from "node:crypto";
import { EmailDeliveryError } from "./email/email.service";
import { otpEngine } from "./otp/engine";
import { isPendingSignupUser } from "./pending-account";
import { loginService } from "./login";
import type { EmailFailureReason } from "./email/email.provider";

const SESSION_DURATION = 7 * 24 * 60 * 60; // 7 days in seconds
const SESSION_PREFIX = "session:";
const SESSION_VERSION_PREFIX = "session:version:";
const SESSION_VERSION_TTL = 60; // Short enough to self-heal a lost cache write.

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function sessionVersionKey(userId: string) {
  return `${SESSION_VERSION_PREFIX}${hashToken(userId)}`;
}

type SessionUser = {
  sessionVersion: number;
  emailVerified: boolean;
  phoneVerified: boolean;
};

/**
 * Session eligibility is separate from product authorization. A live, non-pending
 * user may hold a session even when their email is unverified; requireAuth decides
 * whether that session may use product APIs.
 */
async function loadSessionUser(userId: string): Promise<SessionUser | null> {
  const [user] = await db
    .select({
      sessionVersion: users.sessionVersion,
      emailVerified: users.emailVerified,
      phoneVerified: users.phoneVerified,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return null;
  // A pending signup has no verified contact yet and still owns a signup
  // challenge. Do not let the relaxed session path admit it.
  if (!user.emailVerified && !user.phoneVerified && (await isPendingSignupUser(userId))) {
    return null;
  }
  return user;
}

/** Advisory cache only; validation always reads the authoritative users row. */
export async function setCachedSessionVersion(userId: string, version: number) {
  const key = sessionVersionKey(userId);
  try {
    await redis.set(key, String(version), "EX", SESSION_VERSION_TTL);
  } catch {
    await redis.del(key).catch(() => {});
    console.warn("[session] session version cache update failed");
  }
}

export async function clearCachedSessionVersion(userId: string) {
  await redis.del(sessionVersionKey(userId)).catch(() => {
    console.warn("[session] session version cache clear failed");
  });
}

/** Shared by OTP recovery and the legacy token flow. */
export async function applyPasswordChange(
  tx: DbTransaction,
  userId: string,
  passwordHash: string,
  now: Date,
) {
  // Consume sibling reset tokens in the same transaction before changing the
  // password, so a failed password update rolls their consumption back too.
  await tx
    .update(passwordResetTokens)
    .set({ usedAt: now })
    .where(and(eq(passwordResetTokens.userId, userId), isNull(passwordResetTokens.usedAt)));

  const [user] = await tx
    .update(users)
    .set({
      passwordHash,
      sessionVersion: sql`${users.sessionVersion} + 1`,
      updatedAt: now,
    })
    .where(eq(users.id, userId))
    .returning({ sessionVersion: users.sessionVersion });
  if (!user) throw new Error("Account not found");
  return user.sessionVersion;
}

export async function registerUser(email: string, password: string, name: string) {
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    throw new Error("Email already registered");
  }

  const passwordHash = await hash(password, 10);

  try {
    const [user] = await db.insert(users).values({ email, name, passwordHash }).returning();
    return { id: user.id, email: user.email, name: user.name };
  } catch (e) {
    // The pre-check is advisory; the unique constraint decides under races.
    // Map it to the same friendly message instead of leaking SQLSTATE.
    if ((e as { code?: string } | null)?.code === "23505") {
      throw new Error("Email already registered");
    }
    throw e;
  }
}

export async function loginWithPassword(email: string, password: string, clientIp?: string) {
  return loginService.loginWithIdentifier(email, password, clientIp);
}

export async function createSession(userId: string) {
  const user = await loadSessionUser(userId);
  if (!user) throw new Error("Contact verification required");
  const sessionId = crypto.randomUUID();
  const session = { userId, createdAt: Date.now(), version: user.sessionVersion };

  await redis.setex(`${SESSION_PREFIX}${sessionId}`, SESSION_DURATION, JSON.stringify(session));
  await setCachedSessionVersion(userId, user.sessionVersion);

  return sessionId;
}

export async function validateSession(sessionId: string) {
  const key = `${SESSION_PREFIX}${sessionId}`;
  const raw = await redis.get(key).catch(() => null);
  if (!raw) return null;

  type SessionRecord = { userId: string; createdAt: number; version?: number };
  let session: SessionRecord;
  try {
    session = JSON.parse(raw) as SessionRecord;
  } catch {
    return null;
  }
  if (
    typeof session?.userId !== "string" ||
    !Number.isFinite(session.createdAt)
  ) return null;

  let user: SessionUser | null;
  try {
    user = await loadSessionUser(session.userId);
  } catch {
    // A database failure is fail-closed, but must not destroy a valid session.
    console.warn("[session] session user lookup failed");
    return null;
  }
  if (!user) {
    await redis.del(key).catch(() => {});
    return null;
  }

  // Legacy sessions without a version remain usable only while the database version is 0.
  const hasVersion = Object.prototype.hasOwnProperty.call(session, "version");
  const recordedVersion: unknown = hasVersion ? session.version : 0;
  if (typeof recordedVersion !== "number" || !Number.isSafeInteger(recordedVersion) || recordedVersion < 0) {
    return null;
  }
  if (recordedVersion !== user.sessionVersion) {
    await redis.del(key).catch(() => {});
    return null;
  }
  // Verification state is authoritative from PostgreSQL. Rebuild the result
  // explicitly so a tampered Redis record cannot inject authorization fields.
  return {
    userId: session.userId,
    createdAt: session.createdAt,
    version: recordedVersion,
    emailVerified: user.emailVerified,
    phoneVerified: user.phoneVerified,
  };
}

export async function destroySession(sessionId: string): Promise<boolean> {
  try {
    await redis.del(`${SESSION_PREFIX}${sessionId}`);
    return true;
  } catch {
    console.warn("[session] session deletion failed");
    return false;
  }
}

export async function deleteAccount(userId: string) {
  // Hard delete - cascades will handle related data
  await db.delete(users).where(eq(users.id, userId));
  await clearCachedSessionVersion(userId);
  return { success: true };
}

type LegacyOtpPurpose = "email_verification" | "login";

const LEGACY_OTP_PURPOSE: Record<LegacyOtpPurpose, "email_verification" | "email_login"> = {
  email_verification: "email_verification",
  login: "email_login",
};

async function findUserByEmail(email: string) {
  const [user] = await db
    .select({ id: users.id, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return user;
}

/** Legacy route wrappers keep their contract while the engine owns all OTP state. */
export async function sendOtp(email: string, purpose: LegacyOtpPurpose, clientIp?: string) {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error("Invalid email address");
  }

  const user = await findUserByEmail(normalized);
  // Unknown accounts stay silent: no email is sent and no challenge is stored.
  if (!user) return { success: true };
  // Pending and unverified-email accounts cannot use login OTPs as a verification bypass.
  if (purpose === "login" && (!user.emailVerified || (await isPendingSignupUser(user.id)))) {
    return { success: true };
  }

  const result = await otpEngine.send({
    userId: user.id,
    destination: normalized,
    channel: "email",
    purpose: LEGACY_OTP_PURPOSE[purpose],
    clientIp,
  });

  switch (result.status) {
    case "sent":
    case "superseded":
    case "mock_not_delivered":
      return { success: true };
    case "delivery_failed":
      throw new EmailDeliveryError(result.reason as EmailFailureReason);
    case "cooldown":
      throw new Error("Please wait before requesting another code.");
    case "quota_exhausted":
      throw new Error("Too many codes requested. Try again later.");
    case "locked":
      throw new Error("Too many incorrect attempts. Request a new code after the lock expires.");
    case "rate_limited":
      throw new Error("Too many requests. Please try again later.");
    default:
      throw new Error("Invalid OTP request");
  }
}

export async function verifyOtp(
  email: string,
  code: string,
  purpose: LegacyOtpPurpose,
  clientIp?: string,
) {
  const user = await findUserByEmail(email.trim().toLowerCase());
  if (!user) throw new Error("Invalid or expired OTP");
  if (purpose === "login" && (!user.emailVerified || (await isPendingSignupUser(user.id)))) {
    throw new Error("Invalid or expired OTP");
  }

  const result = await otpEngine.verify({
    userId: user.id,
    destination: email.trim().toLowerCase(),
    channel: "email",
    purpose: LEGACY_OTP_PURPOSE[purpose],
    code,
    clientIp,
  });

  switch (result.status) {
    case "success":
      return { success: true };
    case "locked":
      throw new Error("Too many incorrect attempts. Request a new code after the lock expires.");
    case "rate_limited":
      throw new Error("Too many requests. Please try again later.");
    default:
      throw new Error("Invalid or expired OTP");
  }
}

export async function loginWithOtp(email: string) {
  // Legacy helper kept for callers that resolve a user after OTP verification.
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
  if (!user || !user.emailVerified || (await isPendingSignupUser(user.id))) {
    throw new Error("Contact verification required");
  }
  return user;
}
