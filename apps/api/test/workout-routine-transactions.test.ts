import { beforeEach, describe, expect, it } from "bun:test";
import {
  exercises,
  routines,
  routineExercises,
  users,
  workouts,
  workoutExercises,
  workoutSets,
} from "@fitpal/database";
import { asc, eq } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";
import { findOrCreateExercise } from "../src/services/exercises";
import { createHydratedRoutineWorkout } from "../src/services/routine-hydration";
import { addExerciseToWorkout } from "../src/services/workout";
import {
  addExerciseToRoutine,
  createRoutine,
  createRoutineWithExercises,
  getRoutine,
} from "../src/services/routines";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type Client = Pick<typeof db, "select" | "insert" | "update" | "delete">;
type RoutineExerciseInput = {
  exerciseName: string;
  position?: number;
  targetSets?: number;
  targetReps?: string;
  targetWeightKg?: number;
};

async function reset() {
  await db.$client`TRUNCATE TABLE
    workout_sets, workout_exercises, workouts,
    routine_exercises, routines, exercises, users RESTART IDENTITY CASCADE`;
}

async function makeUser(tag: string) {
  const [user] = await db
    .insert(users)
    .values({ email: `${tag}@transactions.test`, name: tag, emailVerified: true })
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

async function createRoutineViaApi(userId: string, name: string) {
  const response = await callAs(userId, "/routines", { method: "POST", body: { name } });
  expect(response.status).toBe(201);
  return (await json(response)).routine as { id: string; name: string };
}

async function addRoutineExerciseViaApi(
  userId: string,
  routineId: string,
  data: RoutineExerciseInput,
) {
  const response = await callAs(userId, `/routines/${routineId}/exercises`, {
    method: "POST",
    body: data,
  });
  expect(response.status).toBe(201);
}

async function postWorkout(userId: string, body: { name?: string; routineId?: string }) {
  const response = await callAs(userId, "/workouts", { method: "POST", body });
  expect(response.status).toBe(201);
  return (await json(response)).workout as { id: string };
}

async function startRoutine(userId: string, routineId: string) {
  const response = await callAs(userId, `/routines/${routineId}/start`, { method: "POST" });
  expect(response.status).toBe(201);
  return (await json(response)).workout as { id: string };
}

async function makeHydratedRoutine(userId: string, name = "Transaction routine") {
  const routine = await createRoutineViaApi(userId, name);
  await addRoutineExerciseViaApi(userId, routine.id, {
    exerciseName: "Squat",
    position: 0,
    targetSets: 3,
    targetReps: "8",
    targetWeightKg: 100,
  });
  await addRoutineExerciseViaApi(userId, routine.id, {
    exerciseName: "Bench",
    position: 1,
    targetSets: 2,
    targetReps: "6-10",
    targetWeightKg: 60.5,
  });
  return routine;
}

function failOnInsert<T extends Pick<Client, "insert">>(
  client: T,
  table: unknown,
  message = "injected failure",
): T {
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

async function withFailingChildInsert<T>(table: unknown, operation: () => Promise<T>): Promise<T> {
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

function failAfterInserts<T extends Pick<Client, "insert">>(
  client: T,
  table: unknown,
  allowed: number,
  message = "injected failure",
): T {
  let seen = 0;
  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "insert") {
        return (...args: Parameters<typeof target.insert>) => {
          if (args[0] === table) {
            seen++;
            if (seen > allowed) throw new Error(message);
          }
          return target.insert(...args);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

async function rowCounts() {
  const [workoutRows, exerciseRows, setRows, routineRows, routineExerciseRows] = await Promise.all([
    db.select().from(workouts),
    db.select().from(workoutExercises),
    db.select().from(workoutSets),
    db.select().from(routines),
    db.select().from(routineExercises),
  ]);
  return {
    workouts: workoutRows.length,
    workoutExercises: exerciseRows.length,
    workoutSets: setRows.length,
    routines: routineRows.length,
    routineExercises: routineExerciseRows.length,
  };
}

async function snapshot() {
  const [workoutRows, exerciseRows, setRows, routineRows, routineExerciseRows] = await Promise.all([
    db.select().from(workouts),
    db.select().from(workoutExercises),
    db.select().from(workoutSets),
    db.select().from(routines),
    db.select().from(routineExercises),
  ]);
  return {
    workouts: workoutRows,
    workoutExercises: exerciseRows,
    workoutSets: setRows,
    routines: routineRows,
    routineExercises: routineExerciseRows,
  };
}

async function hydrationForWorkout(workoutId: string) {
  const exercises = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(asc(workoutExercises.position));
  const result = [];
  for (const exercise of exercises) {
    const sets = await db
      .select({ setNumber: workoutSets.setNumber, reps: workoutSets.reps, weightKg: workoutSets.weightKg })
      .from(workoutSets)
      .where(eq(workoutSets.workoutExerciseId, exercise.id))
      .orderBy(asc(workoutSets.setNumber));
    result.push({
      position: exercise.position,
      name: exercise.exerciseNameSnapshot,
      sets: sets.map((set) => ({
        setNumber: set.setNumber,
        reps: set.reps,
        weightKg: set.weightKg === null ? null : String(set.weightKg),
      })),
    });
  }
  return result;
}

async function expectSafeRoutineNotFound(response: Response) {
  expect(response.status).toBe(404);
  expect(await response.clone().json()).toEqual({ error: "Routine not found" });
}

describeApi("transactional workout and routine creation", () => {
  beforeEach(reset);

  it("persists a manual workout without creating child rows", async () => {
    const user = await makeUser("manual-success");

    const workout = await postWorkout(user.id, { name: "Manual" });
    const [row] = await db.select().from(workouts).where(eq(workouts.id, workout.id));

    expect(row.name).toBe("Manual");
    expect(row.routineId).toBeNull();
    expect(await rowCounts()).toEqual({
      workouts: 1,
      workoutExercises: 0,
      workoutSets: 0,
      routines: 0,
      routineExercises: 0,
    });
  });

  it("persists the complete hydrated workout from POST /workouts", async () => {
    const user = await makeUser("post-success");
    const routine = await makeHydratedRoutine(user.id);

    const workout = await postWorkout(user.id, { routineId: routine.id });
    const structure = await hydrationForWorkout(workout.id);

    expect(structure.map((exercise) => exercise.position)).toEqual([0, 1]);
    expect(structure.map((exercise) => exercise.name)).toEqual(["Squat", "Bench"]);
    expect(structure[0].sets.map((set) => set.setNumber)).toEqual([1, 2, 3]);
    expect(structure[0].sets.map((set) => set.reps)).toEqual([8, 8, 8]);
    expect(structure[1].sets.map((set) => set.reps)).toEqual([null, null]);
  });

  it("persists equivalent hydration from the start endpoint", async () => {
    const user = await makeUser("start-success");
    const routine = await makeHydratedRoutine(user.id);

    const fromWorkouts = await postWorkout(user.id, { routineId: routine.id });
    const fromStart = await startRoutine(user.id, routine.id);

    expect(await hydrationForWorkout(fromWorkouts.id)).toEqual(await hydrationForWorkout(fromStart.id));
  });

  it("keeps routine position gaps and set numbering intact", async () => {
    const user = await makeUser("ordering-intact");
    const routine = await createRoutineViaApi(user.id, "Gapped");
    await addRoutineExerciseViaApi(user.id, routine.id, {
      exerciseName: "Squat",
      position: 10,
      targetSets: 3,
      targetReps: "8",
    });
    await addRoutineExerciseViaApi(user.id, routine.id, {
      exerciseName: "Bench",
      position: 20,
      targetSets: 1,
    });

    const workout = await startRoutine(user.id, routine.id);
    const structure = await hydrationForWorkout(workout.id);

    expect(structure.map((exercise) => exercise.position)).toEqual([10, 20]);
    expect(structure[0].sets.map((set) => set.setNumber)).toEqual([1, 2, 3]);
    expect(structure[1].sets.map((set) => set.setNumber)).toEqual([1]);
  });

  it("rolls back the workout parent when exercise creation fails", async () => {
    const user = await makeUser("exercise-failure");
    const routine = await makeHydratedRoutine(user.id);
    const loaded = await getRoutine(user.id, routine.id);
    const before = await rowCounts();

    await expect(
      db.transaction((tx) =>
        createHydratedRoutineWorkout(failOnInsert(tx, workoutExercises), user.id, loaded.routine, loaded.exercises),
      ),
    ).rejects.toThrow("injected failure");

    expect(await rowCounts()).toEqual(before);
    expect((await db.select().from(workouts).where(eq(workouts.userId, user.id)))).toEqual([]);
  });

  it("rolls back the workout and exercises when set creation fails", async () => {
    const user = await makeUser("set-failure");
    const routine = await makeHydratedRoutine(user.id);
    const loaded = await getRoutine(user.id, routine.id);
    const before = await rowCounts();

    await expect(
      db.transaction((tx) =>
        createHydratedRoutineWorkout(failOnInsert(tx, workoutSets), user.id, loaded.routine, loaded.exercises),
      ),
    ).rejects.toThrow("injected failure");

    expect(await rowCounts()).toEqual(before);
  });

  it("rolls back earlier child writes when a later exercise insert fails", async () => {
    const user = await makeUser("later-exercise-failure");
    const routine = await makeHydratedRoutine(user.id);
    const loaded = await getRoutine(user.id, routine.id);
    const before = await rowCounts();

    await expect(
      db.transaction((tx) =>
        createHydratedRoutineWorkout(
          failAfterInserts(tx, workoutExercises, 1),
          user.id,
          loaded.routine,
          loaded.exercises,
        ),
      ),
    ).rejects.toThrow("injected failure");

    expect(await rowCounts()).toEqual(before);
  });

  it("rolls back earlier sets when a later set insert fails", async () => {
    const user = await makeUser("later-set-failure");
    const routine = await makeHydratedRoutine(user.id);
    const loaded = await getRoutine(user.id, routine.id);
    const before = await rowCounts();

    await expect(
      db.transaction((tx) =>
        createHydratedRoutineWorkout(
          failAfterInserts(tx, workoutSets, 2),
          user.id,
          loaded.routine,
          loaded.exercises,
        ),
      ),
    ).rejects.toThrow("injected failure");

    expect(await rowCounts()).toEqual(before);
  });

  it("leaves existing rows untouched and allows a valid start after a failed transaction", async () => {
    const user = await makeUser("recovery");
    const routine = await makeHydratedRoutine(user.id);
    await startRoutine(user.id, routine.id);
    const before = await snapshot();

    await expect(
      db.transaction(async (tx) => {
        const loaded = await getRoutine(user.id, routine.id, tx);
        await createHydratedRoutineWorkout(failOnInsert(tx, workoutSets), user.id, loaded.routine, loaded.exercises);
      }),
    ).rejects.toThrow("injected failure");

    expect(await snapshot()).toEqual(before);

    const recovered = await startRoutine(user.id, routine.id);
    expect((await hydrationForWorkout(recovered.id)).length).toBe(2);
    expect((await db.select().from(workouts).where(eq(workouts.userId, user.id))).length).toBe(2);
  });

  it("atomically creates a routine with all requested exercises", async () => {
    const user = await makeUser("routine-success");
    const squat = await findOrCreateExercise(user.id, "Squat");
    const bench = await findOrCreateExercise(user.id, "Bench");

    const routine = await createRoutine(user.id, "Atomic routine", [
      { exerciseId: squat.id, position: 0, targetSets: 3, targetReps: "8", targetWeightKg: 100 },
      { exerciseId: bench.id, position: 5, targetSets: 1 },
    ]);

    const [row] = await db.select().from(routines).where(eq(routines.id, routine.id));
    const children = await db
      .select()
      .from(routineExercises)
      .where(eq(routineExercises.routineId, routine.id))
      .orderBy(asc(routineExercises.position));
    expect(row.name).toBe("Atomic routine");
    expect(children.map((child) => child.position)).toEqual([0, 5]);
    expect(children.map((child) => child.targetSets)).toEqual([3, 1]);
    expect(children[0].targetReps).toBe("8");
  });

  it("allocates routine exercise positions in the creating transaction", async () => {
    const user = await makeUser("routine-positions");
    const first = await findOrCreateExercise(user.id, "Squat");
    const second = await findOrCreateExercise(user.id, "Bench");
    const third = await findOrCreateExercise(user.id, "Row");

    const routine = await createRoutine(user.id, "Allocated", [
      { exerciseId: first.id },
      { exerciseId: second.id },
      { exerciseId: third.id },
    ]);

    const children = await db
      .select({ position: routineExercises.position })
      .from(routineExercises)
      .where(eq(routineExercises.routineId, routine.id))
      .orderBy(asc(routineExercises.position));
    expect(children.map((child) => child.position)).toEqual([0, 1, 2]);
  });

  it("rolls back the routine parent when its first exercise insert fails", async () => {
    const user = await makeUser("routine-first-failure");
    const exercise = await findOrCreateExercise(user.id, "Squat");
    const before = await rowCounts();

    await expect(
      db.transaction((tx) =>
        createRoutineWithExercises(
          failOnInsert(tx, routineExercises),
          user.id,
          "Doomed",
          [{ exerciseId: exercise.id, position: 0 }],
        ),
      ),
    ).rejects.toThrow("injected failure");

    expect(await rowCounts()).toEqual(before);
    expect(await db.select().from(routines).where(eq(routines.userId, user.id))).toEqual([]);
  });

  it("rolls back earlier routine exercises when a later insert fails", async () => {
    const user = await makeUser("routine-later-failure");
    const first = await findOrCreateExercise(user.id, "Squat");
    const second = await findOrCreateExercise(user.id, "Bench");
    const third = await findOrCreateExercise(user.id, "Row");
    const before = await rowCounts();

    await expect(
      db.transaction((tx) =>
        createRoutineWithExercises(
          failAfterInserts(tx, routineExercises, 2),
          user.id,
          "Doomed",
          [
            { exerciseId: first.id, position: 0 },
            { exerciseId: second.id, position: 1 },
            { exerciseId: third.id, position: 2 },
          ],
        ),
      ),
    ).rejects.toThrow("injected failure");

    expect(await rowCounts()).toEqual(before);
    expect(await db.select().from(routineExercises)).toEqual([]);
  });

  it("still rejects foreign and unknown routines through both creation paths", async () => {
    const victim = await makeUser("tx-foreign-victim");
    const attacker = await makeUser("tx-foreign-attacker");
    const routine = await createRoutineViaApi(victim.id, "Victim");

    const foreignPost = await callAs(attacker.id, "/workouts", {
      method: "POST",
      body: { routineId: routine.id },
    });
    const foreignStart = await callAs(attacker.id, `/routines/${routine.id}/start`, { method: "POST" });
    const unknownPost = await callAs(attacker.id, "/workouts", {
      method: "POST",
      body: { routineId: UNKNOWN_ID },
    });
    const unknownStart = await callAs(attacker.id, `/routines/${UNKNOWN_ID}/start`, { method: "POST" });

    await expectSafeRoutineNotFound(foreignPost);
    await expectSafeRoutineNotFound(foreignStart);
    await expectSafeRoutineNotFound(unknownPost);
    await expectSafeRoutineNotFound(unknownStart);
    expect(await db.select().from(workouts).where(eq(workouts.userId, attacker.id))).toEqual([]);
  });

  it("rolls back a custom exercise when the routine association fails", async () => {
    const user = await makeUser("routine-orphan-rollback");
    const tag = crypto.randomUUID().slice(0, 8);
    const routine = await createRoutineViaApi(user.id, "Routine orphan rollback");
    await addRoutineExerciseViaApi(user.id, routine.id, {
      exerciseName: `Routine existing ${tag}`,
      position: 0,
    });
    const before = await db.select().from(routineExercises).where(eq(routineExercises.routineId, routine.id));
    const orphanName = `Routine orphan ${tag}`;

    await expect(
      withFailingChildInsert(routineExercises, () =>
        addExerciseToRoutine(user.id, routine.id, { exerciseName: orphanName, position: 1 }),
      ),
    ).rejects.toThrow("injected failure");

    expect(await db.select().from(exercises).where(eq(exercises.name, orphanName))).toEqual([]);
    expect(await db.select().from(routineExercises).where(eq(routineExercises.routineId, routine.id))).toEqual(before);

    await addExerciseToRoutine(user.id, routine.id, { exerciseName: orphanName, position: 1 });
    expect(await db.select().from(exercises).where(eq(exercises.name, orphanName))).toHaveLength(1);
    const after = await db.select().from(routineExercises).where(eq(routineExercises.routineId, routine.id));
    expect(after).toHaveLength(before.length + 1);
  });

  it("rolls back a custom exercise when the workout association fails", async () => {
    const user = await makeUser("workout-orphan-rollback");
    const tag = crypto.randomUUID().slice(0, 8);
    const workout = await postWorkout(user.id, { name: "Workout orphan rollback" });
    const existing = await callAs(user.id, `/workouts/${workout.id}/exercises`, {
      method: "POST",
      body: { exerciseName: `Workout existing ${tag}`, position: 0 },
    });
    expect(existing.status).toBe(201);
    const before = await db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, workout.id));
    const orphanName = `Workout orphan ${tag}`;

    await expect(
      withFailingChildInsert(workoutExercises, () =>
        addExerciseToWorkout(user.id, workout.id, orphanName, 1),
      ),
    ).rejects.toThrow("injected failure");

    expect(await db.select().from(exercises).where(eq(exercises.name, orphanName))).toEqual([]);
    expect(await db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, workout.id))).toEqual(before);

    await addExerciseToWorkout(user.id, workout.id, orphanName, 1);
    expect(await db.select().from(exercises).where(eq(exercises.name, orphanName))).toHaveLength(1);
    const after = await db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, workout.id));
    expect(after).toHaveLength(before.length + 1);
  });
});
