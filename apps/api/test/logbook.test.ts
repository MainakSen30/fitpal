import { beforeEach, describe, expect, it } from "bun:test";
import {
  exercises,
  routines,
  users,
  workoutExercises,
  workoutSets,
  workouts,
} from "@fitpal/database";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";
import { addDays, localDateKey, weekStart, zonedDayStart } from "../src/lib/timezone";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;

async function reset() {
  await db.$client`TRUNCATE TABLE
    workout_sets, workout_exercises, workouts,
    routine_exercises, routines, exercises, users RESTART IDENTITY CASCADE`;
}

async function makeUser(
  tag: string,
  options: { timezone?: string; unitSystem?: "metric" | "imperial" } = {},
) {
  const [user] = await db
    .insert(users)
    .values({
      email: `${tag}@logbook.test`,
      name: tag,
      emailVerified: true,
      timezone: options.timezone ?? "UTC",
      unitSystem: options.unitSystem ?? "metric",
    })
    .returning();
  return user;
}

async function makeExercise(userId: string | null, name: string) {
  const [exercise] = await db
    .insert(exercises)
    .values({ userId, name, normalizedName: name.toLowerCase() })
    .returning();
  return exercise;
}

type SetInput = {
  reps: number | null;
  weightKg: number | null;
  completed: boolean;
  setNumber?: number;
};

type ExerciseInput = {
  exerciseId: string | null;
  name: string;
  sets: SetInput[];
};

async function addWorkout(
  userId: string,
  options: {
    completedAt: string;
    name?: string;
    status?: "in_progress" | "completed";
    routineId?: string | null;
    startedAt?: string;
    exercises?: ExerciseInput[];
  },
) {
  const completed = options.status !== "in_progress";
  const [workout] = await db
    .insert(workouts)
    .values({
      userId,
      name: options.name ?? "Workout",
      status: completed ? "completed" : "in_progress",
      completedAt: completed ? new Date(options.completedAt) : null,
      startedAt: new Date(
        options.startedAt ??
          (completed
            ? new Date(new Date(options.completedAt).getTime() - 45 * 60_000).toISOString()
            : options.completedAt),
      ),
      routineId: options.routineId ?? null,
    })
    .returning();

  for (const [position, exercise] of (options.exercises ?? []).entries()) {
    const [workoutExercise] = await db
      .insert(workoutExercises)
      .values({
        workoutId: workout.id,
        exerciseId: exercise.exerciseId,
        exerciseNameSnapshot: exercise.name,
        position,
      })
      .returning();

    if (exercise.sets.length === 0) continue;
    await db.insert(workoutSets).values(
      exercise.sets.map((set, index) => ({
        workoutExerciseId: workoutExercise.id,
        setNumber: set.setNumber ?? index + 1,
        reps: set.reps,
        weightKg: set.weightKg === null ? null : String(set.weightKg),
        completed: set.completed,
      })),
    );
  }

  return workout;
}

async function call(
  userId: string,
  path: string,
  init: { method?: string } = {},
) {
  const token = await createSession(userId);
  const response = await app.request(`/api/v1${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  return { status: response.status, body: await response.json() };
}

async function list(userId: string, query = "") {
  return call(userId, `/logbook/workouts${query ? `?${query}` : ""}`);
}

describeApi("logbook API", () => {
  beforeEach(reset);

  it("requires authentication and rejects malformed input", async () => {
    const unauthenticated = await app.request("/api/v1/logbook/workouts");
    expect(unauthenticated.status).toBe(401);

    const user = await makeUser("validation");
    expect((await list(user.id, "startDate=30-11-2026")).status).toBe(400);
    expect((await list(user.id, "limit=0")).status).toBe(400);
    expect((await list(user.id, "timezone=Not%2FAZone")).status).toBe(400);
    expect((await call(user.id, "/logbook/workouts/not-a-uuid")).status).toBe(400);
    expect((await call(user.id, "/logbook/exercises/not-a-uuid/performance")).status).toBe(400);
  });

  it("returns honest empty states without inventing history", async () => {
    const user = await makeUser("empty", { unitSystem: "imperial" });

    const history = await list(user.id);
    expect(history.status).toBe(200);
    expect(history.body).toEqual({
      workouts: [],
      nextCursor: null,
      timezone: "UTC",
      weightUnit: "lb",
    });

    const overview = await call(user.id, "/logbook/overview");
    expect(overview.status).toBe(200);
    expect(overview.body.totals).toEqual({
      completedWorkouts: 0,
      activeDays: 0,
      completedSets: 0,
      totalReps: 0,
      totalVolumeKg: 0,
    });
    expect(overview.body.weeks).toHaveLength(12);

    expect((await call(user.id, "/logbook/exercises")).body.exercises).toEqual([]);
    expect((await call(user.id, "/logbook/personal-records")).body.records).toEqual([]);
    expect(
      (await call(user.id, "/logbook/workouts/00000000-0000-4000-8000-000000000000")).status,
    ).toBe(404);
  });

  it("lists only this user's completed workouts and ignores in-progress sessions", async () => {
    const user = await makeUser("owner");
    const other = await makeUser("other");
    const completed = await addWorkout(user.id, { completedAt: "2026-11-29T10:00:00Z" });
    await addWorkout(user.id, { completedAt: "2026-11-30T10:00:00Z", status: "in_progress" });
    await addWorkout(other.id, { completedAt: "2026-11-28T10:00:00Z" });

    const result = await list(user.id);
    expect(result.body.workouts.map((workout: { id: string }) => workout.id)).toEqual([completed.id]);

    const detail = await call(user.id, `/logbook/workouts/${completed.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.workout.name).toBe("Workout");
  });

  it("paginates newest first without duplicates or gaps", async () => {
    const user = await makeUser("paging");
    const first = await addWorkout(user.id, { completedAt: "2026-11-27T10:00:00Z", name: "First" });
    const second = await addWorkout(user.id, { completedAt: "2026-11-28T10:00:00Z", name: "Second" });
    const third = await addWorkout(user.id, { completedAt: "2026-11-29T10:00:00Z", name: "Third" });

    const pageOne = await list(user.id, "limit=2");
    expect(pageOne.body.workouts.map((workout: { id: string }) => workout.id)).toEqual([
      third.id,
      second.id,
    ]);
    expect(pageOne.body.nextCursor).toBe(second.id);

    const pageTwo = await list(user.id, `limit=2&cursor=${pageOne.body.nextCursor}`);
    expect(pageTwo.body.workouts.map((workout: { id: string }) => workout.id)).toEqual([first.id]);
    expect(pageTwo.body.nextCursor).toBeNull();

    const other = await makeUser("cursor-other");
    expect((await list(other.id, `cursor=${second.id}`)).status).toBe(400);
  });

  it("applies date filters in the requested local timezone", async () => {
    const user = await makeUser("dates");
    const lateUtc = await addWorkout(user.id, { completedAt: "2026-11-30T23:30:00Z" });

    const tokyoDec = await list(
      user.id,
      "startDate=2026-12-01&endDate=2026-12-01&timezone=Asia%2FTokyo",
    );
    expect(tokyoDec.body.workouts.map((workout: { id: string }) => workout.id)).toEqual([
      lateUtc.id,
    ]);

    const tokyoNov = await list(
      user.id,
      "startDate=2026-11-01&endDate=2026-11-30&timezone=Asia%2FTokyo",
    );
    expect(tokyoNov.body.workouts).toEqual([]);

    const utcNov = await list(user.id, "startDate=2026-11-30&endDate=2026-11-30");
    expect(utcNov.body.workouts.map((workout: { id: string }) => workout.id)).toEqual([
      lateUtc.id,
    ]);
    expect((await list(user.id, "startDate=2026-12-01&endDate=2026-12-01")).body.workouts).toEqual(
      [],
    );
  });

  it("filters by exercise and routine without crossing owners", async () => {
    const user = await makeUser("filters");
    const other = await makeUser("filters-other");
    const bench = await makeExercise(null, "Bench Press");
    const squat = await makeExercise(user.id, "Squat");
    const [routine] = await db
      .insert(routines)
      .values({ userId: user.id, name: "Push" })
      .returning();

    const push = await addWorkout(user.id, {
      completedAt: "2026-11-28T10:00:00Z",
      routineId: routine.id,
      exercises: [{ exerciseId: bench.id, name: bench.name, sets: [] }],
    });
    const legs = await addWorkout(user.id, {
      completedAt: "2026-11-29T10:00:00Z",
      exercises: [{ exerciseId: squat.id, name: squat.name, sets: [] }],
    });
    await addWorkout(other.id, {
      completedAt: "2026-11-30T10:00:00Z",
      exercises: [{ exerciseId: bench.id, name: bench.name, sets: [] }],
    });

    expect((await list(user.id, `exerciseId=${bench.id}`)).body.workouts.map((w: { id: string }) => w.id)).toEqual([
      push.id,
    ]);
    expect((await list(user.id, `routineId=${routine.id}`)).body.workouts.map((w: { id: string }) => w.id)).toEqual([
      push.id,
    ]);
    expect((await list(user.id, `exerciseId=${squat.id}&routineId=${routine.id}`)).body.workouts).toEqual([]);
    expect((await list(user.id, `exerciseId=${squat.id}`)).body.workouts.map((w: { id: string }) => w.id)).toEqual([
      legs.id,
    ]);
  });

  it("returns detail in order and counts only completed sets", async () => {
    const user = await makeUser("detail");
    const other = await makeUser("detail-other");
    const bench = await makeExercise(null, "Bench Press");
    const pullup = await makeExercise(null, "Pull-up");
    const workout = await addWorkout(user.id, {
      completedAt: "2026-11-30T11:30:00Z",
      startedAt: "2026-11-30T10:00:00Z",
      exercises: [
        {
          exerciseId: pullup.id,
          name: pullup.name,
          sets: [
            { reps: 10, weightKg: null, completed: true },
            { reps: null, weightKg: null, completed: true },
          ],
        },
        {
          exerciseId: bench.id,
          name: bench.name,
          sets: [
            { reps: 8, weightKg: 110, completed: true, setNumber: 2 },
            { reps: 10, weightKg: 100, completed: true, setNumber: 1 },
            { reps: 5, weightKg: 120, completed: false, setNumber: 3 },
          ],
        },
      ],
    });

    const detail = await call(user.id, `/logbook/workouts/${workout.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.exercises.map((exercise: { name: string }) => exercise.name)).toEqual([
      "Pull-up",
      "Bench Press",
    ]);
    expect(detail.body.exercises[1].sets.map((set: { setNumber: number }) => set.setNumber)).toEqual([
      1, 2, 3,
    ]);
    expect(detail.body.workout.durationMinutes).toBe(90);
    expect(detail.body.workout.completedSetCount).toBe(4);
    expect(detail.body.workout.totalReps).toBe(28);
    expect(detail.body.workout.totalVolumeKg).toBe(1880);

    expect((await call(other.id, `/logbook/workouts/${workout.id}`)).status).toBe(404);

    const active = await addWorkout(user.id, {
      completedAt: "2026-11-30T12:00:00Z",
      status: "in_progress",
    });
    expect((await call(user.id, `/logbook/workouts/${active.id}`)).status).toBe(400);
  });

  it("keeps exercise identity separate even when names match", async () => {
    const user = await makeUser("identity");
    const other = await makeUser("identity-other");
    const globalBench = await makeExercise(null, "Bench Press");
    const customBench = await makeExercise(user.id, "Bench Press");
    const ghost = await makeExercise(null, "Ghost Press");

    const older = await addWorkout(user.id, {
      completedAt: "2026-11-20T10:00:00Z",
      exercises: [
        {
          exerciseId: globalBench.id,
          name: "Bench Press",
          sets: [
            { reps: 5, weightKg: 100, completed: true },
            { reps: 1, weightKg: 200, completed: false },
            { reps: 10, weightKg: 90, completed: true },
          ],
        },
      ],
    });
    const newer = await addWorkout(user.id, {
      completedAt: "2026-11-27T10:00:00Z",
      exercises: [
        { exerciseId: customBench.id, name: "Bench Press", sets: [{ reps: 12, weightKg: 60, completed: true }] },
        { exerciseId: ghost.id, name: ghost.name, sets: [{ reps: 5, weightKg: 10, completed: false }] },
        { exerciseId: null, name: "Removed Exercise", sets: [] },
      ],
    });
    // A completed workout where this exercise was skipped is not a performance session.
    await addWorkout(user.id, {
      completedAt: "2026-11-29T10:00:00Z",
      exercises: [
        {
          exerciseId: globalBench.id,
          name: globalBench.name,
          sets: [{ reps: 5, weightKg: 100, completed: false }],
        },
      ],
    });
    await addWorkout(other.id, {
      completedAt: "2026-11-28T10:00:00Z",
      exercises: [{ exerciseId: globalBench.id, name: "Bench Press", sets: [{ reps: 30, weightKg: 300, completed: true }] }],
    });

    const exerciseList = await call(user.id, "/logbook/exercises");
    expect(exerciseList.body.exercises).toHaveLength(2);
    expect(exerciseList.body.exercises.map((exercise: { name: string }) => exercise.name)).toEqual([
      "Bench Press",
      "Bench Press",
    ]);
    expect(exerciseList.body.exercises.map((exercise: { id: string }) => exercise.id).sort()).toEqual(
      [globalBench.id, customBench.id].sort(),
    );
    expect(exerciseList.body.exercises.some((exercise: { id: string }) => exercise.id === null)).toBe(false);
    expect(
      exerciseList.body.exercises.some((exercise: { id: string }) => exercise.id === ghost.id),
    ).toBe(false);

    const performance = await call(user.id, `/logbook/exercises/${globalBench.id}/performance`);
    expect(performance.status).toBe(200);
    expect(performance.body.sessions).toHaveLength(1);
    expect(performance.body.sessions[0].workoutId).toBe(older.id);
    expect(performance.body.sessions[0].completedSets).toBe(2);
    expect(performance.body.sessions[0].totalReps).toBe(15);
    expect(performance.body.sessions[0].volumeKg).toBe(1400);
    expect(performance.body.sessions[0].heaviestWeightKg).toBe(100);

    const limited = await call(user.id, `/logbook/exercises/${customBench.id}/performance?limit=1`);
    expect(limited.body.sessions).toHaveLength(1);
    expect(limited.body.sessions[0].workoutId).toBe(newer.id);

    expect((await call(other.id, `/logbook/exercises/${customBench.id}/performance`)).status).toBe(404);
  });

  it("derives repeatable personal records from completed sets only", async () => {
    const user = await makeUser("records", { unitSystem: "imperial" });
    const other = await makeUser("records-other");
    const bench = await makeExercise(null, "Bench Press");
    const pushup = await makeExercise(null, "Push-up");

    await addWorkout(user.id, {
      completedAt: "2026-11-01T10:00:00Z",
      exercises: [
        {
          exerciseId: bench.id,
          name: bench.name,
          sets: [
            { reps: 5, weightKg: 100, completed: true },
            { reps: 12, weightKg: 80, completed: true },
            { reps: 10, weightKg: 80, completed: true },
            { reps: 20, weightKg: 150, completed: false },
          ],
        },
        // Same exercise twice in one workout: session volume is the whole workout.
        {
          exerciseId: bench.id,
          name: bench.name,
          sets: [{ reps: 2, weightKg: 50, completed: true }],
        },
      ],
    });
    await addWorkout(user.id, {
      completedAt: "2026-11-10T10:00:00Z",
      exercises: [
        {
          exerciseId: bench.id,
          name: bench.name,
          sets: [
            { reps: 3, weightKg: 110, completed: true },
            { reps: 10, weightKg: 90, completed: true },
          ],
        },
      ],
    });
    await addWorkout(user.id, {
      completedAt: "2026-11-15T10:00:00Z",
      status: "in_progress",
      exercises: [{ exerciseId: bench.id, name: bench.name, sets: [{ reps: 1, weightKg: 500, completed: true }] }],
    });
    await addWorkout(user.id, {
      completedAt: "2026-11-20T10:00:00Z",
      exercises: [
        {
          exerciseId: pushup.id,
          name: pushup.name,
          sets: [
            { reps: 15, weightKg: null, completed: true },
            { reps: 20, weightKg: null, completed: true },
          ],
        },
      ],
    });
    await addWorkout(other.id, {
      completedAt: "2026-11-25T10:00:00Z",
      exercises: [{ exerciseId: bench.id, name: bench.name, sets: [{ reps: 1, weightKg: 300, completed: true }] }],
    });

    const response = await call(user.id, "/logbook/personal-records");
    expect(response.status).toBe(200);
    expect(response.body.weightUnit).toBe("lb");

    type RecordRow = { exerciseName: string; recordType: string; value: number };
    const byType = new Map<string, RecordRow>(
      (response.body.records as RecordRow[]).map((record) => [
        `${record.exerciseName}:${record.recordType}`,
        record,
      ]),
    );

    expect(byType.get("Bench Press:heaviest_set")?.value).toBe(110);
    expect(byType.get("Bench Press:highest_reps")?.value).toBe(5);
    expect(byType.get("Bench Press:highest_volume")?.value).toBe(2360);
    expect(byType.get("Bench Press:estimated_1rm")?.value).toBe(121);
    expect(byType.has("Push-up:heaviest_set")).toBe(false);
    expect(byType.has("Push-up:highest_volume")).toBe(false);
    expect(byType.has("Push-up:estimated_1rm")).toBe(false);
    expect(byType.get("Push-up:highest_reps")?.value).toBe(20);
    expect(response.body.records).toHaveLength(5);

    const repeated = await call(user.id, "/logbook/personal-records");
    expect(repeated.body.records).toEqual(response.body.records);
  });

  it("groups overview totals and weekly volume by local day", async () => {
    const user = await makeUser("overview", { timezone: "America/Los_Angeles" });
    const bench = await makeExercise(null, "Bench Press");
    const timezone = "America/Los_Angeles";
    const todayKey = localDateKey(new Date(), timezone);
    const todayStart = zonedDayStart(todayKey, timezone).toISOString();
    // Use a day that is always in the previous Monday-start week. "Yesterday"
    // is in the current week on every day except Monday.
    const previousWeekDayStart = zonedDayStart(
      addDays(weekStart(todayKey), -1),
      timezone,
    ).toISOString();

    await addWorkout(user.id, {
      completedAt: new Date(new Date(todayStart).getTime() + 60 * 60_000).toISOString(),
      exercises: [
        {
          exerciseId: bench.id,
          name: bench.name,
          sets: [
            { reps: 10, weightKg: 100, completed: true },
            { reps: 5, weightKg: 100, completed: false },
          ],
        },
      ],
    });
    await addWorkout(user.id, {
      completedAt: new Date(new Date(todayStart).getTime() + 2 * 60 * 60_000).toISOString(),
      exercises: [
        {
          exerciseId: bench.id,
          name: bench.name,
          sets: [{ reps: 8, weightKg: 50, completed: true }],
        },
      ],
    });
    await addWorkout(user.id, {
      completedAt: new Date(new Date(previousWeekDayStart).getTime() + 60 * 60_000).toISOString(),
      exercises: [
        {
          exerciseId: bench.id,
          name: bench.name,
          sets: [{ reps: 12, weightKg: 20, completed: true }],
        },
      ],
    });

    const response = await call(user.id, "/logbook/overview?timezone=America%2FLos_Angeles");
    expect(response.status).toBe(200);
    expect(response.body.totals).toEqual({
      completedWorkouts: 3,
      activeDays: 2,
      completedSets: 3,
      totalReps: 30,
      totalVolumeKg: 1640,
    });

    const currentWeek = response.body.weeks.find(
      (week: { weekStart: string }) => week.weekStart === weekStart(todayKey),
    );
    expect(currentWeek).toMatchObject({
      workouts: 2,
      activeDays: 1,
      completedSets: 2,
      volumeKg: 1400,
    });
    expect(response.body.weeks).toHaveLength(12);
  });
});
