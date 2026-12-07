import { pgTable, uuid, text, timestamp, boolean, integer, date, numeric } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  phone: text("phone").unique(),
  phoneVerified: boolean("phone_verified").default(false).notNull(),
  name: text("name").notNull(),
  avatarUrl: text("avatar_url"),
  passwordHash: text("password_hash"),
  googleId: text("google_id").unique(),
  sessionVersion: integer("session_version").default(0).notNull(),
  timezone: text("timezone").default("UTC").notNull(),
  unitSystem: text("unit_system", { enum: ["metric", "imperial"] }).default("metric").notNull(),
  dateOfBirth: date("date_of_birth"),
  biologicalSex: text("biological_sex", { enum: ["male", "female"] }),
  heightCm: numeric("height_cm", { precision: 6, scale: 2 }),
  weightKg: numeric("weight_kg", { precision: 7, scale: 2 }),
  targetWeightKg: numeric("target_weight_kg", { precision: 7, scale: 2 }),
  injuries: text("injuries"),
  illnesses: text("illnesses"),
  physicalLimitations: text("physical_limitations"),
  additionalHealthInfo: text("additional_health_info"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
