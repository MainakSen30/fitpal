/// <reference types="bun-types" />
import { beforeEach, describe, expect, it, mock } from 'bun:test';
import {
  resetRecoveryPassword,
  sendRecoveryCode,
  verifyRecoveryCode,
  type RecoveryPost,
} from './recovery';

const post = mock<RecoveryPost>(async () => ({ status: 200, data: { success: true } }));

beforeEach(() => {
  post.mockClear();
  post.mockImplementation(async () => ({ status: 200, data: { success: true } }));
});

describe('password recovery OTP client', () => {
  it('sends only the identifier to the real recovery endpoint', async () => {
    const result = await sendRecoveryCode('  ada@example.com ', post);

    expect(result).toEqual({ kind: 'sent' });
    expect(post).toHaveBeenCalledWith({
      url: '/auth/recovery/send',
      body: { identifier: 'ada@example.com' },
    });
  });

  it('never invents a destination email or accepts an empty identifier', async () => {
    const result = await sendRecoveryCode('   ', post);
    expect(result.kind).toBe('error');
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps network failures generic', async () => {
    post.mockImplementation(async () => { throw new Error('socket failure'); });
    const result = await sendRecoveryCode('ada@example.com', post);
    expect(result.kind).toBe('error');
    if (result.kind === 'error') expect(result.message).not.toContain('socket');
  });

  it('verifies with the real recovery endpoint and returns the grant in memory only', async () => {
    post.mockImplementation(async () => ({
      status: 200,
      data: { verified: true, resetToken: 'grant-token', expiresIn: 600 },
    }));
    const result = await verifyRecoveryCode('ada@example.com', '123456', post);

    expect(post).toHaveBeenCalledWith({
      url: '/auth/recovery/verify',
      body: { identifier: 'ada@example.com', otp: '123456' },
    });
    expect(result).toEqual({ kind: 'verified', resetToken: 'grant-token', expiresIn: 600 });
  });

  it('never submits fewer than six digits or a non-numeric code', async () => {
    expect((await verifyRecoveryCode('ada@example.com', '12345', post)).kind).toBe('error');
    expect((await verifyRecoveryCode('ada@example.com', '12ab56', post)).kind).toBe('error');
    expect(post).not.toHaveBeenCalled();
  });

  it('maps invalid, locked and rate-limited codes to concise messages', async () => {
    post.mockImplementation(async () => ({
      status: 401,
      data: { code: 'OTP_INVALID_OR_EXPIRED', error: 'Invalid or expired recovery code' },
    }));
    const invalid = await verifyRecoveryCode('ada@example.com', '123456', post);
    expect(invalid.kind).toBe('error');
    if (invalid.kind === 'error') {
      expect(invalid.message).toBe('That code is incorrect or has expired.');
      expect(invalid.message).not.toContain('Invalid or expired recovery code');
    }

    post.mockImplementation(async () => ({
      status: 400,
      data: { code: 'OTP_LOCKED', error: 'Internal detail' },
    }));
    const locked = await verifyRecoveryCode('ada@example.com', '123456', post);
    expect(locked.kind).toBe('error');
    if (locked.kind === 'error') expect(locked.message).toContain('Too many incorrect attempts');

    post.mockImplementation(async () => ({
      status: 429,
      data: { code: 'RATE_LIMITED', error: 'Internal detail' },
    }));
    const limited = await verifyRecoveryCode('ada@example.com', '123456', post);
    expect(limited.kind).toBe('error');
    if (limited.kind === 'error') expect(limited.message).toContain('Too many requests');
  });

  it('rejects a successful-looking response without a reset grant', async () => {
    post.mockImplementation(async () => ({
      status: 200,
      data: { verified: true },
    }));
    const result = await verifyRecoveryCode('ada@example.com', '123456', post);
    expect(result.kind).toBe('error');
  });
});

describe('password recovery reset', () => {
  it('exchanges the in-memory grant and new password', async () => {
    const result = await resetRecoveryPassword('grant-token', 'new-password', post);

    expect(result).toEqual({ kind: 'reset' });
    expect(post).toHaveBeenCalledWith({
      url: '/auth/recovery/reset',
      body: { resetToken: 'grant-token', newPassword: 'new-password' },
    });
  });

  it('rejects an empty grant or out-of-range password without calling the API', async () => {
    expect((await resetRecoveryPassword('  ', 'new-password', post)).kind).toBe('error');
    expect((await resetRecoveryPassword('grant-token', 'short', post)).kind).toBe('error');
    expect(
      (await resetRecoveryPassword('grant-token', 'x'.repeat(129), post)).kind,
    ).toBe('error');
    expect(post).not.toHaveBeenCalled();
  });

  it('maps expired grants and rate limits without leaking server details', async () => {
    post.mockImplementation(async () => ({
      status: 400,
      data: { code: 'RESET_GRANT_INVALID', error: 'internal grant detail' },
    }));
    const expired = await resetRecoveryPassword('grant-token', 'new-password', post);
    expect(expired.kind).toBe('error');
    if (expired.kind === 'error') {
      expect(expired.message).toContain('expired');
      expect(expired.message).not.toContain('internal grant detail');
    }

    post.mockImplementation(async () => ({
      status: 429,
      data: { code: 'RATE_LIMITED', error: 'internal rate detail' },
    }));
    const limited = await resetRecoveryPassword('grant-token', 'new-password', post);
    expect(limited.kind).toBe('error');
    if (limited.kind === 'error') expect(limited.message).toContain('Too many requests');
  });

  it('keeps network failures generic', async () => {
    post.mockImplementation(async () => {
      throw new Error('socket failure');
    });
    const result = await resetRecoveryPassword('grant-token', 'new-password', post);
    expect(result.kind).toBe('error');
    if (result.kind === 'error') expect(result.message).not.toContain('socket');
  });
});
