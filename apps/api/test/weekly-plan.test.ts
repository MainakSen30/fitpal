import { beforeEach, describe, expect, it } from "bun:test";
import { routines, routineExercises, users, weeklyPlanDays, weeklyPlans } from "@fitpal/database";
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";
import { isoWeekday, saveWeeklyPlan } from "../src/services/weekly-plan";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;

type Client = Pick<typeof db, "select" | "insert" | "update" | "delete">;

type ExerciseInput = {
  exerciseName: string;
  targetSets?: number;
  targetReps?: string;
  targetWeightKg?: number;
};

type DayRoutine = { id?: string; name: string; exercises: ExerciseInput[] };

function planBody(days: Partial<Record<number, DayRoutine | null>>) {
  return {
    days: Array.from({ length: 7 }, (_, index) => ({
      weekday: index + 1,
      routine: days[index + 1] ?? null,
    })),
  };
}

async function reset() {
  await db.$client`TRUNCATE TABLE
    weekly_plan_days, weekly_plans,
    workout_sets, workout_exercises, workouts,
    routine_exercises, routines, exercises, users RESTART IDENTITY CASCADE`;
}

async function makeUser(tag: string) {
  const [user] = await db
    .insert(users)
    .values({ email: `${tag}@weekly-plan.test`, name: tag, emailVerified: true })
    .returning();
  return user;
}

async function callAs(userId: string, path: string, init: { method?: string; body?: unknown } = {}) {
  const token = await createSession(userId);
  return app.request(`/api/v1${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

async function savePlan(userId: string, body: unknown) {
  return callAs(userId, "/weekly-plan", { method: "PUT", body });
}

async function getPlan(userId: string, timezone = "UTC") {
  const response = await callAs(userId, `/weekly-plan?timezone=${encodeURIComponent(timezone)}`);
  expect(response.status).toBe(200);
  return response.json();
}

async function createRoutine(userId: string, name: string) {
  const response = await callAs(userId, "/routines", { method: "POST", body: { name } });
  expect(response.status).toBe(201);
  return (await response.json()).routine as { id: string; name: string };
}

function failOnInsert<T extends Pick<Client, "insert">>(client: T, table: unknown, message = "injected failure"): T {
  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "insert") {
        return (...args: Parameters<typeof target.insert>) => {
          if (args[0] === table) throw new Error(message);
          return target.insert(...args);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

async function withFailingInsert<T>(table: unknown, operation: () => Promise<T>): Promise<T> {
  const original = db.transaction;
  Object.defineProperty(db, "transaction", {
    configurable: true,
    value: (callback: Parameters<typeof original>[0], config: Parameters<typeof original>[1]) =>
      original.call(db, (tx) => callback(failOnInsert(tx, table)), config),
  });
  try {
    return await operation();
  } finally {
    Object.defineProperty(db, "transaction", { configurable: true, value: original });
  }
}

describe("weekly plan weekday mapping", () => {
  it("uses ISO weekdays with Monday as 1 and Sunday as 7", () => {
    expect(isoWeekday("2026-11-30")).toBe(1);
    expect(isoWeekday("2026-12-02")).toBe(3);
    expect(isoWeekday("2026-12-06")).toBe(7);
  });
});

describeApi("weekly plan API", () => {
  beforeEach(reset);

  it("returns no plan and a timezone-derived today before one is created", async () => {
    const user = await makeUser("empty");
    const body = await getPlan(user.id, "Asia/Tokyo");

    expect(body.timezone).toBe("Asia/Tokyo");
    expect(body.plan).toBeNull();
    expect(body.todayWeekday).toBe(isoWeekday(body.todayDate));
  });

  it("persists seven weekday assignments and ordered exercise targets", async () => {
    const user = await makeUser("save");
    const response = await savePlan(
      user.id,
      planBody({
        1: {
          name: "Lower",
          exercises: [
            { exerciseName: "Squat", targetSets: 3, targetReps: "5", targetWeightKg: 100 },
            { exerciseName: "Leg Curl", targetSets: 2, targetReps: "10-12" },
          ],
        },
        3: { name: "Upper", exercises: [{ exerciseName: "Bench", targetSets: 3, targetReps: "8" }] },
        5: { name: "Full body", exercises: [{ exerciseName: "Row", targetSets: 4, targetReps: "6-8", targetWeightKg: 70.5 }] },
      }),
    );
    expect(response.status).toBe(200);

    const body = await getPlan(user.id);
    expect(body.plan.trainingDays).toBe(3);
    expect(body.plan.days).toHaveLength(7);
    expect(body.plan.days.map((day: { weekday: number }) => day.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(body.plan.days[1]).toEqual({ weekday: 2, routine: null });

    const monday = body.plan.days[0].routine;
    expect(monday.name).toBe("Lower");
    expect(monday.exercises.map((exercise: { name: string }) => exercise.name)).toEqual(["Squat", "Leg Curl"]);
    expect(monday.exercises[0]).toMatchObject({
      name: "Squat",
      position: 0,
      targetSets: 3,
      targetReps: "5",
      targetWeightKg: "100.000",
    });
    expect(monday.exercises[1]).toMatchObject({ name: "Leg Curl", position: 1, targetSets: 2, targetReps: "10-12", targetWeightKg: null });
    expect(body.plan.days[4].routine.exercises[0]).toMatchObject({
      name: "Row",
      targetSets: 4,
      targetReps: "6-8",
      targetWeightKg: "70.500",
    });
  });

  it("rejects incomplete, duplicated, or empty weekday documents", async () => {
    const user = await makeUser("validation");
    const valid = planBody({
      1: { name: "Lower", exercises: [{ exerciseName: "Squat", targetSets: 3 }] },
      3: { name: "Upper", exercises: [{ exerciseName: "Bench", targetSets: 3 }] },
    });

    const cases = [
      { body: { days: valid.days.slice(0, 6) }, message: "Invalid request" },
      { body: planBody({}), message: "Choose at least one workout day" },
      {
        body: { days: valid.days.map((day, index) => ({ ...day, weekday: index === 1 ? 1 : day.weekday })) },
        message: "Weekdays must be exactly 1 to 7",
      },
      {
        body: planBody({
          1: { name: "Lower", exercises: [] },
          3: { name: "Upper", exercises: [{ exerciseName: "Bench" }] },
        }),
        message: "Invalid request",
      },
      {
        body: planBody({
          1: { id: "00000000-0000-4000-8000-000000000001", name: "Lower", exercises: [{ exerciseName: "Squat" }] },
          3: { id: "00000000-0000-4000-8000-000000000001", name: "Upper", exercises: [{ exerciseName: "Bench" }] },
        }),
        message: "A routine can only be assigned to one day",
      },
      {
        body: planBody({
          1: { name: "Lower", exercises: [{ exerciseName: "Squat" }, { exerciseName: "  squat  " }] },
          3: { name: "Upper", exercises: [{ exerciseName: "Bench" }] },
        }),
        message: "An exercise can only appear once per day",
      },
    ];

    for (const testCase of cases) {
      const response = await savePlan(user.id, testCase.body);
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe(testCase.message);
    }

    expect(await getPlan(user.id)).toMatchObject({ plan: null });
  });

  it("rejects a routine owned by another user without writing a plan", async () => {
    const owner = await makeUser("owner");
    const intruder = await makeUser("intruder");
    const routine = await createRoutine(owner.id, "Owner routine");

    const response = await savePlan(
      intruder.id,
      planBody({
        1: { id: routine.id, name: "Stolen", exercises: [{ exerciseName: "Squat" }] },
        3: { name: "Upper", exercises: [{ exerciseName: "Bench" }] },
      }),
    );
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("Routine not found");
    expect(await getPlan(intruder.id)).toMatchObject({ plan: null });

    const [unchanged] = await db.select().from(routines).where(eq(routines.id, routine.id));
    expect(unchanged.name).toBe("Owner routine");
    expect(unchanged.userId).toBe(owner.id);
  });

  it("keeps the routine when a workout day becomes a rest day", async () => {
    const user = await makeUser("rest-conversion");
    await savePlan(
      user.id,
      planBody({
        1: { name: "Lower", exercises: [{ exerciseName: "Squat", targetSets: 3, targetReps: "5" }] },
        3: { name: "Upper", exercises: [{ exerciseName: "Bench", targetSets: 3, targetReps: "8" }] },
      }),
    );

    const before = await getPlan(user.id);
    const lower = before.plan.days[0].routine;
    expect(lower.name).toBe("Lower");

    const response = await savePlan(
      user.id,
      planBody({
        3: { name: "Upper", exercises: [{ exerciseName: "Bench", targetSets: 3, targetReps: "8" }] },
      }),
    );
    expect(response.status).toBe(200);

    const after = await getPlan(user.id);
    expect(after.plan.trainingDays).toBe(1);
    expect(after.plan.days[0]).toEqual({ weekday: 1, routine: null });

    const [preserved] = await db.select().from(routines).where(eq(routines.id, lower.id));
    expect(preserved.name).toBe("Lower");
    const preservedExercises = await db
      .select()
      .from(routineExercises)
      .where(eq(routineExercises.routineId, lower.id));
    expect(preservedExercises).toHaveLength(1);
  });

  it("replaces targets and order for an existing routine in place", async () => {
    const user = await makeUser("targets");
    await savePlan(
      user.id,
      planBody({
        1: {
          name: "Lower",
          exercises: [
            { exerciseName: "Squat", targetSets: 3, targetReps: "5", targetWeightKg: 100 },
            { exerciseName: "Leg Curl", targetSets: 2, targetReps: "10" },
          ],
        },
        3: { name: "Upper", exercises: [{ exerciseName: "Bench", targetSets: 3, targetReps: "8" }] },
      }),
    );

    const before = await getPlan(user.id);
    const routineId = before.plan.days[0].routine.id;
    const upperId = before.plan.days[2].routine.id;

    const response = await savePlan(
      user.id,
      planBody({
        1: {
          id: routineId,
          name: "Lower strength",
          exercises: [
            { exerciseName: "Leg Curl", targetSets: 4, targetReps: "6-8" },
            { exerciseName: "Squat", targetSets: 5, targetReps: "3", targetWeightKg: 110 },
          ],
        },
        3: {
          id: upperId,
          name: "Upper",
          exercises: [{ exerciseName: "Bench", targetSets: 3, targetReps: "8" }],
        },
      }),
    );
    expect(response.status).toBe(200);

    const after = await getPlan(user.id);
    const day = after.plan.days[0].routine;
    expect(day.id).toBe(routineId);
    expect(day.name).toBe("Lower strength");
    expect(day.exercises.map((exercise: { name: string }) => exercise.name)).toEqual(["Leg Curl", "Squat"]);
    expect(day.exercises.map((exercise: { position: number }) => exercise.position)).toEqual([0, 1]);
    expect(day.exercises[1]).toMatchObject({ targetSets: 5, targetReps: "3", targetWeightKg: "110.000" });

    const routineRows = await db.select().from(routines).where(eq(routines.userId, user.id));
    expect(routineRows).toHaveLength(2);
  });

  it("turns the day into rest when its routine is deleted", async () => {
    const user = await makeUser("routine-delete");
    await savePlan(
      user.id,
      planBody({
        1: { name: "Lower", exercises: [{ exerciseName: "Squat" }] },
        3: { name: "Upper", exercises: [{ exerciseName: "Bench" }] },
      }),
    );

    const before = await getPlan(user.id);
    const routineId = before.plan.days[0].routine.id;

    const response = await callAs(user.id, `/routines/${routineId}`, { method: "DELETE" });
    expect(response.status).toBe(200);

    const after = await getPlan(user.id);
    expect(after.plan).not.toBeNull();
    expect(after.plan.days[0]).toEqual({ weekday: 1, routine: null });
    expect(after.plan.trainingDays).toBe(1);
  });

  it("rolls back every routine write when the plan assignment fails", async () => {
    const user = await makeUser("rollback");
    await savePlan(
      user.id,
      planBody({
        1: { name: "Original", exercises: [{ exerciseName: "Squat", targetSets: 3, targetReps: "5" }] },
        3: { name: "Upper", exercises: [{ exerciseName: "Bench" }] },
      }),
    );
    const before = await getPlan(user.id);

    await expect(
      withFailingInsert(weeklyPlanDays, () =>
        saveWeeklyPlan(user.id, {
          days: planBody({
            1: {
              id: before.plan.days[0].routine.id,
              name: "Changed",
              exercises: [{ exerciseName: "Squat", targetSets: 5, targetReps: "3" }],
            },
            3: { name: "Upper", exercises: [{ exerciseName: "Bench" }] },
          }).days,
        }),
      ),
    ).rejects.toThrow("injected failure");

    const after = await getPlan(user.id);
    expect(after.plan.days[0].routine.name).toBe("Original");
    expect(after.plan.days[0].routine.exercises[0]).toMatchObject({ targetSets: 3, targetReps: "5" });
    const [planRow] = await db.select().from(weeklyPlans).where(eq(weeklyPlans.userId, user.id));
    expect(planRow.id).toBe(before.plan.id);
    expect(await db.select().from(weeklyPlanDays).where(eq(weeklyPlanDays.planId, planRow.id))).toHaveLength(7);
  });

  it("rejects an invalid timezone without leaking runtime details", async () => {
    const user = await makeUser("timezone");
    const response = await callAs(user.id, "/weekly-plan?timezone=Not%2FAZone");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid timezone" });
  });

  it("does not expose another user's plan", async () => {
    const owner = await makeUser("plan-owner");
    const other = await makeUser("plan-other");
    await savePlan(
      owner.id,
      planBody({ 1: { name: "Owner day", exercises: [{ exerciseName: "Squat" }] } }),
    );

    expect(await getPlan(other.id)).toMatchObject({ plan: null });
    expect((await db.select().from(weeklyPlans).where(eq(weeklyPlans.userId, owner.id)))).toHaveLength(1);
  });
});
