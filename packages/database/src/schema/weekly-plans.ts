import { pgTable, uuid, smallint, timestamp, uniqueIndex, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import { routines } from "./routines";

export const weeklyPlans = pgTable(
  "weekly_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
);

export const weeklyPlanDays = pgTable(
  "weekly_plan_days",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    planId: uuid("plan_id").notNull().references(() => weeklyPlans.id, { onDelete: "cascade" }),
    // ISO weekday: Monday=1 ... Sunday=7.
    weekday: smallint("weekday").notNull(),
    // NULL means rest day. A routine is the workout day's single source of exercise data.
    // Deleting a routine turns its day into a rest day instead of blocking the delete.
    routineId: uuid("routine_id").references(() => routines.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    planWeekdayUnique: uniqueIndex("weekly_plan_days_plan_weekday_unique").on(table.planId, table.weekday),
    planRoutineUnique: uniqueIndex("weekly_plan_days_plan_routine_unique").on(table.planId, table.routineId),
    planIdx: index("idx_weekly_plan_days_plan_id").on(table.planId),
    routineIdx: index("idx_weekly_plan_days_routine_id").on(table.routineId),
    weekdayCheck: check("chk_weekly_plan_days_weekday", sql`${table.weekday} BETWEEN 1 AND 7`),
  }),
);

export type WeeklyPlan = typeof weeklyPlans.$inferSelect;
export type NewWeeklyPlan = typeof weeklyPlans.$inferInsert;
export type WeeklyPlanDay = typeof weeklyPlanDays.$inferSelect;
export type NewWeeklyPlanDay = typeof weeklyPlanDays.$inferInsert;
