import type { AxiosInstance } from 'axios';
import { isOtpComplete } from './otp';

export type RecoveryRequest = {
  url: '/auth/recovery/send' | '/auth/recovery/verify';
  body: unknown;
};

export type RecoveryResponse = { status: number; data: unknown };

export type RecoveryPost = (request: RecoveryRequest) => Promise<RecoveryResponse>;

export type RecoverySendResult =
  | { kind: 'sent' }
  | { kind: 'error'; message: string };

export type RecoveryVerifyResult =
  | { kind: 'verified'; resetToken: string; expiresIn: number }
  | { kind: 'error'; message: string };

/** Public client only. Recovery must never inherit a session or write one. */
export function createRecoveryPost(client: AxiosInstance): RecoveryPost {
  return async (request) => {
    try {
      const response = await client.post(request.url, request.body);
      return { status: response.status, data: response.data };
    } catch (error) {
      const response = (error as { response?: { status?: number; data?: unknown } }).response;
      if (typeof response?.status === 'number') {
        return { status: response.status, data: response.data };
      }
      throw error;
    }
  };
}

function messageFromResponse(data: unknown, fallback: string): string {
  const payload = data as { code?: unknown; message?: unknown } | undefined;
  const code = typeof payload?.code === 'string' ? payload.code : undefined;

  switch (code) {
    case 'OTP_INVALID_OR_EXPIRED':
      return 'That code is incorrect or has expired.';
    case 'OTP_LOCKED':
      return 'Too many incorrect attempts. Please try again later.';
    case 'RATE_LIMITED':
      return 'Too many requests. Please try again later.';
    case 'VALIDATION_ERROR':
      return 'Enter the 6-digit code.';
    default:
      return typeof payload?.message === 'string' && payload.message.length > 0
        ? payload.message
        : fallback;
  }
}

export async function sendRecoveryCode(
  identifier: string,
  post: RecoveryPost,
): Promise<RecoverySendResult> {
  if (!identifier.trim()) {
    return { kind: 'error', message: 'Enter your email or phone number.' };
  }
  try {
    const response = await post({
      url: '/auth/recovery/send',
      body: { identifier: identifier.trim() },
    });
    if (response.status >= 200 && response.status < 300) return { kind: 'sent' };
    return {
      kind: 'error',
      message: messageFromResponse(
        response.data,
        "We couldn't send the code. Please try again.",
      ),
    };
  } catch {
    return {
      kind: 'error',
      message: "We couldn't reach FitPal. Check your connection and try again.",
    };
  }
}

export async function verifyRecoveryCode(
  identifier: string,
  code: string,
  post: RecoveryPost,
): Promise<RecoveryVerifyResult> {
  if (!isOtpComplete(code)) {
    return { kind: 'error', message: 'Enter the 6-digit code.' };
  }
  try {
    const response = await post({
      url: '/auth/recovery/verify',
      body: { identifier: identifier.trim(), otp: code },
    });
    const data = response.data as {
      verified?: unknown;
      resetToken?: unknown;
      expiresIn?: unknown;
    } | null;

    if (
      response.status >= 200 &&
      response.status < 300 &&
      data?.verified === true &&
      typeof data.resetToken === 'string'
    ) {
      return {
        kind: 'verified',
        resetToken: data.resetToken,
        expiresIn: typeof data.expiresIn === 'number' ? data.expiresIn : 600,
      };
    }
    return {
      kind: 'error',
      message: messageFromResponse(
        response.data,
        "We couldn't verify that code. Please try again.",
      ),
    };
  } catch {
    return {
      kind: 'error',
      message: "We couldn't reach FitPal. Check your connection and try again.",
    };
  }
}
