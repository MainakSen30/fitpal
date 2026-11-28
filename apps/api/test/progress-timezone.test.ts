import { beforeEach, describe, expect, it } from "bun:test";
import { workouts, workoutExercises, workoutSets, users } from "@fitpal/database";
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";
import { addDays, localDateKey, weekStart, zonedDayStart } from "../src/lib/timezone";
import { getWeekBounds } from "../src/services/progress";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;
const HOUR = 60 * 60 * 1000;

describe("timezone-aware progress helpers", () => {
  it("converts local midnight for a fixed-offset timezone", () => {
    expect(zonedDayStart("2026-11-16", "Asia/Kolkata").toISOString()).toBe("2026-11-15T18:30:00.000Z");
  });

  it("derives week bounds from the requested timezone, not the host", () => {
    const { start, end } = getWeekBounds(new Date("2026-11-08T18:30:00Z"), "Asia/Kolkata");
    expect(start.toISOString()).toBe("2026-11-08T18:30:00.000Z");
    expect(end.toISOString()).toBe("2026-11-15T18:30:00.000Z");
  });

  it("uses 25 hours for a fall-back local day", () => {
    const start = zonedDayStart("2026-11-01", "America/New_York");
    const end = zonedDayStart("2026-11-02", "America/New_York");
    expect(end.getTime() - start.getTime()).toBe(25 * HOUR);
    expect(localDateKey(start, "America/New_York")).toBe("2026-11-01");
  });

  it("uses 23 hours for a spring-forward local day", () => {
    const start = zonedDayStart("2026-03-08", "America/New_York");
    const end = zonedDayStart("2026-03-09", "America/New_York");
    expect(end.getTime() - start.getTime()).toBe(23 * HOUR);
    expect(localDateKey(start, "America/New_York")).toBe("2026-03-08");
  });

  it("iterates calendar days through DST without duplicates or gaps", () => {
    const start = weekStart("2026-11-01");
    const keys = Array.from({ length: 8 }, (_, index) => addDays(start, index));
    expect(new Set(keys).size).toBe(8);
    for (const key of keys) {
      expect(localDateKey(zonedDayStart(key, "America/New_York"), "America/New_York")).toBe(key);
    }
  });
});

async function reset() {
  await db.$client`TRUNCATE TABLE workout_sets, workout_exercises, workouts, users RESTART IDENTITY CASCADE`;
}

async function makeUser(tag: string, timezone = "UTC") {
  const [user] = await db
    .insert(users)
    .values({ email: `${tag}@progress-tz.test`, name: tag, timezone, emailVerified: true })
    .returning();
  return user;
}

async function callAs(userId: string, query = "") {
  const token = await createSession(userId);
  const response = await app.request(`/api/v1/progress/weekly${query ? `?${query}` : ""}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return { status: response.status, body: await response.clone().json() };
}

async function addCompletedWorkout(
  userId: string,
  completedAt: string,
  options: { withSet?: boolean; unitName?: string } = {},
) {
  const [workout] = await db
    .insert(workouts)
    .values({ userId, name: options.unitName ?? "Workout", status: "completed", completedAt: new Date(completedAt) })
    .returning();
  if (options.withSet) {
    const [exercise] = await db
      .insert(workoutExercises)
      .values({ workoutId: workout.id, exerciseNameSnapshot: "Squat", position: 0 })
      .returning();
    await db.insert(workoutSets).values({
      workoutExerciseId: exercise.id,
      setNumber: 1,
      reps: 10,
      weightKg: "50.000",
      completed: true,
    });
  }
  return workout;
}

describeApi("progress timezone API", () => {
  beforeEach(reset);

  it("accepts a valid IANA timezone and echoes it", async () => {
    const user = await makeUser("valid-zone");
    const { status, body } = await callAs(user.id, "timezone=Asia%2FTokyo");
    expect(status).toBe(200);
    expect(body.timezone).toBe("Asia/Tokyo");
  });

  it("accepts UTC", async () => {
    const user = await makeUser("utc-zone", "Asia/Kolkata");
    const { status, body } = await callAs(user.id, "timezone=UTC");
    expect(status).toBe(200);
    expect(body.timezone).toBe("UTC");
  });

  it("rejects an invalid timezone without leaking runtime details", async () => {
    const user = await makeUser("invalid-zone");
    const { status, body } = await callAs(user.id, "timezone=Not%2FAZone");
    expect(status).toBe(400);
    expect(body).toEqual({ error: "Invalid timezone" });
  });

  it("rejects an empty timezone through the validation contract", async () => {
    const user = await makeUser("empty-zone");
    const { status, body } = await callAs(user.id, "timezone=");
    expect(status).toBe(400);
    expect(body).toEqual({ error: "Invalid request" });
  });

  it("uses the user timezone when the parameter is omitted", async () => {
    const user = await makeUser("default-zone", "Asia/Kolkata");
    const { status, body } = await callAs(user.id);
    expect(status).toBe(200);
    expect(body.timezone).toBe("Asia/Kolkata");
  });

  it("maps a workout just before UTC midnight to the next local day east of UTC", async () => {
    const user = await makeUser("east-start", "Asia/Kolkata");
    await addCompletedWorkout(user.id, "2026-11-15T18:30:00Z");

    const current = await callAs(user.id, "weekStart=16-11-2026");
    expect(current.body.current).toMatchObject({ completedWorkouts: 1, activeDays: 1 });
    const previous = await callAs(user.id, "weekStart=09-11-2026");
    expect(previous.body.current.completedWorkouts).toBe(0);
  });

  it("excludes the neighboring local day at the inclusive end boundary", async () => {
    const user = await makeUser("east-end", "Asia/Kolkata");
    await addCompletedWorkout(user.id, "2026-11-22T18:29:59Z");
    await addCompletedWorkout(user.id, "2026-11-22T18:30:00Z");

    const current = await callAs(user.id, "weekStart=16-11-2026");
    expect(current.body.current).toMatchObject({ completedWorkouts: 1, activeDays: 1 });
    const next = await callAs(user.id, "weekStart=23-11-2026");
    expect(next.body.current).toMatchObject({ completedWorkouts: 1, activeDays: 1 });
    expect(current.body.weekEnd).toBe("22-11-2026");
  });

  it("maps workouts just after UTC midnight to the previous local day west of UTC", async () => {
    const user = await makeUser("west-start", "America/New_York");
    await addCompletedWorkout(user.id, "2026-11-02T04:00:00Z");

    const current = await callAs(user.id, "weekStart=26-10-2026");
    expect(current.body.current).toMatchObject({ completedWorkouts: 1, activeDays: 1 });
    const next = await callAs(user.id, "weekStart=02-11-2026");
    expect(next.body.current.completedWorkouts).toBe(0);
  });

  it("assigns a local midnight boundary to the new local day", async () => {
    const user = await makeUser("west-boundary", "America/New_York");
    await addCompletedWorkout(user.id, "2026-11-02T04:00:00Z");
    await addCompletedWorkout(user.id, "2026-11-02T05:00:00Z");

    const previous = await callAs(user.id, "weekStart=26-10-2026");
    const next = await callAs(user.id, "weekStart=02-11-2026");
    expect(previous.body.current).toMatchObject({ completedWorkouts: 1, activeDays: 1 });
    expect(next.body.current).toMatchObject({ completedWorkouts: 1, activeDays: 1 });
  });

  it("counts multiple workouts on one local date as a single active day", async () => {
    const user = await makeUser("same-day", "Asia/Kolkata");
    await addCompletedWorkout(user.id, "2026-11-16T12:00:00Z");
    await addCompletedWorkout(user.id, "2026-11-16T18:00:00Z");

    const { body } = await callAs(user.id, "weekStart=16-11-2026");
    expect(body.current).toMatchObject({ completedWorkouts: 2, activeDays: 1 });
  });

  it("counts distinct local dates separately", async () => {
    const user = await makeUser("different-days", "Asia/Kolkata");
    await addCompletedWorkout(user.id, "2026-11-16T12:00:00Z");
    await addCompletedWorkout(user.id, "2026-11-17T12:00:00Z");

    const { body } = await callAs(user.id, "weekStart=16-11-2026");
    expect(body.current).toMatchObject({ completedWorkouts: 2, activeDays: 2 });
  });

  it("groups workouts correctly across a spring-forward transition", async () => {
    const user = await makeUser("spring", "America/New_York");
    await addCompletedWorkout(user.id, "2026-03-08T04:59:59Z");
    await addCompletedWorkout(user.id, "2026-03-08T05:00:00Z");

    const { body } = await callAs(user.id, "weekStart=02-03-2026");
    expect(body.weekEnd).toBe("08-03-2026");
    expect(body.current).toMatchObject({ completedWorkouts: 2, activeDays: 2 });
  });

  it("groups workouts correctly across a fall-back transition", async () => {
    const user = await makeUser("fall", "America/New_York");
    await addCompletedWorkout(user.id, "2026-11-01T03:59:59Z");
    await addCompletedWorkout(user.id, "2026-11-01T04:00:00Z");

    const { body } = await callAs(user.id, "weekStart=26-10-2026");
    expect(body.current).toMatchObject({ completedWorkouts: 2, activeDays: 2 });
  });

  it("preserves response fields and non-timezone aggregation behavior", async () => {
    const user = await makeUser("shape");
    await db.update(users).set({ unitSystem: "imperial" }).where(eq(users.id, user.id));
    await addCompletedWorkout(user.id, "2026-11-16T12:00:00Z", { withSet: true });

    const { status, body } = await callAs(user.id, "weekStart=16-11-2026");
    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual([
      "comparison",
      "current",
      "exercises",
      "previous",
      "timezone",
      "weekEnd",
      "weekStart",
      "weightUnit",
    ]);
    expect(Object.keys(body.current).sort()).toEqual(["activeDays", "completedWorkouts", "totalSets", "totalVolume"]);
    expect(body.weightUnit).toBe("lb");
    expect(body.current.totalSets).toBe(1);
    expect(body.current.totalVolume).toBe(1102.31);
    expect(body.exercises).toEqual([{ name: "Squat", sets: 1, volume: 1102.31 }]);
  });
});
