import crypto from "node:crypto";
import { otpChallenges, passwordResetTokens, users } from "@fitpal/database";
import { and, eq, gt, isNull } from "drizzle-orm";
import { hash } from "@node-rs/bcrypt";
import { db } from "../db";
import { ApiError, API_ERROR_CODES as CODES } from "../lib/errors";
import { applyPasswordChange, setCachedSessionVersion } from "./auth";
import { normalizeLoginIdentifier } from "./login";
import { isPendingSignupUser } from "./pending-account";
import { loadOtpConfig } from "./otp/config";
import { otpEngine as defaultOtpEngine, type OtpEngine } from "./otp/engine";
import type { VerifyOtpResult } from "./otp/types";

const RESET_GRANT_TTL_SECONDS = 10 * 60;
const RESET_GRANT_PURPOSE = "password-reset-grant";

export type RecoveryDeps = {
  otp?: Pick<OtpEngine, "send" | "verify">;
  hashPassword?: (password: string) => Promise<string>;
  now?: () => Date;
  pepper?: string;
};

export type RecoverySendResult =
  | { status: "accepted" }
  | { status: "ignored" }
  | { status: "not_delivered"; reason: string };

export type RecoveryVerifyResult = {
  verified: true;
  resetToken: string;
  expiresIn: number;
};

const invalidCode = () =>
  new ApiError("Invalid or expired recovery code", 401, {
    code: CODES.OTP_INVALID_OR_EXPIRED,
  });

const invalidGrant = () =>
  new ApiError("Invalid or expired reset grant", 400, {
    code: CODES.RESET_GRANT_INVALID,
  });

function verifyFailure(result: VerifyOtpResult): ApiError {
  if (result.status === "locked") {
    return new ApiError("Too many incorrect attempts. Try again later.", 400, {
      code: CODES.OTP_LOCKED,
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
  if (result.status === "rate_limited") {
    return new ApiError("Too many requests. Please try again later.", 429, {
      code: CODES.RATE_LIMITED,
    });
  }
  return invalidCode();
}

/** Grants and OTP codes share the server secret but never share a hash context. */
function hashGrant(token: string, pepper: string) {
  return crypto
    .createHmac("sha256", pepper)
    .update(`${RESET_GRANT_PURPOSE}\0${token}`)
    .digest("hex");
}

type RecoverableUser = {
  id: string;
  email: string;
};

/**
 * The identifier only locates the account. Delivery always targets the stored,
 * verified email; no client-supplied destination is ever used.
 */
async function findRecoverableUser(identifier: string): Promise<RecoverableUser | null> {
  const normalized = normalizeLoginIdentifier(identifier);
  if (!normalized) return null;

  const column = normalized.kind === "email" ? users.email : users.phone;
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      phoneVerified: users.phoneVerified,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(eq(column, normalized.value))
    .limit(1);

  if (!user?.passwordHash) return null;
  if (normalized.kind === "sms" && !user.phoneVerified) return null;
  // Completed legacy accounts may still have an unverified email. Pending
  // signups must finish signup instead of using recovery as a bypass.
  if (await isPendingSignupUser(user.id)) return null;

  const storedEmail = normalizeLoginIdentifier(user.email);
  if (!storedEmail || storedEmail.kind !== "email") return null;
  return { id: user.id, email: storedEmail.value };
}

export function createRecoveryService(deps: RecoveryDeps = {}) {
  const otp = deps.otp ?? defaultOtpEngine;
  const hashPassword = deps.hashPassword ?? ((password: string) => hash(password, 10));
  const now = deps.now ?? (() => new Date());
  const pepper = deps.pepper ?? loadOtpConfig().pepper;

  return {
    async sendCode(identifier: string, clientIp?: string): Promise<RecoverySendResult> {
      const user = await findRecoverableUser(identifier);
      if (!user) return { status: "ignored" };

      const result = await otp.send({
        userId: user.id,
        destination: user.email,
        channel: "email",
        purpose: "password_recovery",
        clientIp,
      });
      if (result.status === "sent" || result.status === "superseded") {
        return { status: "accepted" };
      }
      return { status: "not_delivered", reason: result.status };
    },

    async verifyCode(
      identifier: string,
      code: string,
      clientIp?: string,
    ): Promise<RecoveryVerifyResult> {
      const user = await findRecoverableUser(identifier);
      if (!user) throw invalidCode();

      const result = await otp.verify({
        userId: user.id,
        destination: user.email,
        channel: "email",
        purpose: "password_recovery",
        code,
        clientIp,
      });
      if (result.status !== "success") throw verifyFailure(result);

      const token = crypto.randomBytes(32).toString("base64url");
      const expiresAt = new Date(now().getTime() + RESET_GRANT_TTL_SECONDS * 1000);
      await db.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: hashGrant(token, pepper),
        expiresAt,
      });
      return { verified: true, resetToken: token, expiresIn: RESET_GRANT_TTL_SECONDS };
    },

    async resetPassword(resetToken: string, newPassword: string) {
      const tokenHash = hashGrant(resetToken, pepper);
      const timestamp = now();

      // Reject impossible grants before bcrypt; the conditional claim below is authoritative.
      const [candidate] = await db
        .select({ userId: passwordResetTokens.userId })
        .from(passwordResetTokens)
        .where(and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, timestamp),
        ))
        .limit(1);
      if (!candidate) throw invalidGrant();

      const passwordHash = await hashPassword(newPassword);
      const claimed = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(passwordResetTokens)
          .set({ usedAt: timestamp })
          .where(and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, timestamp),
          ))
          .returning({ userId: passwordResetTokens.userId });
        if (!row) throw invalidGrant();

        await tx
          .update(otpChallenges)
          .set({ status: "superseded" })
          .where(and(
            eq(otpChallenges.userId, row.userId),
            eq(otpChallenges.purpose, "password_recovery"),
            eq(otpChallenges.status, "active"),
          ));

        const sessionVersion = await applyPasswordChange(tx, row.userId, passwordHash, timestamp);
        return { userId: row.userId, sessionVersion };
      });

      await setCachedSessionVersion(claimed.userId, claimed.sessionVersion);
      return { success: true as const };
    },
  };
}

export type RecoveryService = ReturnType<typeof createRecoveryService>;

export const recoveryService = createRecoveryService();
