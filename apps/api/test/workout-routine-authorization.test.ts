import { beforeEach, describe, expect, it } from "bun:test";
import {
  routines,
  routineExercises,
  users,
  workouts,
  workoutExercises,
  workoutSets,
} from "@fitpal/database";
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { app } from "../src/app";
import { createSession } from "../src/services/auth";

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
    .values({ email: `${tag}@authz.test`, name: tag, emailVerified: true })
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
  const response = await callAs(userId, "/workouts", {
    method: "POST",
    body: { name },
  });
  expect(response.status).toBe(201);
  return (await json(response)).workout as { id: string };
}

async function addWorkoutExercise(
  userId: string,
  workoutId: string,
  exerciseName: string,
  position: number,
) {
  const response = await callAs(userId, `/workouts/${workoutId}/exercises`, {
    method: "POST",
    body: { exerciseName, position },
  });
  expect(response.status).toBe(201);
  return (await json(response)).exercise as { id: string };
}

async function addWorkoutSet(
  userId: string,
  workoutId: string,
  workoutExerciseId: string,
  reps: number,
) {
  const response = await callAs(userId, `/workouts/${workoutId}/sets`, {
    method: "POST",
    body: { workoutExerciseId, reps },
  });
  expect(response.status).toBe(201);
  return (await json(response)).set as { id: string };
}

async function createRoutine(userId: string, name: string) {
  const response = await callAs(userId, "/routines", {
    method: "POST",
    body: { name },
  });
  expect(response.status).toBe(201);
  return (await json(response)).routine as { id: string };
}

async function addRoutineExercise(
  userId: string,
  routineId: string,
  exerciseName: string,
  position: number,
) {
  const response = await callAs(userId, `/routines/${routineId}/exercises`, {
    method: "POST",
    body: { exerciseName, position },
  });
  expect(response.status).toBe(201);
  return (await json(response)).exercise as { id: string };
}

async function workoutExerciseRow(id: string) {
  const [row] = await db.select().from(workoutExercises).where(eq(workoutExercises.id, id));
  return row;
}

async function workoutSetRow(id: string) {
  const [row] = await db.select().from(workoutSets).where(eq(workoutSets.id, id));
  return row;
}

async function routineExerciseRow(id: string) {
  const [row] = await db.select().from(routineExercises).where(eq(routineExercises.id, id));
  return row;
}

async function expectSafeNotFound(response: Response, entity: string) {
  expect(response.status).toBe(404);
  expect(await response.clone().json()).toEqual({ error: `${entity} not found` });
}

describeApi("workout and routine authorization", () => {
  beforeEach(reset);

  describe("workout child authorization", () => {
    it("lets the owner delete their own workout exercise", async () => {
      const owner = await makeUser("workout-delete-owner");
      const workout = await createWorkout(owner.id, "Owner workout");
      const exercise = await addWorkoutExercise(owner.id, workout.id, "Squat", 0);

      const response = await callAs(
        owner.id,
        `/workouts/${workout.id}/exercises/${exercise.id}`,
        { method: "DELETE" },
      );

      expect(response.status).toBe(200);
      expect(await workoutExerciseRow(exercise.id)).toBeUndefined();
    });

    it("prevents another user from deleting a foreign workout exercise under their own workout", async () => {
      const victim = await makeUser("workout-delete-victim");
      const attacker = await makeUser("workout-delete-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Deadlift", 0);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const before = await workoutExerciseRow(victimExercise.id);

      const response = await callAs(
        attacker.id,
        `/workouts/${attackerWorkout.id}/exercises/${victimExercise.id}`,
        { method: "DELETE" },
      );

      await expectSafeNotFound(response, "Workout exercise");
      expect(await workoutExerciseRow(victimExercise.id)).toEqual(before);
    });

    it("returns identical 404s for unknown, foreign, and sibling-parent workout exercises", async () => {
      const victim = await makeUser("workout-404-victim");
      const attacker = await makeUser("workout-404-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Deadlift", 0);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const siblingExercise = await addWorkoutExercise(attacker.id, attackerWorkout.id, "Curl", 0);
      const siblingWorkout = await createWorkout(attacker.id, "Sibling workout");
      const beforeVictim = await workoutExerciseRow(victimExercise.id);
      const beforeSibling = await workoutExerciseRow(siblingExercise.id);

      const cases = [
        [attackerWorkout.id, UNKNOWN_ID],
        [attackerWorkout.id, victimExercise.id],
        [siblingWorkout.id, siblingExercise.id],
      ];
      for (const [workoutId, exerciseId] of cases) {
        const response = await callAs(attacker.id, `/workouts/${workoutId}/exercises/${exerciseId}`, {
          method: "DELETE",
        });
        await expectSafeNotFound(response, "Workout exercise");
      }

      expect(await workoutExerciseRow(victimExercise.id)).toEqual(beforeVictim);
      expect(await workoutExerciseRow(siblingExercise.id)).toEqual(beforeSibling);
    });

    it("prevents another user from reordering foreign workout exercises", async () => {
      const victim = await makeUser("workout-reorder-victim");
      const attacker = await makeUser("workout-reorder-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Bench", 0);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const before = await workoutExerciseRow(victimExercise.id);

      const response = await callAs(
        attacker.id,
        `/workouts/${attackerWorkout.id}/exercises/reorder`,
        { method: "PATCH", body: { items: [{ id: victimExercise.id, position: 99 }] } },
      );

      await expectSafeNotFound(response, "Workout exercise");
      expect(await workoutExerciseRow(victimExercise.id)).toEqual(before);
    });

    it("rejects the entire reorder when any submitted workout exercise ID is foreign or invalid", async () => {
      const victim = await makeUser("workout-mixed-victim");
      const attacker = await makeUser("workout-mixed-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Row", 0);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const attackerExercise = await addWorkoutExercise(attacker.id, attackerWorkout.id, "Curl", 0);
      const beforeVictim = await workoutExerciseRow(victimExercise.id);
      const beforeAttacker = await workoutExerciseRow(attackerExercise.id);

      const foreign = await callAs(
        attacker.id,
        `/workouts/${attackerWorkout.id}/exercises/reorder`,
        {
          method: "PATCH",
          body: {
            items: [
              { id: attackerExercise.id, position: 10 },
              { id: victimExercise.id, position: 11 },
            ],
          },
        },
      );
      await expectSafeNotFound(foreign, "Workout exercise");

      const invalid = await callAs(
        attacker.id,
        `/workouts/${attackerWorkout.id}/exercises/reorder`,
        { method: "PATCH", body: { items: [{ id: UNKNOWN_ID, position: 10 }] } },
      );
      await expectSafeNotFound(invalid, "Workout exercise");

      expect(await workoutExerciseRow(victimExercise.id)).toEqual(beforeVictim);
      expect(await workoutExerciseRow(attackerExercise.id)).toEqual(beforeAttacker);
    });

    it("lets the owner reorder their own workout exercises", async () => {
      const owner = await makeUser("workout-reorder-owner");
      const workout = await createWorkout(owner.id, "Owner workout");
      const first = await addWorkoutExercise(owner.id, workout.id, "Squat", 0);
      const second = await addWorkoutExercise(owner.id, workout.id, "Bench", 1);

      const response = await callAs(
        owner.id,
        `/workouts/${workout.id}/exercises/reorder`,
        {
          method: "PATCH",
          body: {
            items: [
              { id: first.id, position: 10 },
              { id: second.id, position: 11 },
            ],
          },
        },
      );

      expect(response.status).toBe(200);
      expect((await workoutExerciseRow(first.id))?.position).toBe(10);
      expect((await workoutExerciseRow(second.id))?.position).toBe(11);
    });

    it("lets the owner add, update, and delete a set on their own workout exercise", async () => {
      const owner = await makeUser("set-owner");
      const workout = await createWorkout(owner.id, "Owner workout");
      const exercise = await addWorkoutExercise(owner.id, workout.id, "Press", 0);

      const set = await addWorkoutSet(owner.id, workout.id, exercise.id, 8);
      expect((await workoutSetRow(set.id))?.reps).toBe(8);

      const updated = await callAs(owner.id, `/workouts/${workout.id}/sets/${set.id}`, {
        method: "PATCH",
        body: { reps: 12 },
      });
      expect(updated.status).toBe(200);
      expect((await workoutSetRow(set.id))?.reps).toBe(12);

      const removed = await callAs(owner.id, `/workouts/${workout.id}/sets/${set.id}`, {
        method: "DELETE",
      });
      expect(removed.status).toBe(200);
      expect(await workoutSetRow(set.id)).toBeUndefined();
    });

    it("prevents another user from adding a set to a foreign workout exercise", async () => {
      const victim = await makeUser("set-add-victim");
      const attacker = await makeUser("set-add-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Press", 0);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const beforeCount = (await db.select().from(workoutSets)).length;

      const response = await callAs(attacker.id, `/workouts/${attackerWorkout.id}/sets`, {
        method: "POST",
        body: { workoutExerciseId: victimExercise.id, reps: 99 },
      });

      await expectSafeNotFound(response, "Workout exercise");
      expect((await db.select().from(workoutSets)).length).toBe(beforeCount);
    });

    it("prevents another user from updating a foreign workout set under their own workout", async () => {
      const victim = await makeUser("set-update-victim");
      const attacker = await makeUser("set-update-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Squat", 0);
      const victimSet = await addWorkoutSet(victim.id, victimWorkout.id, victimExercise.id, 5);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const before = await workoutSetRow(victimSet.id);

      const response = await callAs(
        attacker.id,
        `/workouts/${attackerWorkout.id}/sets/${victimSet.id}`,
        { method: "PATCH", body: { reps: 99 } },
      );

      await expectSafeNotFound(response, "Workout set");
      expect(await workoutSetRow(victimSet.id)).toEqual(before);
    });

    it("prevents another user from deleting a foreign workout set under their own workout", async () => {
      const victim = await makeUser("set-delete-victim");
      const attacker = await makeUser("set-delete-attacker");
      const victimWorkout = await createWorkout(victim.id, "Victim workout");
      const victimExercise = await addWorkoutExercise(victim.id, victimWorkout.id, "Squat", 0);
      const victimSet = await addWorkoutSet(victim.id, victimWorkout.id, victimExercise.id, 5);
      const attackerWorkout = await createWorkout(attacker.id, "Attacker workout");
      const before = await workoutSetRow(victimSet.id);

      const response = await callAs(
        attacker.id,
        `/workouts/${attackerWorkout.id}/sets/${victimSet.id}`,
        { method: "DELETE" },
      );

      await expectSafeNotFound(response, "Workout set");
      expect(await workoutSetRow(victimSet.id)).toEqual(before);
    });
  });

  describe("routine child authorization", () => {
    it("lets the owner delete their own routine exercise", async () => {
      const owner = await makeUser("routine-delete-owner");
      const routine = await createRoutine(owner.id, "Owner routine");
      const exercise = await addRoutineExercise(owner.id, routine.id, "Squat", 0);

      const response = await callAs(
        owner.id,
        `/routines/${routine.id}/exercises/${exercise.id}`,
        { method: "DELETE" },
      );

      expect(response.status).toBe(200);
      expect(await routineExerciseRow(exercise.id)).toBeUndefined();
    });

    it("prevents another user from deleting a foreign routine exercise", async () => {
      const victim = await makeUser("routine-delete-victim");
      const attacker = await makeUser("routine-delete-attacker");
      const victimRoutine = await createRoutine(victim.id, "Victim routine");
      const victimExercise = await addRoutineExercise(victim.id, victimRoutine.id, "Squat", 0);
      const attackerRoutine = await createRoutine(attacker.id, "Attacker routine");
      const before = await routineExerciseRow(victimExercise.id);

      const response = await callAs(
        attacker.id,
        `/routines/${attackerRoutine.id}/exercises/${victimExercise.id}`,
        { method: "DELETE" },
      );

      await expectSafeNotFound(response, "Routine exercise");
      expect(await routineExerciseRow(victimExercise.id)).toEqual(before);
    });

    it("returns identical 404s for unknown, foreign, and sibling-parent routine exercises", async () => {
      const victim = await makeUser("routine-404-victim");
      const attacker = await makeUser("routine-404-attacker");
      const victimRoutine = await createRoutine(victim.id, "Victim routine");
      const victimExercise = await addRoutineExercise(victim.id, victimRoutine.id, "Squat", 0);
      const attackerRoutine = await createRoutine(attacker.id, "Attacker routine");
      const siblingExercise = await addRoutineExercise(attacker.id, attackerRoutine.id, "Curl", 0);
      const siblingRoutine = await createRoutine(attacker.id, "Sibling routine");
      const beforeVictim = await routineExerciseRow(victimExercise.id);
      const beforeSibling = await routineExerciseRow(siblingExercise.id);

      const cases = [
        [attackerRoutine.id, UNKNOWN_ID],
        [attackerRoutine.id, victimExercise.id],
        [siblingRoutine.id, siblingExercise.id],
      ];
      for (const [routineId, exerciseId] of cases) {
        const response = await callAs(attacker.id, `/routines/${routineId}/exercises/${exerciseId}`, {
          method: "DELETE",
        });
        await expectSafeNotFound(response, "Routine exercise");
      }

      expect(await routineExerciseRow(victimExercise.id)).toEqual(beforeVictim);
      expect(await routineExerciseRow(siblingExercise.id)).toEqual(beforeSibling);
    });

    it("prevents another user from reordering foreign routine exercises", async () => {
      const victim = await makeUser("routine-reorder-victim");
      const attacker = await makeUser("routine-reorder-attacker");
      const victimRoutine = await createRoutine(victim.id, "Victim routine");
      const victimExercise = await addRoutineExercise(victim.id, victimRoutine.id, "Bench", 0);
      const attackerRoutine = await createRoutine(attacker.id, "Attacker routine");
      const before = await routineExerciseRow(victimExercise.id);

      const response = await callAs(
        attacker.id,
        `/routines/${attackerRoutine.id}/exercises/reorder`,
        { method: "PATCH", body: { items: [{ id: victimExercise.id, position: 99 }] } },
      );

      await expectSafeNotFound(response, "Routine exercise");
      expect(await routineExerciseRow(victimExercise.id)).toEqual(before);
    });

    it("rejects mixed valid and foreign routine reorder IDs without partial modification", async () => {
      const victim = await makeUser("routine-mixed-victim");
      const attacker = await makeUser("routine-mixed-attacker");
      const victimRoutine = await createRoutine(victim.id, "Victim routine");
      const victimExercise = await addRoutineExercise(victim.id, victimRoutine.id, "Row", 0);
      const attackerRoutine = await createRoutine(attacker.id, "Attacker routine");
      const attackerExercise = await addRoutineExercise(attacker.id, attackerRoutine.id, "Curl", 0);
      const beforeVictim = await routineExerciseRow(victimExercise.id);
      const beforeAttacker = await routineExerciseRow(attackerExercise.id);

      const response = await callAs(
        attacker.id,
        `/routines/${attackerRoutine.id}/exercises/reorder`,
        {
          method: "PATCH",
          body: {
            items: [
              { id: attackerExercise.id, position: 10 },
              { id: victimExercise.id, position: 11 },
            ],
          },
        },
      );

      await expectSafeNotFound(response, "Routine exercise");
      expect(await routineExerciseRow(victimExercise.id)).toEqual(beforeVictim);
      expect(await routineExerciseRow(attackerExercise.id)).toEqual(beforeAttacker);
    });

    it("lets the owner reorder their own routine exercises", async () => {
      const owner = await makeUser("routine-reorder-owner");
      const routine = await createRoutine(owner.id, "Owner routine");
      const first = await addRoutineExercise(owner.id, routine.id, "Squat", 0);
      const second = await addRoutineExercise(owner.id, routine.id, "Bench", 1);

      const response = await callAs(
        owner.id,
        `/routines/${routine.id}/exercises/reorder`,
        {
          method: "PATCH",
          body: {
            items: [
              { id: first.id, position: 10 },
              { id: second.id, position: 11 },
            ],
          },
        },
      );

      expect(response.status).toBe(200);
      expect((await routineExerciseRow(first.id))?.position).toBe(10);
      expect((await routineExerciseRow(second.id))?.position).toBe(11);
    });
  });

  describe("routine linking", () => {
    it("lets a user create a workout linked to their own routine", async () => {
      const owner = await makeUser("link-owner");
      const routine = await createRoutine(owner.id, "Owner routine");

      const response = await callAs(owner.id, "/workouts", {
        method: "POST",
        body: { name: "Linked workout", routineId: routine.id },
      });

      expect(response.status).toBe(201);
      expect((await json(response)).workout.routineId).toBe(routine.id);
    });

    it("prevents linking a workout to another user's routine", async () => {
      const victim = await makeUser("link-victim");
      const attacker = await makeUser("link-attacker");
      const victimRoutine = await createRoutine(victim.id, "Victim routine");
      const beforeCount = (await db.select().from(workouts)).length;

      const response = await callAs(attacker.id, "/workouts", {
        method: "POST",
        body: { name: "Stolen link", routineId: victimRoutine.id },
      });

      await expectSafeNotFound(response, "Routine");
      expect((await db.select().from(workouts)).length).toBe(beforeCount);
      expect((await db.select().from(workouts).where(eq(workouts.routineId, victimRoutine.id))).length).toBe(0);
    });

    it("rejects an unknown routine ID without creating a workout", async () => {
      const user = await makeUser("link-unknown");
      const beforeCount = (await db.select().from(workouts)).length;

      const response = await callAs(user.id, "/workouts", {
        method: "POST",
        body: { name: "Unknown link", routineId: UNKNOWN_ID },
      });

      await expectSafeNotFound(response, "Routine");
      expect((await db.select().from(workouts)).length).toBe(beforeCount);
    });

    it("continues to create a workout without a routine ID", async () => {
      const user = await makeUser("link-none");

      const response = await callAs(user.id, "/workouts", {
        method: "POST",
        body: { name: "Standalone workout" },
      });

      expect(response.status).toBe(201);
      const workout = (await json(response)).workout as { id: string; routineId: string | null };
      expect(workout.routineId).toBeNull();
    });
  });

  describe("owner-flow regression", () => {
    it("keeps valid workout and routine reads scoped to their owner", async () => {
      const owner = await makeUser("owner-flow");
      const workout = await createWorkout(owner.id, "Owner workout");
      const exercise = await addWorkoutExercise(owner.id, workout.id, "Squat", 0);
      const set = await addWorkoutSet(owner.id, workout.id, exercise.id, 5);
      const routine = await createRoutine(owner.id, "Owner routine");
      const routineExercise = await addRoutineExercise(owner.id, routine.id, "Squat", 0);

      expect((await callAs(owner.id, `/workouts/${workout.id}`)).status).toBe(200);
      expect((await callAs(owner.id, `/routines/${routine.id}`)).status).toBe(200);
      expect((await workoutSetRow(set.id))?.reps).toBe(5);
      expect((await routineExerciseRow(routineExercise.id))?.position).toBe(0);
    });
  });
});
