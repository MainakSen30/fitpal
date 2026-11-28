import { beforeEach, describe, expect, it } from "bun:test";
import {
  routines,
  routineExercises,
  users,
  workouts,
  workoutExercises,
  workoutSets,
} from "@fitpal/database";
import { asc, eq } from "drizzle-orm";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";
import { MAX_INTEGER, temporaryPositions } from "../src/services/ordering";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

async function reset() {
  await db.$client`TRUNCATE TABLE
    workout_sets, workout_exercises, workouts,
    routine_exercises, routines, exercises, users RESTART IDENTITY CASCADE`;
}

async function makeUser(tag: string) {
  const [user] = await db
    .insert(users)
    .values({ email: `${tag}@ordering.test`, name: tag, emailVerified: true })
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

async function addWorkoutExercise(
  userId: string,
  workoutId: string,
  exerciseName: string,
  position?: number,
) {
  const response = await callAs(userId, `/workouts/${workoutId}/exercises`, {
    method: "POST",
    body: {
      exerciseName,
      ...(position === undefined ? {} : { position }),
    },
  });
  expect(response.status).toBe(201);
  return (await json(response)).exercise as { id: string };
}

async function addWorkoutSet(userId: string, workoutId: string, workoutExerciseId: string) {
  const response = await callAs(userId, `/workouts/${workoutId}/sets`, {
    method: "POST",
    body: { workoutExerciseId },
  });
  expect(response.status).toBe(201);
  return (await json(response)).set as { id: string };
}

async function createRoutine(userId: string, name: string) {
  const response = await callAs(userId, "/routines", { method: "POST", body: { name } });
  expect(response.status).toBe(201);
  return (await json(response)).routine as { id: string };
}

async function addRoutineExerciseForReal(
  userId: string,
  routineId: string,
  exerciseName: string,
  position?: number,
) {
  const response = await callAs(userId, `/routines/${routineId}/exercises`, {
    method: "POST",
    body: {
      exerciseName,
      ...(position === undefined ? {} : { position }),
    },
  });
  expect(response.status).toBe(201);
  return (await json(response)).exercise as { id: string };
}

async function setNumbers(workoutExerciseId: string) {
  const rows = await db
    .select({ setNumber: workoutSets.setNumber })
    .from(workoutSets)
    .where(eq(workoutSets.workoutExerciseId, workoutExerciseId))
    .orderBy(asc(workoutSets.setNumber));
  return rows.map((row) => row.setNumber);
}

async function setRows(workoutExerciseId: string) {
  return db.select().from(workoutSets).where(eq(workoutSets.workoutExerciseId, workoutExerciseId));
}

async function workoutExerciseRow(id: string) {
  const [row] = await db.select().from(workoutExercises).where(eq(workoutExercises.id, id));
  return row;
}

async function routineExerciseRow(id: string) {
  const [row] = await db.select().from(routineExercises).where(eq(routineExercises.id, id));
  return row;
}

async function workoutPositions(workoutId: string) {
  const rows = await db
    .select({ id: workoutExercises.id, position: workoutExercises.position })
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(asc(workoutExercises.position));
  return rows;
}

async function routinePositions(routineId: string) {
  const rows = await db
    .select({ id: routineExercises.id, position: routineExercises.position })
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.position));
  return rows;
}

async function reorderWorkout(
  userId: string,
  workoutId: string,
  items: { id: string; position: number }[],
) {
  return callAs(userId, `/workouts/${workoutId}/exercises/reorder`, {
    method: "PATCH",
    body: { items },
  });
}

async function reorderRoutine(
  userId: string,
  routineId: string,
  items: { id: string; position: number }[],
) {
  return callAs(userId, `/routines/${routineId}/exercises/reorder`, {
    method: "PATCH",
    body: { items },
  });
}

async function deleteWorkoutExercise(userId: string, workoutId: string, exerciseId: string) {
  const response = await callAs(userId, `/workouts/${workoutId}/exercises/${exerciseId}`, {
    method: "DELETE",
  });
  expect(response.status).toBe(200);
}

async function deleteRoutineExercise(userId: string, routineId: string, exerciseId: string) {
  const response = await callAs(userId, `/routines/${routineId}/exercises/${exerciseId}`, {
    method: "DELETE",
  });
  expect(response.status).toBe(200);
}

describe("temporary position allocation", () => {
  it("avoids existing and requested positions without leaving integer range", () => {
    const reserved = [MAX_INTEGER - 1, MAX_INTEGER];
    const temporary = temporaryPositions(reserved, [MAX_INTEGER - 1, MAX_INTEGER]);

    expect(temporary).toHaveLength(2);
    expect(new Set(temporary).size).toBe(2);
    for (const position of temporary) {
      expect(position).toBeGreaterThanOrEqual(-2_147_483_648);
      expect(position).toBeLessThanOrEqual(MAX_INTEGER);
      expect(reserved).not.toContain(position);
    }
  });
});

describeApi("workout and routine ordering", () => {
  beforeEach(reset);

  describe("A. set numbering", () => {
    it("numbers three appended sets 1, 2, 3", async () => {
      const user = await makeUser("set-normal");
      const workout = await createWorkout(user.id, "Workout");
      const exercise = await addWorkoutExercise(user.id, workout.id, "Squat", 0);

      for (let index = 0; index < 3; index++) await addWorkoutSet(user.id, workout.id, exercise.id);

      expect(await setNumbers(exercise.id)).toEqual([1, 2, 3]);
    });

    it("uses max + 1 after deleting a middle set", async () => {
      const user = await makeUser("set-middle");
      const workout = await createWorkout(user.id, "Workout");
      const exercise = await addWorkoutExercise(user.id, workout.id, "Squat", 0);
      const sets = [];
      for (let index = 0; index < 3; index++) {
        sets.push(await addWorkoutSet(user.id, workout.id, exercise.id));
      }

      const deleted = await callAs(user.id, `/workouts/${workout.id}/sets/${sets[1].id}`, {
        method: "DELETE",
      });
      expect(deleted.status).toBe(200);
      await addWorkoutSet(user.id, workout.id, exercise.id);

      expect(await setNumbers(exercise.id)).toEqual([1, 3, 4]);
    });

    it("does not collide after deleting the highest set number", async () => {
      const user = await makeUser("set-highest");
      const workout = await createWorkout(user.id, "Workout");
      const exercise = await addWorkoutExercise(user.id, workout.id, "Squat", 0);
      const sets = [];
      for (let index = 0; index < 3; index++) {
        sets.push(await addWorkoutSet(user.id, workout.id, exercise.id));
      }

      const deleted = await callAs(user.id, `/workouts/${workout.id}/sets/${sets[2].id}`, {
        method: "DELETE",
      });
      expect(deleted.status).toBe(200);
      await addWorkoutSet(user.id, workout.id, exercise.id);

      expect(await setNumbers(exercise.id)).toEqual([1, 2, 3]);
    });

    it("assigns set number 1 to the first set on an empty exercise", async () => {
      const user = await makeUser("set-empty");
      const workout = await createWorkout(user.id, "Workout");
      const exercise = await addWorkoutExercise(user.id, workout.id, "Squat", 0);

      const set = await addWorkoutSet(user.id, workout.id, exercise.id);

      expect((await workoutSetRow(set.id)).setNumber).toBe(1);
    });

    it("allocates unique set numbers for concurrent appends", async () => {
      const user = await makeUser("set-concurrent");
      const workout = await createWorkout(user.id, "Workout");
      const exercise = await addWorkoutExercise(user.id, workout.id, "Squat", 0);

      const responses = await Promise.all(
        Array.from({ length: 6 }, () => addSetRequest(user.id, workout.id, exercise.id)),
      );

      expect(responses.map((response) => response.status)).toEqual(Array(6).fill(201));
      const numbers = await setNumbers(exercise.id);
      expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
      expect(new Set(numbers).size).toBe(numbers.length);
    });
  });

  describe("B. workout exercise positions", () => {
    it("appends three exercises at 0, 1, 2", async () => {
      const user = await makeUser("we-normal");
      const workout = await createWorkout(user.id, "Workout");

      await addWorkoutExercise(user.id, workout.id, "Squat");
      await addWorkoutExercise(user.id, workout.id, "Bench");
      await addWorkoutExercise(user.id, workout.id, "Row");

      expect((await workoutPositions(workout.id)).map((row) => row.position)).toEqual([0, 1, 2]);
    });

    it("uses max + 1 after deleting a middle exercise", async () => {
      const user = await makeUser("we-middle");
      const workout = await createWorkout(user.id, "Workout");
      const first = await addWorkoutExercise(user.id, workout.id, "Squat");
      const middle = await addWorkoutExercise(user.id, workout.id, "Bench");
      await addWorkoutExercise(user.id, workout.id, "Row");

      await deleteWorkoutExercise(user.id, workout.id, middle.id);
      await addWorkoutExercise(user.id, workout.id, "Press");

      const rows = await workoutPositions(workout.id);
      expect(rows.map((row) => row.position)).toEqual([0, 2, 3]);
      expect(rows.map((row) => row.id)).not.toContain(middle.id);
      expect((await workoutExerciseRow(first.id)).position).toBe(0);
    });

    it("appends to an empty workout at position 0", async () => {
      const user = await makeUser("we-empty");
      const workout = await createWorkout(user.id, "Workout");

      const exercise = await addWorkoutExercise(user.id, workout.id, "Squat");

      expect((await workoutExerciseRow(exercise.id)).position).toBe(0);
    });

    it("allocates unique deterministic positions for concurrent appends", async () => {
      const user = await makeUser("we-concurrent");
      const workout = await createWorkout(user.id, "Workout");

      const responses = await Promise.all(
        Array.from({ length: 6 }, (_, index) =>
          addExerciseRequest(user.id, workout.id, `Exercise ${index}`),
        ),
      );

      expect(responses.map((response) => response.status)).toEqual(Array(6).fill(201));
      const rows = await workoutPositions(workout.id);
      expect(rows.map((row) => row.position)).toEqual([0, 1, 2, 3, 4, 5]);
      expect(new Set(rows.map((row) => row.position)).size).toBe(rows.length);
    });
  });

  describe("C. routine exercise positions", () => {
    it("appends three exercises at 0, 1, 2", async () => {
      const user = await makeUser("re-normal");
      const routine = await createRoutine(user.id, "Routine");

      await addRoutineExerciseForReal(user.id, routine.id, "Squat");
      await addRoutineExerciseForReal(user.id, routine.id, "Bench");
      await addRoutineExerciseForReal(user.id, routine.id, "Row");

      expect((await routinePositions(routine.id)).map((row) => row.position)).toEqual([0, 1, 2]);
    });

    it("uses max + 1 after deleting a middle exercise", async () => {
      const user = await makeUser("re-middle");
      const routine = await createRoutine(user.id, "Routine");
      await addRoutineExerciseForReal(user.id, routine.id, "Squat");
      const middle = await addRoutineExerciseForReal(user.id, routine.id, "Bench");
      await addRoutineExerciseForReal(user.id, routine.id, "Row");

      await deleteRoutineExercise(user.id, routine.id, middle.id);
      await addRoutineExerciseForReal(user.id, routine.id, "Press");

      expect((await routinePositions(routine.id)).map((row) => row.position)).toEqual([0, 2, 3]);
    });

    it("appends to an empty routine at position 0", async () => {
      const user = await makeUser("re-empty");
      const routine = await createRoutine(user.id, "Routine");

      const exercise = await addRoutineExerciseForReal(user.id, routine.id, "Squat");

      expect((await routineExerciseRow(exercise.id)).position).toBe(0);
    });

    it("allocates unique positions for concurrent appends", async () => {
      const user = await makeUser("re-concurrent");
      const routine = await createRoutine(user.id, "Routine");

      const responses = await Promise.all(
        Array.from({ length: 6 }, (_, index) =>
          addRoutineExerciseRequest(user.id, routine.id, `Exercise ${index}`),
        ),
      );

      expect(responses.map((response) => response.status)).toEqual(Array(6).fill(201));
      const rows = await routinePositions(routine.id);
      expect(rows.map((row) => row.position)).toEqual([0, 1, 2, 3, 4, 5]);
      expect(new Set(rows.map((row) => row.position)).size).toBe(rows.length);
    });
  });

  describe("D. workout reorder", () => {
    it("swaps two positions", async () => {
      const user = await makeUser("we-swap");
      const workout = await createWorkout(user.id, "Workout");
      const first = await addWorkoutExercise(user.id, workout.id, "Squat", 0);
      const second = await addWorkoutExercise(user.id, workout.id, "Bench", 1);

      const response = await reorderWorkout(user.id, workout.id, [
        { id: first.id, position: 1 },
        { id: second.id, position: 0 },
      ]);

      expect(response.status).toBe(200);
      expect((await workoutExerciseRow(first.id)).position).toBe(1);
      expect((await workoutExerciseRow(second.id)).position).toBe(0);
    });

    it("reverses three positions", async () => {
      const user = await makeUser("we-reverse");
      const workout = await createWorkout(user.id, "Workout");
      const first = await addWorkoutExercise(user.id, workout.id, "Squat");
      const second = await addWorkoutExercise(user.id, workout.id, "Bench");
      const third = await addWorkoutExercise(user.id, workout.id, "Row");

      const response = await reorderWorkout(user.id, workout.id, [
        { id: first.id, position: 2 },
        { id: second.id, position: 1 },
        { id: third.id, position: 0 },
      ]);

      expect(response.status).toBe(200);
      expect((await workoutPositions(workout.id)).map((row) => row.id)).toEqual([
        third.id,
        second.id,
        first.id,
      ]);
    });

    it("preserves a larger requested order with no temporary positions left", async () => {
      const user = await makeUser("we-large");
      const workout = await createWorkout(user.id, "Workout");
      const exercises = [];
      for (let index = 0; index < 5; index++) {
        exercises.push(await addWorkoutExercise(user.id, workout.id, `Exercise ${index}`));
      }
      const requested = [40, 30, 20, 10, 0];

      const response = await reorderWorkout(
        user.id,
        workout.id,
        exercises.map((exercise, index) => ({ id: exercise.id, position: requested[index] })),
      );

      expect(response.status).toBe(200);
      const rows = await workoutPositions(workout.id);
      expect(rows.map((row) => row.position)).toEqual([0, 10, 20, 30, 40]);
      expect(rows.map((row) => row.position)).not.toContain(1);
      expect(rows.map((row) => row.position)).not.toContain(2);
      expect(rows.map((row) => row.position)).not.toContain(3);
      expect(rows.map((row) => row.position)).not.toContain(4);
    });

    it("rejects duplicate IDs without partial writes", async () => {
      const user = await makeUser("we-duplicate");
      const workout = await createWorkout(user.id, "Workout");
      const first = await addWorkoutExercise(user.id, workout.id, "Squat", 0);
      const second = await addWorkoutExercise(user.id, workout.id, "Bench", 1);
      const before = await workoutPositions(workout.id);

      const response = await reorderWorkout(user.id, workout.id, [
        { id: first.id, position: 10 },
        { id: first.id, position: 11 },
      ]);

      expect(response.status).toBe(404);
      expect(await workoutPositions(workout.id)).toEqual(before);
      expect((await workoutExerciseRow(second.id)).position).toBe(1);
    });

    it("rejects unknown IDs without partial writes", async () => {
      const user = await makeUser("we-unknown");
      const workout = await createWorkout(user.id, "Workout");
      const first = await addWorkoutExercise(user.id, workout.id, "Squat", 0);
      const before = await workoutPositions(workout.id);

      const response = await reorderWorkout(user.id, workout.id, [
        { id: first.id, position: 10 },
        { id: UNKNOWN_ID, position: 11 },
      ]);

      expect(response.status).toBe(404);
      expect(await workoutPositions(workout.id)).toEqual(before);
    });

    it("rejects foreign and sibling-parent IDs without altering victim data", async () => {
      const victim = await makeUser("we-foreign-victim");
      const attacker = await makeUser("we-foreign-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Squat", 0);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker");
      const ownExercise = await addWorkoutExercise(attacker.id, attackerWorkout.id, "Bench", 0);
      const siblingWorkout = await createWorkout(attacker.id, "Sibling");
      const siblingExercise = await addWorkoutExercise(attacker.id, siblingWorkout.id, "Row", 0);
      const beforeVictim = await workoutExerciseRow(victimExercise.id);
      const beforeSibling = await workoutExerciseRow(siblingExercise.id);

      const foreign = await reorderWorkout(attacker.id, attackerWorkout.id, [
        { id: ownExercise.id, position: 10 },
        { id: victimExercise.id, position: 11 },
      ]);
      const sibling = await reorderWorkout(attacker.id, attackerWorkout.id, [
        { id: ownExercise.id, position: 10 },
        { id: siblingExercise.id, position: 11 },
      ]);

      expect(foreign.status).toBe(404);
      expect(sibling.status).toBe(404);
      expect(await workoutExerciseRow(victimExercise.id)).toEqual(beforeVictim);
      expect(await workoutExerciseRow(siblingExercise.id)).toEqual(beforeSibling);
      expect((await workoutExerciseRow(ownExercise.id)).position).toBe(0);
    });

    it("rolls back all intermediate writes when final assignment conflicts", async () => {
      const user = await makeUser("we-rollback");
      const workout = await createWorkout(user.id, "Workout");
      const first = await addWorkoutExercise(user.id, workout.id, "Squat");
      const second = await addWorkoutExercise(user.id, workout.id, "Bench");
      const third = await addWorkoutExercise(user.id, workout.id, "Row");
      const before = await workoutPositions(workout.id);

      const response = await reorderWorkout(user.id, workout.id, [
        { id: first.id, position: 2 },
        { id: second.id, position: 3 },
      ]);

      expect(response.status).toBe(409);
      expect(await response.clone().json()).toEqual({ error: "Already exists" });
      expect(await workoutPositions(workout.id)).toEqual(before);
      expect((await workoutExerciseRow(third.id)).position).toBe(2);
    });
  });

  describe("E. routine reorder", () => {
    it("swaps two positions", async () => {
      const user = await makeUser("re-swap");
      const routine = await createRoutine(user.id, "Routine");
      const first = await addRoutineExerciseForReal(user.id, routine.id, "Squat", 0);
      const second = await addRoutineExerciseForReal(user.id, routine.id, "Bench", 1);

      const response = await reorderRoutine(user.id, routine.id, [
        { id: first.id, position: 1 },
        { id: second.id, position: 0 },
      ]);

      expect(response.status).toBe(200);
      expect((await routineExerciseRow(first.id)).position).toBe(1);
      expect((await routineExerciseRow(second.id)).position).toBe(0);
    });

    it("reverses three positions", async () => {
      const user = await makeUser("re-reverse");
      const routine = await createRoutine(user.id, "Routine");
      const first = await addRoutineExerciseForReal(user.id, routine.id, "Squat");
      const second = await addRoutineExerciseForReal(user.id, routine.id, "Bench");
      const third = await addRoutineExerciseForReal(user.id, routine.id, "Row");

      const response = await reorderRoutine(user.id, routine.id, [
        { id: first.id, position: 2 },
        { id: second.id, position: 1 },
        { id: third.id, position: 0 },
      ]);

      expect(response.status).toBe(200);
      expect((await routinePositions(routine.id)).map((row) => row.id)).toEqual([
        third.id,
        second.id,
        first.id,
      ]);
    });

    it("preserves a larger requested order with no temporary positions left", async () => {
      const user = await makeUser("re-large");
      const routine = await createRoutine(user.id, "Routine");
      const exercises = [];
      for (let index = 0; index < 5; index++) {
        exercises.push(await addRoutineExerciseForReal(user.id, routine.id, `Exercise ${index}`));
      }
      const requested = [40, 30, 20, 10, 0];

      const response = await reorderRoutine(
        user.id,
        routine.id,
        exercises.map((exercise, index) => ({ id: exercise.id, position: requested[index] })),
      );

      expect(response.status).toBe(200);
      const rows = await routinePositions(routine.id);
      expect(rows.map((row) => row.position)).toEqual([0, 10, 20, 30, 40]);
      expect(rows.map((row) => row.position)).not.toContain(1);
      expect(rows.map((row) => row.position)).not.toContain(2);
      expect(rows.map((row) => row.position)).not.toContain(3);
      expect(rows.map((row) => row.position)).not.toContain(4);
    });

    it("rejects duplicate IDs without partial writes", async () => {
      const user = await makeUser("re-duplicate");
      const routine = await createRoutine(user.id, "Routine");
      const first = await addRoutineExerciseForReal(user.id, routine.id, "Squat", 0);
      const before = await routinePositions(routine.id);

      const response = await reorderRoutine(user.id, routine.id, [
        { id: first.id, position: 10 },
        { id: first.id, position: 11 },
      ]);

      expect(response.status).toBe(404);
      expect(await routinePositions(routine.id)).toEqual(before);
    });

    it("rejects unknown IDs without partial writes", async () => {
      const user = await makeUser("re-unknown");
      const routine = await createRoutine(user.id, "Routine");
      const first = await addRoutineExerciseForReal(user.id, routine.id, "Squat", 0);
      const before = await routinePositions(routine.id);

      const response = await reorderRoutine(user.id, routine.id, [
        { id: first.id, position: 10 },
        { id: UNKNOWN_ID, position: 11 },
      ]);

      expect(response.status).toBe(404);
      expect(await routinePositions(routine.id)).toEqual(before);
    });

    it("rejects foreign and sibling-parent IDs without altering victim data", async () => {
      const victim = await makeUser("re-foreign-victim");
      const attacker = await makeUser("re-foreign-attacker");
      const victimRoutine = await createRoutine(victim.id, "Victim");
      const victimExercise = await addRoutineExerciseForReal(victim.id, victimRoutine.id, "Squat", 0);
      const attackerRoutine = await createRoutine(attacker.id, "Attacker");
      const ownExercise = await addRoutineExerciseForReal(attacker.id, attackerRoutine.id, "Bench", 0);
      const siblingRoutine = await createRoutine(attacker.id, "Sibling");
      const siblingExercise = await addRoutineExerciseForReal(attacker.id, siblingRoutine.id, "Row", 0);
      const beforeVictim = await routineExerciseRow(victimExercise.id);
      const beforeSibling = await routineExerciseRow(siblingExercise.id);

      const foreign = await reorderRoutine(attacker.id, attackerRoutine.id, [
        { id: ownExercise.id, position: 10 },
        { id: victimExercise.id, position: 11 },
      ]);
      const sibling = await reorderRoutine(attacker.id, attackerRoutine.id, [
        { id: ownExercise.id, position: 10 },
        { id: siblingExercise.id, position: 11 },
      ]);

      expect(foreign.status).toBe(404);
      expect(sibling.status).toBe(404);
      expect(await routineExerciseRow(victimExercise.id)).toEqual(beforeVictim);
      expect(await routineExerciseRow(siblingExercise.id)).toEqual(beforeSibling);
      expect((await routineExerciseRow(ownExercise.id)).position).toBe(0);
    });

    it("rolls back all intermediate writes when final assignment conflicts", async () => {
      const user = await makeUser("re-rollback");
      const routine = await createRoutine(user.id, "Routine");
      const first = await addRoutineExerciseForReal(user.id, routine.id, "Squat");
      const second = await addRoutineExerciseForReal(user.id, routine.id, "Bench");
      const third = await addRoutineExerciseForReal(user.id, routine.id, "Row");
      const before = await routinePositions(routine.id);

      const response = await reorderRoutine(user.id, routine.id, [
        { id: first.id, position: 2 },
        { id: second.id, position: 3 },
      ]);

      expect(response.status).toBe(409);
      expect(await response.clone().json()).toEqual({ error: "Already exists" });
      expect(await routinePositions(routine.id)).toEqual(before);
      expect((await routineExerciseRow(third.id)).position).toBe(2);
    });
  });

  describe("F. authorization regression", () => {
    it("does not let a user append sets to another user's workout exercise", async () => {
      const victim = await makeUser("authz-set-victim");
      const attacker = await makeUser("authz-set-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Squat", 0);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker");
      const before = await setRows(victimExercise.id);

      const response = await callAs(attacker.id, `/workouts/${attackerWorkout.id}/sets`, {
        method: "POST",
        body: { workoutExerciseId: victimExercise.id },
      });

      expect(response.status).toBe(404);
      expect(await response.clone().json()).toEqual({ error: "Workout exercise not found" });
      expect(await setRows(victimExercise.id)).toEqual(before);
    });

    it("does not let a user reorder another user's workout or routine exercises", async () => {
      const victim = await makeUser("authz-reorder-victim");
      const attacker = await makeUser("authz-reorder-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Squat", 0);
      const victimRoutine = await createRoutine(victim.id, "Victim routine");
      const victimRoutineExercise = await addRoutineExerciseForReal(
        victim.id,
        victimRoutine.id,
        "Bench",
        0,
      );
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const attackerRoutine = await createRoutine(attacker.id, "Attacker routine");
      const beforeWorkout = await workoutExerciseRow(victimExercise.id);
      const beforeRoutine = await routineExerciseRow(victimRoutineExercise.id);

      const workoutResponse = await reorderWorkout(attacker.id, attackerWorkout.id, [
        { id: victimExercise.id, position: 99 },
      ]);
      const routineResponse = await reorderRoutine(attacker.id, attackerRoutine.id, [
        { id: victimRoutineExercise.id, position: 99 },
      ]);

      expect(workoutResponse.status).toBe(404);
      expect(routineResponse.status).toBe(404);
      expect(await workoutExerciseRow(victimExercise.id)).toEqual(beforeWorkout);
      expect(await routineExerciseRow(victimRoutineExercise.id)).toEqual(beforeRoutine);
    });
  });
});

async function workoutSetRow(id: string) {
  const [row] = await db.select().from(workoutSets).where(eq(workoutSets.id, id));
  return row;
}

async function addSetRequest(userId: string, workoutId: string, workoutExerciseId: string) {
  const token = await createSession(userId);
  return app.request(`/api/v1/workouts/${workoutId}/sets`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ workoutExerciseId }),
  });
}

async function addExerciseRequest(userId: string, workoutId: string, exerciseName: string) {
  const token = await createSession(userId);
  return app.request(`/api/v1/workouts/${workoutId}/exercises`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ exerciseName }),
  });
}

async function addRoutineExerciseRequest(userId: string, routineId: string, exerciseName: string) {
  const token = await createSession(userId);
  return app.request(`/api/v1/routines/${routineId}/exercises`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ exerciseName }),
  });
}
