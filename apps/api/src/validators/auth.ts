import { z } from "zod";
import { phoneNumberSchema } from "../lib/phone";

export const MAX_IDENTIFIER = 320;
export const MAX_PASSWORD = 128;
export const MAX_TOKEN = 256;

/**
 * Normal (email/password) registration identity: phone is mandatory and
 * normalized to E.164. Routes adopt this in the registration phase; Google
 * accounts keep phone nullable.
 */
export const normalRegistrationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(MAX_IDENTIFIER),
  phone: phoneNumberSchema(),
  password: z.string().min(8).max(MAX_PASSWORD),
});

/** Normal registration plus the contact the user wants to verify first. */
export const signupRegistrationSchema = normalRegistrationSchema.extend({
  verificationChannel: z.enum(["email", "sms"]),
});

const oneIdentifier = (value: { identifier?: string; email?: string }) =>
  Boolean(value.identifier) !== Boolean(value.email);

/** `email` is the legacy shape; `identifier` accepts email or E.164 phone. */
export const passwordLoginSchema = z.object({
  identifier: z.string().trim().min(1).max(MAX_IDENTIFIER).optional(),
  email: z.string().trim().email().max(MAX_IDENTIFIER).optional(),
  password: z.string().min(1).max(MAX_PASSWORD),
}).refine(oneIdentifier, { message: "Provide identifier or email" });

const otpIdentifierFields = {
  identifier: z.string().trim().min(1).max(MAX_IDENTIFIER).optional(),
  email: z.string().trim().email().max(MAX_IDENTIFIER).optional(),
  purpose: z.enum(["email_verification", "login"]).optional(),
};

/** Legacy `purpose` is a mode selector; channel and engine purpose are server-derived. */
export const otpSendSchema = z.object(otpIdentifierFields)
  .refine(oneIdentifier, { message: "Provide identifier or email" })
  .refine((value) => value.purpose !== "email_verification" || Boolean(value.email), {
    message: "email_verification requires email",
  });

export const otpVerifySchema = z.object({
  ...otpIdentifierFields,
  code: z.string().length(6),
})
  .refine(oneIdentifier, { message: "Provide identifier or email" })
  .refine((value) => value.purpose !== "email_verification" || Boolean(value.email), {
    message: "email_verification requires email",
  });

/** Recovery never accepts a destination email, channel, purpose or session. */
export const recoverySendSchema = z.object({
  identifier: z.string().trim().min(1).max(MAX_IDENTIFIER),
});

export const recoveryVerifySchema = z.object({
  identifier: z.string().trim().min(1).max(MAX_IDENTIFIER),
  otp: z.string().regex(/^\d{6}$/),
});

export const recoveryResetSchema = z.object({
  resetToken: z.string().trim().min(1).max(MAX_TOKEN),
  newPassword: z.string().min(8).max(MAX_PASSWORD),
});
