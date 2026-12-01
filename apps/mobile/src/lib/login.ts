import { z } from "zod";

/** The server accepts either an email or an E.164 phone in `identifier`. */
export const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Enter your email or phone number")
    .refine(
      (value) =>
        z.string().email().safeParse(value).success || E164_PATTERN.test(value),
      "Enter a valid email or phone number with country code",
    ),
  password: z.string().min(1, "Password is required"),
});

export type LoginForm = z.infer<typeof loginSchema>;

export function toLoginRequest(values: LoginForm): {
  identifier: string;
  password: string;
} {
  return { identifier: values.identifier, password: values.password };
}
