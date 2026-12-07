import { isoToDateOnly } from "@fitpal/shared";
import { users } from "@fitpal/database";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { ApiError } from "../lib/errors";
import { assertTimezone } from "../lib/timezone";
import type {
  profilePatchSchema,
  profilePreferencesPatchSchema,
} from "../validators/profile";
import type { z } from "zod";

type ProfilePatch = z.infer<typeof profilePatchSchema>;
type PreferencesPatch = z.infer<typeof profilePreferencesPatchSchema>;

function decimal(value: string | null): number | null {
  return value == null ? null : Number(value);
}

function serialize(user: typeof users.$inferSelect) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    emailVerified: user.emailVerified,
    phoneVerified: user.phoneVerified,
    googleLinked: user.googleId != null,
    dateOfBirth: user.dateOfBirth ? isoToDateOnly(user.dateOfBirth) : null,
    biologicalSex: user.biologicalSex,
    heightCm: decimal(user.heightCm),
    weightKg: decimal(user.weightKg),
    targetWeightKg: decimal(user.targetWeightKg),
    injuries: user.injuries,
    illnesses: user.illnesses,
    physicalLimitations: user.physicalLimitations,
    additionalHealthInfo: user.additionalHealthInfo,
    unitSystem: user.unitSystem,
    timezone: user.timezone,
    updatedAt: user.updatedAt.toISOString(),
  };
}

async function findUser(userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new ApiError("Profile not found", 404);
  return user;
}

export async function getProfile(userId: string) {
  return serialize(await findUser(userId));
}

export async function updateProfile(userId: string, input: ProfilePatch) {
  const values: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) values.name = input.name;
  if (input.dateOfBirth !== undefined) values.dateOfBirth = input.dateOfBirth;
  if (input.biologicalSex !== undefined) values.biologicalSex = input.biologicalSex;
  if (input.heightCm !== undefined) values.heightCm = input.heightCm == null ? null : String(input.heightCm);
  if (input.weightKg !== undefined) values.weightKg = input.weightKg == null ? null : String(input.weightKg);
  if (input.targetWeightKg !== undefined) {
    values.targetWeightKg = input.targetWeightKg == null ? null : String(input.targetWeightKg);
  }
  if (input.injuries !== undefined) values.injuries = input.injuries;
  if (input.illnesses !== undefined) values.illnesses = input.illnesses;
  if (input.physicalLimitations !== undefined) values.physicalLimitations = input.physicalLimitations;
  if (input.additionalHealthInfo !== undefined) values.additionalHealthInfo = input.additionalHealthInfo;

  const [updated] = await db.update(users).set(values).where(eq(users.id, userId)).returning();
  if (!updated) throw new ApiError("Profile not found", 404);
  return getProfile(userId);
}

export async function updatePreferences(userId: string, input: PreferencesPatch) {
  const values: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
  if (input.unitSystem !== undefined) values.unitSystem = input.unitSystem;
  if (input.timezone !== undefined) values.timezone = assertTimezone(input.timezone);

  const [updated] = await db.update(users).set(values).where(eq(users.id, userId)).returning();
  if (!updated) throw new ApiError("Profile not found", 404);
  return getProfile(userId);
}
