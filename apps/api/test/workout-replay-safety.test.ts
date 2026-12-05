import { beforeEach, describe, expect, it } from "bun:test";
import {
  users,
  workouts,
  workoutExercises,
  workoutSets,
} from "@fitpal/database";
import { eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;

async function reset() {
  await db.$client`TRUNCATE TABLE
    workout_sets, workout_exercises, workouts,
    routine_exercises, routines, exercises, users RESTART IDENTITY CASCADE`;
}

async function makeUser(tag: string) {
  const [user] = await db
    .insert(users)
    .values({ email: `${tag}@replay.test`, name: tag, emailVerified: true })
    .returning();
  return user;
}

async function callAs(
  userId: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
) {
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

async function json(response: Response) {
  return response.json();
}

async function createWorkout(userId: string, name: string) {
  const response = await callAs(userId, "/workouts", { method: "POST", body: { name } });
  expect(response.status).toBe(201);
  return (await json(response)).workout as { id: string };
}

async function addWorkoutExercise(userId: string, workoutId: string, exerciseName: string) {
  const response = await callAs(userId, `/workouts/${workoutId}/exercises`, {
    method: "POST",
    body: { exerciseName },
  });
  expect(response.status).toBe(201);
  return (await json(response)).exercise as { id: string };
}

function addSet(
  userId: string,
  workoutId: string,
  body: { workoutExerciseId: string; reps?: number; weightKg?: number; clientOpId?: string },
) {
  return callAs(userId, `/workouts/${workoutId}/sets`, { method: "POST", body });
}

async function setRows(workoutExerciseId: string) {
  return db.select().from(workoutSets).where(eq(workoutSets.workoutExerciseId, workoutExerciseId));
}

const opId = () => crypto.randomUUID();

describeApi("POST /workouts/:id/sets replay safety", () => {
  beforeEach(reset);

  it("still creates a set when clientOpId is omitted", async () => {
    const user = await makeUser("replay-omitted");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");

    const response = await addSet(user.id, workout.id, { workoutExerciseId: exercise.id });

    expect(response.status).toBe(201);
    const [set] = await setRows(exercise.id);
    expect(set.clientOpId).toBeNull();
    expect((await json(response)).set.id).toBe(set.id);
  });

  it("persists clientOpId and returns the same set on replay without creating another", async () => {
    const user = await makeUser("replay-same");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");
    const clientOpId = opId();
    const body = { workoutExerciseId: exercise.id, reps: 5, weightKg: 100, clientOpId };

    const first = await addSet(user.id, workout.id, body);
    const replay = await addSet(user.id, workout.id, body);

    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    const firstSet = (await json(first)).set;
    expect((await json(replay)).set).toEqual(firstSet);
    const rows = await setRows(exercise.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].clientOpId).toBe(clientOpId);
  });

  it("rejects the same clientOpId with a different payload", async () => {
    const user = await makeUser("replay-mismatch");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");
    const clientOpId = opId();

    await addSet(user.id, workout.id, { workoutExerciseId: exercise.id, reps: 5, clientOpId });
    const conflict = await addSet(user.id, workout.id, {
      workoutExerciseId: exercise.id,
      reps: 6,
      clientOpId,
    });

    expect(conflict.status).toBe(409);
    expect((await json(conflict)).error).toBe("Operation ID already used with different data");
    expect(await setRows(exercise.id)).toHaveLength(1);
  });

  it("rejects the same clientOpId targeting another exercise", async () => {
    const user = await makeUser("replay-other-exercise");
    const workout = await createWorkout(user.id, "Workout");
    const squat = await addWorkoutExercise(user.id, workout.id, "Squat");
    const bench = await addWorkoutExercise(user.id, workout.id, "Bench");
    const clientOpId = opId();

    await addSet(user.id, workout.id, { workoutExerciseId: squat.id, clientOpId });
    const conflict = await addSet(user.id, workout.id, {
      workoutExerciseId: bench.id,
      clientOpId,
    });

    expect(conflict.status).toBe(409);
    expect(await setRows(bench.id)).toHaveLength(0);
  });

  it("keeps one set for concurrent identical replays", async () => {
    const user = await makeUser("replay-concurrent");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");
    const body = { workoutExerciseId: exercise.id, reps: 5, clientOpId: opId() };

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => addSet(user.id, workout.id, body)),
    );

    expect(responses.map((response) => response.status)).toEqual(Array(6).fill(201));
    const ids = new Set(await Promise.all(responses.map(async (r) => (await json(r)).set.id)));
    expect(ids.size).toBe(1);
    expect(await setRows(exercise.id)).toHaveLength(1);
  });

  it("creates separate sets for distinct clientOpIds", async () => {
    const user = await makeUser("replay-distinct");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");

    const first = await addSet(user.id, workout.id, {
      workoutExerciseId: exercise.id,
      clientOpId: opId(),
    });
    const second = await addSet(user.id, workout.id, {
      workoutExerciseId: exercise.id,
      clientOpId: opId(),
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const rows = await setRows(exercise.id);
    expect(rows.map((row) => row.setNumber)).toEqual([1, 2]);
  });

  it("keeps operation IDs independent between workouts", async () => {
    const user = await makeUser("replay-workouts");
    const firstWorkout = await createWorkout(user.id, "First");
    const secondWorkout = await createWorkout(user.id, "Second");
    const firstExercise = await addWorkoutExercise(user.id, firstWorkout.id, "Squat");
    const secondExercise = await addWorkoutExercise(user.id, secondWorkout.id, "Squat");
    const firstOp = opId();
    const secondOp = opId();

    await addSet(user.id, firstWorkout.id, {
      workoutExerciseId: firstExercise.id,
      clientOpId: firstOp,
    });
    await addSet(user.id, secondWorkout.id, {
      workoutExerciseId: secondExercise.id,
      clientOpId: secondOp,
    });

    const replay = await addSet(user.id, secondWorkout.id, {
      workoutExerciseId: secondExercise.id,
      clientOpId: secondOp,
    });
    expect(replay.status).toBe(201);
    expect(await setRows(firstExercise.id)).toHaveLength(1);
    expect(await setRows(secondExercise.id)).toHaveLength(1);
    expect((await setRows(secondExercise.id))[0].clientOpId).toBe(secondOp);
  });

  it("treats a reused clientOpId in another workout as a conflict", async () => {
    const user = await makeUser("replay-cross-workout");
    const firstWorkout = await createWorkout(user.id, "First");
    const secondWorkout = await createWorkout(user.id, "Second");
    const firstExercise = await addWorkoutExercise(user.id, firstWorkout.id, "Squat");
    const secondExercise = await addWorkoutExercise(user.id, secondWorkout.id, "Squat");
    const clientOpId = opId();

    await addSet(user.id, firstWorkout.id, { workoutExerciseId: firstExercise.id, clientOpId });
    const conflict = await addSet(user.id, secondWorkout.id, {
      workoutExerciseId: secondExercise.id,
      clientOpId,
    });

    expect(conflict.status).toBe(409);
    expect(await setRows(secondExercise.id)).toHaveLength(0);
  });

  it("enforces clientOpId uniqueness in the database itself", async () => {
    const user = await makeUser("replay-db-unique");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");
    const clientOpId = opId();

    await db.insert(workoutSets).values({ workoutExerciseId: exercise.id, setNumber: 1, clientOpId });
    await expect(
      (async () => {
        await db.insert(workoutSets).values({ workoutExerciseId: exercise.id, setNumber: 2, clientOpId });
      })(),
    ).rejects.toMatchObject({
      code: "23505",
      constraint_name: "workout_sets_client_op_id_unique",
    });
  });

  it("does not let another user replay or collide with an operation ID", async () => {
    const owner = await makeUser("replay-owner");
    const attacker = await makeUser("replay-attacker");
    const ownerWorkout = await createWorkout(owner.id, "Owner");
    const attackerWorkout = await createWorkout(attacker.id, "Attacker");
    const ownerExercise = await addWorkoutExercise(owner.id, ownerWorkout.id, "Squat");
    const attackerExercise = await addWorkoutExercise(attacker.id, attackerWorkout.id, "Squat");
    const clientOpId = opId();

    await addSet(owner.id, ownerWorkout.id, {
      workoutExerciseId: ownerExercise.id,
      clientOpId,
    });
    const replay = await addSet(attacker.id, attackerWorkout.id, {
      workoutExerciseId: attackerExercise.id,
      clientOpId,
    });

    expect(replay.status).toBe(409);
    expect(await setRows(attackerExercise.id)).toHaveLength(0);
    expect(await setRows(ownerExercise.id)).toHaveLength(1);
  });

  it("replays a set created before the workout was completed", async () => {
    const user = await makeUser("replay-completed");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");
    const body = { workoutExerciseId: exercise.id, reps: 5, clientOpId: opId() };

    const first = await addSet(user.id, workout.id, body);
    expect((await callAs(user.id, `/workouts/${workout.id}/complete`, { method: "POST" })).status).toBe(200);

    const replay = await addSet(user.id, workout.id, body);
    expect(replay.status).toBe(201);
    expect((await json(replay)).set.id).toBe((await json(first)).set.id);
    expect(await setRows(exercise.id)).toHaveLength(1);
  });

  it("validates clientOpId and keeps ownership checks", async () => {
    const owner = await makeUser("replay-validation-owner");
    const attacker = await makeUser("replay-validation-attacker");
    const workout = await createWorkout(owner.id, "Owner");
    const exercise = await addWorkoutExercise(owner.id, workout.id, "Squat");

    const invalid = await addSet(owner.id, workout.id, {
      workoutExerciseId: exercise.id,
      clientOpId: "not-a-uuid",
    });
    expect(invalid.status).toBe(400);

    const foreign = await addSet(attacker.id, workout.id, {
      workoutExerciseId: exercise.id,
      clientOpId: opId(),
    });
    expect(foreign.status).toBe(404);
    expect(await setRows(exercise.id)).toHaveLength(0);
  });
});

describeApi("PATCH /workouts/:id/sets/:setId repeat safety", () => {
  beforeEach(reset);

  it("applying the same update twice leaves one set in the same state", async () => {
    const user = await makeUser("patch-replay");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");
    const created = await addSet(user.id, workout.id, { workoutExerciseId: exercise.id });
    const setId = (await json(created)).set.id;

    const first = await callAs(user.id, `/workouts/${workout.id}/sets/${setId}`, {
      method: "PATCH",
      body: { completed: true, reps: 5 },
    });
    const second = await callAs(user.id, `/workouts/${workout.id}/sets/${setId}`, {
      method: "PATCH",
      body: { completed: true, reps: 5 },
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect((await json(second)).set).toEqual((await json(first)).set);
    expect(await setRows(exercise.id)).toHaveLength(1);
  });
});

describeApi("POST /workouts/:id/complete replay safety", () => {
  beforeEach(reset);

  it("completes once and treats repeats as the same successful result", async () => {
    const user = await makeUser("complete-replay");
    const workout = await createWorkout(user.id, "Workout");
    const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");
    await addSet(user.id, workout.id, { workoutExerciseId: exercise.id });

    const first = await callAs(user.id, `/workouts/${workout.id}/complete`, { method: "POST" });
    const second = await callAs(user.id, `/workouts/${workout.id}/complete`, { method: "POST" });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const firstWorkout = (await json(first)).workout;
    const secondWorkout = (await json(second)).workout;
    expect(firstWorkout.status).toBe("completed");
    expect(firstWorkout.completedAt).not.toBeNull();
    expect(secondWorkout).toEqual(firstWorkout);

    const [stored] = await db.select().from(workouts).where(eq(workouts.id, workout.id));
    expect(stored.status).toBe("completed");
    expect(stored.completedAt?.toISOString()).toBe(firstWorkout.completedAt);
    expect(await setRows(exercise.id)).toHaveLength(1);
  });

  it("keeps unknown and foreign workouts failing like before", async () => {
    const owner = await makeUser("complete-owner");
    const attacker = await makeUser("complete-attacker");
    const workout = await createWorkout(owner.id, "Owner");

    const foreign = await callAs(attacker.id, `/workouts/${workout.id}/complete`, { method: "POST" });
    const unknown = await callAs(
      attacker.id,
      "/workouts/00000000-0000-4000-8000-000000000000/complete",
      { method: "POST" },
    );

    expect(foreign.status).toBe(400);
    expect(unknown.status).toBe(400);
  });
});
