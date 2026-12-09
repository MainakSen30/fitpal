import { createMiddleware } from "hono/factory";
import { getCookie } from "hono/cookie";
import type { Context } from "hono";
import { parseBearerToken } from "../lib/bearer";
import { ApiError, API_ERROR_CODES as CODES, errorResponse } from "../lib/errors";
import { validateSession } from "../services/auth";

const SESSION_COOKIE = "session";

/**
 * Session token travels two ways: web uses the HttpOnly cookie, mobile sends
 * `Authorization: Bearer <sessionId>` (Expo SecureStore has no cookie jar).
 * Header wins so mobile doesn't need cookies; cookie keeps web working.
 */
export function sessionTokenFromRequest(c: Context): string | undefined {
  const bearer = parseBearerToken(c.req.header("Authorization"));
  if (bearer) return bearer;
  return getCookie(c, SESSION_COOKIE);
}

/** Environment declared by the auth middleware — attach to routers that mount
 * it so `c.get("userId")` / `c.get("sessionId")` typecheck. */
export type AuthEnv = {
  Variables: {
    userId: string;
    sessionId: string;
    emailVerified: boolean;
    phoneVerified: boolean;
  };
};

type AuthContext = Context<AuthEnv>;

/** Resolve the session and attach the live, database-derived authorization state. */
async function resolveSession(c: AuthContext): Promise<boolean> {
  const sessionId = sessionTokenFromRequest(c);
  if (!sessionId) return false;

  const session = await validateSession(sessionId);
  if (!session) return false;

  c.set("userId", session.userId);
  c.set("sessionId", sessionId);
  // Never trust a Redis field: validateSession rebuilds these from PostgreSQL.
  c.set("emailVerified", session.emailVerified === true);
  c.set("phoneVerified", session.phoneVerified === true);
  return true;
}

const unauthorized = (c: AuthContext) => c.json({ error: "Unauthorized" }, 401);

/**
 * Session-only authentication. Use only for explicitly approved account,
 * session and verification operations.
 */
export const requireSession = createMiddleware<AuthEnv>(async (c, next) => {
  if (!(await resolveSession(c))) return unauthorized(c);
  await next();
});

/**
 * Product authentication. A valid session is necessary but not sufficient:
 * the live email verification flag must be exactly true.
 */
export const requireAuth = createMiddleware<AuthEnv>(async (c, next) => {
  if (!(await resolveSession(c))) return unauthorized(c);
  if (c.get("emailVerified") !== true) {
    return errorResponse(c, new ApiError("Email verification required", 403, {
      code: CODES.EMAIL_VERIFICATION_REQUIRED,
    }));
  }
  await next();
});
