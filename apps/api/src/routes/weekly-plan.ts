import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { requireAuth, type AuthEnv } from "../middleware/requireAuth";
import { errorResponse } from "../lib/errors";
import { invalidRequest } from "../lib/validation";
import { getWeeklyPlan, saveWeeklyPlan } from "../services/weekly-plan";

const weeklyPlanRoutes = new Hono<AuthEnv>();

weeklyPlanRoutes.use("*", requireAuth);

const exerciseInput = z.object({
  exerciseName: z.string().trim().min(1).max(120),
  targetSets: z.number().int().min(1).max(100).nullable().optional(),
  targetReps: z.string().trim().max(40).nullable().optional(),
  targetWeightKg: z.number().min(0).nullable().optional(),
});

const dayInput = z.object({
  weekday: z.number().int().min(1).max(7),
  routine: z
    .object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(120),
      exercises: z.array(exerciseInput).min(1).max(50),
    })
    .nullable(),
});

const planInput = z.object({
  days: z.array(dayInput).length(7),
});

weeklyPlanRoutes.get(
  "/",
  zValidator("query", z.object({ timezone: z.string().min(1).optional() }), invalidRequest),
  async (c) => {
    const userId = c.get("userId") as string;
    try {
      const result = await getWeeklyPlan(userId, c.req.valid("query").timezone);
      return c.json(result);
    } catch (e) {
      return errorResponse(c, e);
    }
  },
);

weeklyPlanRoutes.put("/", zValidator("json", planInput, invalidRequest), async (c) => {
  const userId = c.get("userId") as string;
  try {
    await saveWeeklyPlan(userId, c.req.valid("json"));
    return c.json({ success: true });
  } catch (e) {
    return errorResponse(c, e);
  }
});

export { weeklyPlanRoutes };
