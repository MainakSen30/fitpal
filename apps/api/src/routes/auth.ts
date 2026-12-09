import { Hono, type Env, type ValidationTargets } from "hono";
import { z } from "zod";
import { zValidator, type Hook } from "@hono/zod-validator";
import {
  createSession,
  destroySession,
  deleteAccount,
  sendOtp,
  verifyOtp,
  validateSession,
} from "../services/auth";
import { googleOAuthService, type GoogleOAuthService } from "../services/google-oauth";
import { signupService, SignupDeliveryError, type SignupService } from "../services/signup";
import { loginService, type LoginService } from "../services/login";
import {
  noIpLimiter,
  redisIpLimiter,
  ipRateLimitRetryAfterSeconds,
  type IpRateLimiter,
  type IpRateLimitAction,
} from "../services/otp/ip-limit";
import { recoveryService, type RecoveryService } from "../services/recovery";
import {
  otpSendSchema,
  otpVerifySchema,
  passwordLoginSchema,
  recoveryResetSchema,
  recoverySendSchema,
  recoveryVerifySchema,
  signupRegistrationSchema,
  MAX_TOKEN,
} from "../validators/auth";
import { requireSession, sessionTokenFromRequest, type AuthEnv } from "../middleware/requireAuth";
import { serializeSessionCookie } from "../lib/cookies";
import { clientIpFromRequest } from "../lib/client-ip";
import { clearCsrfToken, getOrCreateCsrfToken } from "../lib/csrf";
import { ApiError, API_ERROR_CODES as CODES, errorResponse } from "../lib/errors";
import { users } from "@fitpal/database";
import { eq } from "drizzle-orm";
import { db } from "../db";

export function createAuthRoutes(
  signup: SignupService = signupService,
  login: LoginService = loginService,
  recovery: RecoveryService = recoveryService,
  googleOAuth: GoogleOAuthService = googleOAuthService,
  // Factory callers inject a no-op limiter; the production export opts in below.
  ipLimiter: IpRateLimiter = noIpLimiter,
) {
  const auth = new Hono<AuthEnv>();

  async function allowIp(c: Parameters<typeof clientIpFromRequest>[0], action: IpRateLimitAction) {
    return ipLimiter.allow(action, clientIpFromRequest(c) ?? "unknown", new Date());
  }

  const signupValidationError: Hook<unknown, Env, string, keyof ValidationTargets> = (result, c) => {
    if (!result.success) {
      return c.json({ error: "Invalid request", code: CODES.VALIDATION_ERROR }, 400);
    }
  };

  function ipRateLimitError(c: Parameters<typeof errorResponse>[0]) {
    return errorResponse(c, new ApiError("Too many requests. Please try again later.", 429, {
      code: CODES.RATE_LIMITED,
      retryAfterSeconds: ipRateLimitRetryAfterSeconds(new Date()),
    }));
  }

  function signupErrorResponse(c: Parameters<typeof errorResponse>[0], error: unknown) {
    if (error instanceof SignupDeliveryError) {
      return c.json({
        error: error.message,
        code: CODES.OTP_DELIVERY_FAILED,
        continuationToken: error.continuationToken,
      }, error.status);
    }
    if (error instanceof ApiError) return errorResponse(c, error);
    // postgres-js exposes the SQLSTATE on thrown errors.
    const sqlState = (error as { code?: string } | null)?.code;
    if (sqlState === "23505") {
      return errorResponse(c, new ApiError("Registration could not be completed", 409, {
        code: CODES.IDENTITY_ALREADY_REGISTERED,
      }));
    }
    if (sqlState === "23503" || sqlState === "23514") {
      return errorResponse(c, new ApiError("Invalid request", sqlState === "23503" ? 400 : 422, {
        code: CODES.VALIDATION_ERROR,
      }));
    }
    return errorResponse(c, new ApiError("Unexpected server error", 500, {
      code: CODES.INTERNAL_ERROR,
    }));
  }

  // Double-submit CSRF token for browser clients. Safe to call without a
  // session; the client reads the cookie and echoes it in X-CSRF-Token.
  auth.get("/csrf", (c) => {
    return c.json({ csrfToken: getOrCreateCsrfToken(c) });
  });

  // Normal registration creates a pending account and starts signup verification.
  // No session is created until a contact has been verified.
  auth.post("/register", zValidator("json", signupRegistrationSchema, signupValidationError), async (c) => {
    if (!(await allowIp(c, "register"))) return ipRateLimitError(c);
    try {
      const result = await signup.register(c.req.valid("json"), clientIpFromRequest(c));
      return c.json(result, 202);
    } catch (e) {
      return signupErrorResponse(c, e);
    }
  });

  auth.post("/signup/verify", zValidator("json", z.object({
    userId: z.string().uuid(),
    channel: z.enum(["email", "sms"]),
    code: z.string().length(6),
  }), signupValidationError), async (c) => {
    if (!(await allowIp(c, "lookup"))) return ipRateLimitError(c);
    try {
      const { userId, channel, code } = c.req.valid("json");
      const result = await signup.verifyInitial({ userId, channel, code }, clientIpFromRequest(c));
      c.header("Set-Cookie", serializeSessionCookie(result.token));
      getOrCreateCsrfToken(c);
      return c.json(result);
    } catch (e) {
      return signupErrorResponse(c, e);
    }
  });

  auth.post("/signup/resend", zValidator("json", z.object({
    userId: z.string().uuid().optional(),
    continuationToken: z.string().min(1).max(MAX_TOKEN).optional(),
  }).refine((value) => Boolean(value.userId) !== Boolean(value.continuationToken), {
    message: "Provide userId or continuationToken",
  }), signupValidationError), async (c) => {
    if (!(await allowIp(c, "lookup"))) return ipRateLimitError(c);
    try {
      return c.json(await signup.resendInitial(c.req.valid("json"), clientIpFromRequest(c)));
    } catch (e) {
      return signupErrorResponse(c, e);
    }
  });

  // Progressive verification for accounts that already completed signup.
  auth.post("/verification/send", requireSession, zValidator("json", z.object({
    channel: z.enum(["email", "sms"]),
  })), async (c) => {
    try {
      return c.json(await signup.requestLaterVerification(
        c.get("userId"),
        c.req.valid("json").channel,
        clientIpFromRequest(c),
      ));
    } catch (e) {
      return errorResponse(c, e);
    }
  });

  auth.post("/verification/verify", requireSession, zValidator("json", z.object({
    channel: z.enum(["email", "sms"]),
    code: z.string().length(6),
  })), async (c) => {
    try {
      const { channel, code } = c.req.valid("json");
      return c.json(await signup.verifyLaterVerification(
        c.get("userId"),
        { channel, code },
        clientIpFromRequest(c),
      ));
    } catch (e) {
      return errorResponse(c, e);
    }
  });

  // OTP send: legacy email verification stays on its old contract; login
  // channel and purpose are derived from the normalized identifier.
  auth.post("/otp/send", zValidator("json", otpSendSchema), async (c) => {
    // Same generic answer for unknown accounts, cooldowns and delivery failures:
    // status differences would reveal whether a verified contact exists.
    if (!(await allowIp(c, "lookup"))) return c.json({ success: true });
    try {
      const { identifier, email, purpose } = c.req.valid("json");
      const destination = identifier ?? email;
      if (!destination) throw new ApiError("Invalid login identifier", 400);

      if (purpose === "email_verification") {
        await sendOtp(destination, "email_verification", clientIpFromRequest(c));
      } else {
        await login.sendLoginOtp(destination, clientIpFromRequest(c));
      }
    } catch {
      // Intentionally silent.
    }
    return c.json({ success: true });
  });

  // OTP verify: login codes create a session; verification codes stay silent.
  auth.post("/otp/verify", zValidator("json", otpVerifySchema), async (c) => {
    if (!(await allowIp(c, "lookup"))) {
      return errorResponse(c, new ApiError("Too many requests. Please try again later.", 429));
    }
    try {
      const { identifier, email, code, purpose } = c.req.valid("json");
      const destination = identifier ?? email;
      if (!destination) throw new ApiError("Invalid or expired OTP", 401);

      if (purpose === "email_verification") {
        await verifyOtp(destination, code, "email_verification", clientIpFromRequest(c));
        return c.json({ success: true });
      }

      const user = await login.verifyLoginOtp(destination, code, clientIpFromRequest(c));
      const sessionId = await createSession(user.id);
      c.header("Set-Cookie", serializeSessionCookie(sessionId));
      getOrCreateCsrfToken(c);
      return c.json({ user, token: sessionId });
    } catch (e) {
      if (e instanceof ApiError) return errorResponse(c, e);
      return c.json({ error: "Invalid or expired OTP" }, 401);
    }
  });

  // Password login: identifier accepts email or E.164 phone; email is legacy.
  auth.post("/login", zValidator("json", passwordLoginSchema), async (c) => {
    try {
      const { identifier, email, password } = c.req.valid("json");
      const user = await login.loginWithIdentifier(
        identifier ?? email as string,
        password,
        clientIpFromRequest(c),
      );
      const sessionId = await createSession(user.id);

      c.header("Set-Cookie", serializeSessionCookie(sessionId));
      getOrCreateCsrfToken(c);
      return c.json({
        user,
        // sessionId returned for mobile: SecureStore keeps it, sent as Bearer.
        token: sessionId,
      });
    } catch (e) {
      if (e instanceof ApiError) return errorResponse(c, e);
      return c.json({ error: "Invalid login credentials" }, 401);
    }
  });

  // Google OAuth — server-owned state/nonce decide the validated return target.
  auth.get("/google", async (c) => {
    try {
      return c.redirect(await googleOAuth.authorizationUrl(
        c.req.query("scheme"),
        clientIpFromRequest(c),
      ));
    } catch (e) {
      return errorResponse(c, e);
    }
  });

  // Google OAuth callback — state is consumed before any code exchange.
  auth.get("/google/callback", async (c) => {
    try {
      const result = await googleOAuth.handleCallback({
        state: c.req.query("state"),
        code: c.req.query("code"),
        error: c.req.query("error"),
        clientIp: clientIpFromRequest(c),
      });
      if (result.sessionId) {
        c.header("Set-Cookie", serializeSessionCookie(result.sessionId));
        getOrCreateCsrfToken(c);
      }
      return c.redirect(result.destination);
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) return errorResponse(c, e);
      return c.redirect("/login?error=google_auth_failed");
    }
  });

  // Mobile-only one-time exchange. Returns the existing Bearer session token;
  // no token is ever placed in a deep-link URL.
  auth.post("/google/exchange", zValidator("json", z.object({
    code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    scheme: z.string().trim().min(1).max(64),
  }), (result, c) => {
    if (!result.success) {
      return c.json({ error: "Invalid or expired Google exchange code" }, 400);
    }
  }), async (c) => {
    try {
      const { code, scheme } = c.req.valid("json");
      return c.json(await googleOAuth.exchangeMobileCode(code, scheme, clientIpFromRequest(c)));
    } catch (e) {
      return errorResponse(c, e);
    }
  });

  // Code-based recovery. The identifier only locates the account; delivery is
  // always to its verified email. Verification issues a separate reset grant,
  // and only the reset step changes the password. None of these create a session.
  auth.post("/recovery/send", zValidator("json", recoverySendSchema), async (c) => {
    if (!(await allowIp(c, "lookup"))) return c.json({ success: true });
    try {
      await recovery.sendCode(c.req.valid("json").identifier, clientIpFromRequest(c));
    } catch {
      // Even delivery/storage failures get the same external answer.
    }
    return c.json({ success: true });
  });

  auth.post("/recovery/verify", zValidator("json", recoveryVerifySchema), async (c) => {
    if (!(await allowIp(c, "verify"))) {
      return errorResponse(c, new ApiError("Too many requests. Please try again later.", 429, {
        code: CODES.RATE_LIMITED,
        retryAfterSeconds: ipRateLimitRetryAfterSeconds(new Date()),
      }));
    }
    try {
      const { identifier, otp } = c.req.valid("json");
      return c.json(await recovery.verifyCode(identifier, otp, clientIpFromRequest(c)));
    } catch (e) {
      return errorResponse(c, e);
    }
  });

  auth.post("/recovery/reset", zValidator("json", recoveryResetSchema), async (c) => {
    if (!(await allowIp(c, "verify"))) {
      return errorResponse(c, new ApiError("Too many requests. Please try again later.", 429, {
        code: CODES.RATE_LIMITED,
        retryAfterSeconds: ipRateLimitRetryAfterSeconds(new Date()),
      }));
    }
    try {
      const { resetToken, newPassword } = c.req.valid("json");
      await recovery.resetPassword(resetToken, newPassword);
      return c.json({ success: true });
    } catch (e) {
      return errorResponse(c, e);
    }
  });

  // The email-link flow is gone. Keep the paths so stale clients get a clear
  // protocol response instead of a 404 that looks like a bad route.
  const linkFlowGone = (c: Parameters<typeof errorResponse>[0]) =>
    errorResponse(c, new ApiError("Password reset links are no longer supported", 410, {
      code: CODES.RECOVERY_LINK_FLOW_DISABLED,
    }));
  auth.post("/forgot-password", linkFlowGone);
  auth.post("/reset-password", linkFlowGone);

  // Logout
  auth.post("/logout", async (c) => {
    // Mobile sends the session as Bearer; web relies on the cookie.
    const sessionId = sessionTokenFromRequest(c);
    const revoked = sessionId ? await destroySession(sessionId) : true;
    c.header("Set-Cookie", serializeSessionCookie("", 0));
    clearCsrfToken(c);
    if (!revoked) return errorResponse(c, new ApiError("Unable to revoke session", 503));
    return c.json({ success: true });
  });

  // Delete account (requires auth)
  auth.delete("/account", requireSession, async (c) => {
    try {
      const userId = c.get("userId") as string;
      const sessionId = c.get("sessionId") as string;
      // Best effort only: the database delete is the authoritative revocation.
      await destroySession(sessionId);
      await deleteAccount(userId);
      c.header("Set-Cookie", serializeSessionCookie("", 0));
      clearCsrfToken(c);
      return c.json({ success: true });
    } catch (e) {
      return errorResponse(c, e);
    }
  });

  // Get current session
  auth.get("/me", async (c) => {
    const sessionId = sessionTokenFromRequest(c);
    if (!sessionId) {
      return c.json({ user: null });
    }
    const session = await validateSession(sessionId);
    if (!session) {
      return c.json({ user: null });
    }

    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user) return c.json({ user: null });

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        phone: user.phone,
        emailVerified: user.emailVerified,
        phoneVerified: user.phoneVerified,
      },
    });
  });

  return auth;
}

export const authRoutes = createAuthRoutes(
  undefined,
  undefined,
  undefined,
  undefined,
  redisIpLimiter,
);
