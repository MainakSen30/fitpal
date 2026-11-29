export const OTP_LENGTH = 6;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;

export type OtpIndicatorState = 'empty' | 'active' | 'filled';

export type OtpInputState = {
  code: string;
  filledCount: number;
  complete: boolean;
  editable: boolean;
  busy: boolean;
  accessibilityLabel: string;
  indicators: OtpIndicatorState[];
};

/** Shared six-digit input rules for signup and recovery UI. Never stores a code. */
export function normalizeOtpInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, OTP_LENGTH);
}

export function isOtpComplete(value: string): boolean {
  return /^\d{6}$/.test(value);
}

/** Local resend pacing only; the backend remains authoritative. */
export function otpResendCooldownRemaining(updatedAt: number, now: number): number {
  if (!Number.isFinite(updatedAt) || !Number.isFinite(now)) return 60;
  const elapsed = now - updatedAt;
  if (elapsed < 0) return 60;
  return Math.max(0, Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000));
}

export function getOtpInputState(
  value: string,
  options: { disabled?: boolean; verifying?: boolean } = {},
): OtpInputState {
  const code = normalizeOtpInput(value);
  const busy = Boolean(options.verifying);
  const editable = !options.disabled && !busy;

  return {
    code,
    filledCount: code.length,
    complete: isOtpComplete(code),
    editable,
    busy,
    accessibilityLabel: `Verification code, ${code.length} of ${OTP_LENGTH} digits entered.`,
    indicators: Array.from({ length: OTP_LENGTH }, (_, index) => {
      if (index < code.length) return 'filled';
      return index === code.length ? 'active' : 'empty';
    }),
  };
}

/** Masks a destination for display; recovery never reveals the full email. */
export function maskOtpDestination(identifier: string): string {
  const value = identifier.trim();
  const at = value.indexOf('@');
  if (at > 0) return `${value[0]}***${value.slice(at)}`;

  const digits = value.replace(/\D/g, '');
  if (digits.length < 4) return 'your account';
  const hidden = value.slice(0, value.length - 4).replace(/./g, '•');
  return `${hidden}${digits.slice(-4)}`;
}
