import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { requireAuth, type AuthEnv } from "../middleware/requireAuth";
import { errorResponse } from "../lib/errors";
import { invalidRequest } from "../lib/validation";
import { getProfile, updatePreferences, updateProfile } from "../services/profile";
import {
  profilePatchSchema,
  profilePreferencesPatchSchema,
} from "../validators/profile";

const profile = new Hono<AuthEnv>();

profile.use("*", requireAuth);

profile.get("/", async (c) => {
  try {
    return c.json({ profile: await getProfile(c.get("userId")) });
  } catch (error) {
    return errorResponse(c, error);
  }
});

profile.patch("/", zValidator("json", profilePatchSchema, invalidRequest), async (c) => {
  try {
    return c.json({ profile: await updateProfile(c.get("userId"), c.req.valid("json")) });
  } catch (error) {
    return errorResponse(c, error);
  }
});

profile.patch("/preferences", zValidator("json", profilePreferencesPatchSchema, invalidRequest), async (c) => {
  try {
    return c.json({ profile: await updatePreferences(c.get("userId"), c.req.valid("json")) });
  } catch (error) {
    return errorResponse(c, error);
  }
});

export { profile as profileRoutes };
