import { beforeEach, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { users } from "@fitpal/database";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;

async function reset() {
  await db.$client`TRUNCATE TABLE nutrition_targets, nutrition_preferences, users RESTART IDENTITY CASCADE`;
}

async function makeUser(
  tag: string,
  options: { timezone?: string; unitSystem?: "metric" | "imperial"; googleId?: string } = {},
) {
  const [user] = await db
    .insert(users)
    .values({
      email: `${tag}@profile.test`,
      name: tag,
      emailVerified: true,
      timezone: options.timezone ?? "UTC",
      unitSystem: options.unitSystem ?? "metric",
      googleId: options.googleId ?? null,
    })
    .returning();
  return user;
}

async function call(userId: string, path: string, init: { method?: string; body?: unknown } = {}) {
  const token = await createSession(userId);
  const response = await app.request(`/api/v1${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, body: await response.json() };
}

describeApi("profile API", () => {
  beforeEach(reset);

  it("requires authentication and rejects invalid changes", async () => {
    expect((await app.request("/api/v1/profile")).status).toBe(401);
    const user = await makeUser("validation");

    expect((await call(user.id, "/profile", { method: "PATCH", body: {} })).status).toBe(400);
    expect(
      (await call(user.id, "/profile", { method: "PATCH", body: { dateOfBirth: "31-02-2000" } })).status,
    ).toBe(400);
    expect((await call(user.id, "/profile", { method: "PATCH", body: { heightCm: 0 } })).status).toBe(400);
    expect(
      (await call(user.id, "/profile", { method: "PATCH", body: { biologicalSex: "other" } })).status,
    ).toBe(400);
    expect(
      (await call(user.id, "/profile/preferences", { method: "PATCH", body: { timezone: "Not/AZone" } })).status,
    ).toBe(400);
    expect(
      (await call(user.id, "/profile/preferences", { method: "PATCH", body: { unitSystem: "lb" } })).status,
    ).toBe(400);
  });

  it("returns real identity with honest empty fields and no sensitive columns", async () => {
    const user = await makeUser("identity", { googleId: "google-identity" });
    const response = await call(user.id, "/profile");
    expect(response.status).toBe(200);
    expect(response.body.profile).toEqual({
      id: user.id,
      name: "identity",
      email: "identity@profile.test",
      phone: null,
      avatarUrl: null,
      emailVerified: true,
      phoneVerified: false,
      googleLinked: true,
      dateOfBirth: null,
      biologicalSex: null,
      heightCm: null,
      weightKg: null,
      targetWeightKg: null,
      injuries: null,
      illnesses: null,
      physicalLimitations: null,
      additionalHealthInfo: null,
      unitSystem: "metric",
      timezone: "UTC",
      updatedAt: expect.any(String),
    });
    expect(JSON.stringify(response.body)).not.toContain("password_hash");
    expect(JSON.stringify(response.body)).not.toContain("google_id");
    expect(JSON.stringify(response.body)).not.toContain("session_version");
  });

  it("persists personal, body and health fields, and clears optional values", async () => {
    const user = await makeUser("body");
    const patch = {
      name: "Renamed Lifter",
      dateOfBirth: "14-06-1994",
      biologicalSex: "female",
      heightCm: 168.5,
      weightKg: 64.25,
      targetWeightKg: 60,
      injuries: "Left shoulder",
      illnesses: null,
      physicalLimitations: "No overhead pressing",
      additionalHealthInfo: "Prefers low-impact cardio",
    };

    const saved = await call(user.id, "/profile", { method: "PATCH", body: patch });
    expect(saved.status).toBe(200);
    expect(saved.body.profile).toMatchObject({
      name: "Renamed Lifter",
      dateOfBirth: "14-06-1994",
      biologicalSex: "female",
      heightCm: 168.5,
      weightKg: 64.25,
      targetWeightKg: 60,
      injuries: "Left shoulder",
      illnesses: null,
      physicalLimitations: "No overhead pressing",
      additionalHealthInfo: "Prefers low-impact cardio",
    });

    const revisited = await call(user.id, "/profile");
    expect(revisited.body.profile).toEqual(saved.body.profile);

    const cleared = await call(user.id, "/profile", {
      method: "PATCH",
      body: { injuries: null, targetWeightKg: null, dateOfBirth: null },
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.profile.injuries).toBeNull();
    expect(cleared.body.profile.targetWeightKg).toBeNull();
    expect(cleared.body.profile.dateOfBirth).toBeNull();
    expect(cleared.body.profile.heightCm).toBe(168.5);
  });

  it("updates units and timezone through the shared user preference contract", async () => {
    const user = await makeUser("prefs");
    const response = await call(user.id, "/profile/preferences", {
      method: "PATCH",
      body: { unitSystem: "imperial", timezone: "America/New_York" },
    });
    expect(response.status).toBe(200);
    expect(response.body.profile.unitSystem).toBe("imperial");
    expect(response.body.profile.timezone).toBe("America/New_York");

    const overview = await call(user.id, "/logbook/overview");
    expect(overview.body.weightUnit).toBe("lb");
    expect(overview.body.timezone).toBe("America/New_York");

    const unchangedName = await call(user.id, "/profile");
    expect(unchangedName.body.profile.name).toBe("prefs");
  });

  it("never leaks one user's profile to another", async () => {
    const first = await makeUser("first");
    const second = await makeUser("second");
    await call(first.id, "/profile", {
      method: "PATCH",
      body: { heightCm: 180, injuries: "Private note" },
    });

    const other = await call(second.id, "/profile");
    expect(other.body.profile.heightCm).toBeNull();
    expect(other.body.profile.injuries).toBeNull();
    expect(other.body.profile.id).toBe(second.id);
  });

  it("deletes only the authenticated account and revokes its session", async () => {
    const user = await makeUser("deleted");
    const other = await makeUser("retained");
    const token = await createSession(user.id);
    const response = await app.request("/api/v1/auth/account", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await db.select().from(users).where(eq(users.id, user.id))).toEqual([]);
    expect(await db.select().from(users).where(eq(users.id, other.id))).toHaveLength(1);
    expect((await call(other.id, "/profile")).body.profile.id).toBe(other.id);
  });

  it("reuses nutrition preferences for goal, diet and budget without losing values", async () => {
    const user = await makeUser("nutrition");
    const original = {
      budgetAmount: 120.5,
      budgetPeriod: "weekly",
      currencyCode: "usd",
      nutritionGoal: "cutting",
      dietaryPreferences: ["High protein", "No shellfish"],
    };

    const saved = await call(user.id, "/nutrition/preferences", { method: "PUT", body: original });
    expect(saved.status).toBe(200);
    expect(saved.body.preferences).toMatchObject({
      budgetAmount: "120.50",
      budgetPeriod: "weekly",
      currencyCode: "USD",
      nutritionGoal: "cutting",
      dietaryPreferences: ["High protein", "No shellfish"],
    });

    const changedPeriod = await call(user.id, "/nutrition/preferences", {
      method: "PUT",
      body: { ...original, budgetPeriod: "monthly" },
    });
    expect(changedPeriod.body.preferences.budgetPeriod).toBe("monthly");
    expect(changedPeriod.body.preferences.budgetAmount).toBe("120.50");

    expect(
      (await call(user.id, "/nutrition/preferences", {
        method: "PUT",
        body: { ...original, budgetAmount: -1 },
      })).status,
    ).toBe(400);
    expect(
      (await call(user.id, "/nutrition/preferences", {
        method: "PUT",
        body: { ...original, currencyCode: null },
      })).status,
    ).toBe(400);
  });
});
