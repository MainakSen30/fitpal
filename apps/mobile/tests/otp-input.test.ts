/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import {
  getOtpInputState,
  isOtpComplete,
  maskOtpDestination,
  normalizeOtpInput,
  otpResendCooldownRemaining,
  OTP_LENGTH,
} from '../src/lib/otp';

describe('six-digit OTP input state', () => {
  it('starts empty with the first position active', () => {
    const state = getOtpInputState('');
    expect(state.code).toBe('');
    expect(state.filledCount).toBe(0);
    expect(state.complete).toBe(false);
    expect(state.indicators).toEqual(['active', 'empty', 'empty', 'empty', 'empty', 'empty']);
    expect(state.accessibilityLabel).toBe('Verification code, 0 of 6 digits entered.');
  });

  it('fills indicators immediately for one and three digits', () => {
    expect(getOtpInputState('1').indicators).toEqual([
      'filled', 'active', 'empty', 'empty', 'empty', 'empty',
    ]);
    expect(getOtpInputState('123').indicators).toEqual([
      'filled', 'filled', 'filled', 'active', 'empty', 'empty',
    ]);
    expect(getOtpInputState('123').accessibilityLabel).toBe(
      'Verification code, 3 of 6 digits entered.',
    );
  });

  it('shows six filled indicators and no active slot when complete', () => {
    const state = getOtpInputState('123456');
    expect(state.indicators).toEqual(Array(OTP_LENGTH).fill('filled'));
    expect(state.complete).toBe(true);
    expect(isOtpComplete(state.code)).toBe(true);
  });

  it('strips non-digits and rejects an extra digit', () => {
    expect(normalizeOtpInput('12a34-56x78')).toBe('123456');
    expect(getOtpInputState('12a34-56x78').code).toBe('123456');
    expect(normalizeOtpInput('0000007').length).toBe(OTP_LENGTH);
  });

  it('accepts a pasted six-digit code and handles backspace and clear', () => {
    expect(getOtpInputState('123 456').code).toBe('123456');
    const afterBackspace = getOtpInputState('123456'.slice(0, -1));
    expect(afterBackspace.code).toBe('12345');
    expect(afterBackspace.indicators[5]).toBe('active');
    expect(getOtpInputState('').filledCount).toBe(0);
  });

  it('disables input while verifying or explicitly disabled', () => {
    expect(getOtpInputState('123456', { verifying: true }).editable).toBe(false);
    expect(getOtpInputState('123456', { disabled: true }).editable).toBe(false);
    expect(getOtpInputState('123456').editable).toBe(true);
    expect(getOtpInputState('12345', { verifying: true }).busy).toBe(true);
  });

  it('paces resend locally without touching signup state', () => {
    expect(otpResendCooldownRemaining(1_000, 1_000)).toBe(60);
    expect(otpResendCooldownRemaining(1_000, 31_000)).toBe(30);
    expect(otpResendCooldownRemaining(1_000, 61_000)).toBe(0);
  });
});

describe('masked OTP destination', () => {
  it('masks an email local part without revealing it', () => {
    const masked = maskOtpDestination('ada.lovelace@example.com');
    expect(masked).toBe('a***@example.com');
    expect(masked).not.toContain('lovelace');
  });

  it('keeps only the last four digits of a phone identifier', () => {
    expect(maskOtpDestination('+14155550123')).toBe('••••••••0123');
  });

  it('falls back safely for an unrecognized identifier', () => {
    expect(maskOtpDestination('client-42')).toBe('your account');
  });
});
