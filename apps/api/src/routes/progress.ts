import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { requireAuth, type AuthEnv } from "../middleware/requireAuth";
import { errorResponse } from "../lib/errors";
import { invalidRequest } from "../lib/validation";
import { getWeeklyProgress } from "../services/progress";
import { weeklyProgressQuery } from "../validators/progress";

const progress = new Hono<AuthEnv>();

progress.use("*", requireAuth);

progress.get("/weekly", zValidator("query", weeklyProgressQuery, invalidRequest), async (c) => {
  const userId = c.get("userId") as string;
  try {
    const query = c.req.valid("query");
    const result = await getWeeklyProgress(userId, query.weekStart, query.timezone);
    return c.json(result);
  } catch (e) {
    return errorResponse(c, e);
  }
});

export { progress as progressRoutes };
