import { z } from "zod";
import { dbDateOnlySchema } from "@fitpal/shared";

const nullableText = z.string().trim().max(1000).nullable();

export const profilePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    dateOfBirth: dbDateOnlySchema.nullable().optional(),
    biologicalSex: z.enum(["male", "female"]).nullable().optional(),
    heightCm: z.number().finite().min(50).max(250).nullable().optional(),
    weightKg: z.number().finite().min(20).max(400).nullable().optional(),
    targetWeightKg: z.number().finite().min(20).max(400).nullable().optional(),
    injuries: nullableText.optional(),
    illnesses: nullableText.optional(),
    physicalLimitations: nullableText.optional(),
    additionalHealthInfo: nullableText.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "No profile changes supplied" })
  .refine(
    (body) => {
      if (body.dateOfBirth == null) return true;
      const earliest = new Date();
      earliest.setUTCFullYear(earliest.getUTCFullYear() - 120);
      return body.dateOfBirth >= earliest.toISOString().slice(0, 10) && body.dateOfBirth <= new Date().toISOString().slice(0, 10);
    },
    { message: "Date of birth must be within the last 120 years" },
  );

export const profilePreferencesPatchSchema = z
  .object({
    unitSystem: z.enum(["metric", "imperial"]).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: "No preference changes supplied" });
