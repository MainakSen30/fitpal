import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { requireAuth, type AuthEnv } from "../middleware/requireAuth";
import { errorResponse } from "../lib/errors";
import { invalidRequest } from "../lib/validation";
import {
  listCompletedWorkouts,
  getWorkoutDetail,
  getExercisePerformance,
  getPersonalRecords,
  getExerciseList,
  getLogbookOverview,
} from "../services/logbook";

const logbookRoutes = new Hono<AuthEnv>();

logbookRoutes.use("*", requireAuth);

const timezoneQuery = z.string().min(1).max(64).optional();
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().uuid().optional(),
  startDate: dateKey,
  endDate: dateKey,
  exerciseId: z.string().uuid().optional(),
  routineId: z.string().uuid().optional(),
  timezone: timezoneQuery,
});

logbookRoutes.get(
  "/workouts",
  zValidator("query", paginationQuery, invalidRequest),
  async (c) => {
    const userId = c.get("userId") as string;
    try {
      return c.json(await listCompletedWorkouts(userId, c.req.valid("query")));
    } catch (e) {
      return errorResponse(c, e);
    }
  },
);

logbookRoutes.get(
  "/workouts/:id",
  zValidator("param", z.object({ id: z.string().uuid() }), invalidRequest),
  zValidator("query", z.object({ timezone: timezoneQuery }), invalidRequest),
  async (c) => {
    const userId = c.get("userId") as string;
    try {
      return c.json(
        await getWorkoutDetail(userId, c.req.param("id"), c.req.valid("query").timezone),
      );
    } catch (e) {
      return errorResponse(c, e);
    }
  },
);

logbookRoutes.get(
  "/overview",
  zValidator("query", z.object({ timezone: timezoneQuery }), invalidRequest),
  async (c) => {
    const userId = c.get("userId") as string;
    try {
      return c.json(await getLogbookOverview(userId, c.req.valid("query").timezone));
    } catch (e) {
      return errorResponse(c, e);
    }
  },
);

logbookRoutes.get(
  "/exercises",
  zValidator("query", z.object({ timezone: timezoneQuery }), invalidRequest),
  async (c) => {
    const userId = c.get("userId") as string;
    try {
      return c.json(await getExerciseList(userId, c.req.valid("query").timezone));
    } catch (e) {
      return errorResponse(c, e);
    }
  },
);

const exercisePerformanceQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  timezone: timezoneQuery,
});

logbookRoutes.get(
  "/exercises/:exerciseId/performance",
  zValidator("param", z.object({ exerciseId: z.string().uuid() }), invalidRequest),
  zValidator("query", exercisePerformanceQuery, invalidRequest),
  async (c) => {
    const userId = c.get("userId") as string;
    try {
      const query = c.req.valid("query");
      return c.json(
        await getExercisePerformance(
          userId,
          c.req.param("exerciseId"),
          query.limit,
          query.timezone,
        ),
      );
    } catch (e) {
      return errorResponse(c, e);
    }
  },
);

logbookRoutes.get(
  "/personal-records",
  zValidator("query", z.object({ timezone: timezoneQuery }), invalidRequest),
  async (c) => {
    const userId = c.get("userId") as string;
    try {
      return c.json(await getPersonalRecords(userId, c.req.valid("query").timezone));
    } catch (e) {
      return errorResponse(c, e);
    }
  },
);

export { logbookRoutes };
