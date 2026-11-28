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
import {
  createHydratedRoutineWorkout,
  targetRepsToSetReps,
  type RoutineHydrationClient,
} from "../src/services/routine-hydration";

const hasDb = Boolean(process.env.TEST_DATABASE_URL);
const describeApi = hasDb ? describe : describe.skip;
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type RoutineExerciseInput = {
  exerciseName: string;
  position: number;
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
    .values({ email: `${tag}@hydration.test`, name: tag, emailVerified: true })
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

async function createRoutine(userId: string, name: string) {
  const response = await callAs(userId, "/routines", { method: "POST", body: { name } });
  expect(response.status).toBe(201);
  return (await json(response)).routine as { id: string; name: string };
}

async function addRoutineExercise(
  userId: string,
  routineId: string,
  data: RoutineExerciseInput,
) {
  const response = await callAs(userId, `/routines/${routineId}/exercises`, {
    method: "POST",
    body: data,
  });
  expect(response.status).toBe(201);
  return (await json(response)).exercise as { id: string };
}

async function makeTargetRoutine(userId: string, name = "Push day") {
  const routine = await createRoutine(userId, name);
  const exercises: RoutineExerciseInput[] = [
    { exerciseName: "Squat", position: 0, targetSets: 3, targetReps: "8", targetWeightKg: 100 },
    { exerciseName: "Bench", position: 1, targetSets: 2, targetReps: "6-10", targetWeightKg: 60.5 },
    { exerciseName: "Row", position: 2, targetSets: 0, targetReps: "12", targetWeightKg: 50 },
    { exerciseName: "Curl", position: 3 },
  ];
  for (const exercise of exercises) await addRoutineExercise(userId, routine.id, exercise);
  return routine;
}

async function createFromWorkoutsEndpoint(
  userId: string,
  routineId: string,
  name?: string,
) {
  const response = await callAs(userId, "/workouts", {
    method: "POST",
    body: {
      routineId,
      ...(name === undefined ? {} : { name }),
    },
  });
  expect(response.status).toBe(201);
  return (await json(response)).workout as { id: string; name: string | null; routineId: string | null };
}

async function startRoutineEndpoint(userId: string, routineId: string) {
  const response = await callAs(userId, `/routines/${routineId}/start`, { method: "POST" });
  expect(response.status).toBe(201);
  return (await json(response)).workout as { id: string; name: string | null; routineId: string | null };
}

function findExercise<T extends { name: string }>(structure: T[], name: string): T {
  const exercise = structure.find((item) => item.name === name);
  if (!exercise) throw new Error(`Missing hydrated exercise: ${name}`);
  return exercise;
}

async function hydratedStructure(workoutId: string) {
  const exercises = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(asc(workoutExercises.position));

  const result = [];
  for (const exercise of exercises) {
    const sets = await db
      .select({
        setNumber: workoutSets.setNumber,
        reps: workoutSets.reps,
        weightKg: workoutSets.weightKg,
      })
      .from(workoutSets)
      .where(eq(workoutSets.workoutExerciseId, exercise.id))
      .orderBy(asc(workoutSets.setNumber));
    result.push({
      position: exercise.position,
      name: exercise.exerciseNameSnapshot,
      exerciseId: exercise.exerciseId,
      sets: sets.map((set) => ({
        setNumber: set.setNumber,
        reps: set.reps,
        weightKg: set.weightKg === null ? null : String(set.weightKg),
      })),
    });
  }
  return result;
}

async function routineSnapshot(routineId: string) {
  const [routine] = await db.select().from(routines).where(eq(routines.id, routineId));
  const exercises = await db
    .select()
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.position));
  return { routine, exercises };
}

async function userWorkouts(userId: string) {
  return db.select().from(workouts).where(eq(workouts.userId, userId));
}

async function expectSafeRoutineNotFound(response: Response) {
  expect(response.status).toBe(404);
  expect(await response.clone().json()).toEqual({ error: "Routine not found" });
}

function fakeHydrationClient() {
  const values: Record<string, unknown>[] = [];
  const client = {
    insert() {
      return {
        values(row: Record<string, unknown>) {
          values.push(row);
          return { returning: async () => [{ id: `generated-${values.length}` }] };
        },
      };
    },
  };
  return { client: client as unknown as RoutineHydrationClient, values };
}

describe("shared routine hydration helper", () => {
  it("uses a passed client to create ordered exercises and target sets", async () => {
    const { client, values } = fakeHydrationClient();

    const workout = await createHydratedRoutineWorkout(
      client,
      "user-1",
      { id: "routine-1", name: "Routine" },
      [
        {
          exerciseId: "exercise-1",
          position: 7,
          targetSets: 2,
          targetReps: "5",
          targetWeightKg: "20.000",
          exercise: { name: "Squat" },
        },
        {
          exerciseId: "exercise-2",
          position: 9,
          targetSets: 0,
          targetReps: "6-10",
          targetWeightKg: null,
          exercise: { name: "Bench" },
        },
      ],
    );

    expect(workout.id).toBe("generated-1");
    expect(values.find((row) => "routineId" in row)).toMatchObject({
      userId: "user-1",
      routineId: "routine-1",
      name: "Routine",
      status: "in_progress",
    });
    const exercises = values.filter((row) => "workoutId" in row);
    expect(exercises).toHaveLength(2);
    expect(exercises[0]).toMatchObject({
      exerciseId: "exercise-1",
      exerciseNameSnapshot: "Squat",
      position: 7,
    });
    expect(exercises[1]).toMatchObject({
      exerciseId: "exercise-2",
      exerciseNameSnapshot: "Bench",
      position: 9,
    });
    const sets = values.filter((row) => "workoutExerciseId" in row);
    expect(sets).toHaveLength(2);
    expect(sets[0]).toMatchObject({
      setNumber: 1,
      reps: 5,
      weightKg: "20.000",
      completed: false,
    });
    expect(sets[1]).toMatchObject({
      setNumber: 2,
      reps: 5,
      weightKg: "20.000",
      completed: false,
    });
  });
});

describe("routine hydration target conversion", () => {
  it("copies integer reps only and never coerces ranges or decimals", () => {
    expect(targetRepsToSetReps("8")).toBe(8);
    expect(targetRepsToSetReps(" 12 ")).toBe(12);
    expect(targetRepsToSetReps("6-10")).toBeNull();
    expect(targetRepsToSetReps("8.5")).toBeNull();
    expect(targetRepsToSetReps("8 reps")).toBeNull();
    expect(targetRepsToSetReps("")).toBeNull();
    expect(targetRepsToSetReps(null)).toBeNull();
    expect(targetRepsToSetReps(undefined)).toBeNull();
  });
});

describeApi("routine hydration endpoints", () => {
  beforeEach(reset);

  it("hydrates an owned routine from POST /workouts and preserves its name contract", async () => {
    const user = await makeUser("post-hydrate");
    const routine = await makeTargetRoutine(user.id);

    const workout = await createFromWorkoutsEndpoint(user.id, routine.id);

    expect(workout.routineId).toBe(routine.id);
    expect(workout.name).toBeNull();
    const structure = await hydratedStructure(workout.id);
    expect(structure.map((exercise) => exercise.name)).toEqual([
      "Squat",
      "Bench",
      "Row",
      "Curl",
    ]);
  });

  it("keeps an explicit workout name when a routineId is supplied", async () => {
    const user = await makeUser("post-name");
    const routine = await makeTargetRoutine(user.id);

    const workout = await createFromWorkoutsEndpoint(user.id, routine.id, "Named session");

    expect(workout.name).toBe("Named session");
    expect(workout.routineId).toBe(routine.id);
  });

  it("hydrates a routine from POST /routines/:id/start with the routine name", async () => {
    const user = await makeUser("start-hydrate");
    const routine = await makeTargetRoutine(user.id, "Start day");

    const workout = await startRoutineEndpoint(user.id, routine.id);

    expect(workout.routineId).toBe(routine.id);
    expect(workout.name).toBe("Start day");
    expect((await hydratedStructure(workout.id)).map((exercise) => exercise.name)).toEqual([
      "Squat",
      "Bench",
      "Row",
      "Curl",
    ]);
  });

  it("produces an equivalent hydrated structure through both paths", async () => {
    const user = await makeUser("hydration-parity");
    const routine = await makeTargetRoutine(user.id);

    const fromWorkouts = await createFromWorkoutsEndpoint(user.id, routine.id);
    const fromStart = await startRoutineEndpoint(user.id, routine.id);

    expect(await hydratedStructure(fromWorkouts.id)).toEqual(await hydratedStructure(fromStart.id));
  });

  it("preserves routine order with unique positions in both paths", async () => {
    const user = await makeUser("hydration-order");
    const routine = await makeTargetRoutine(user.id);
    const fromWorkouts = await createFromWorkoutsEndpoint(user.id, routine.id);
    const fromStart = await startRoutineEndpoint(user.id, routine.id);

    for (const workoutId of [fromWorkouts.id, fromStart.id]) {
      const positions = (await hydratedStructure(workoutId)).map((exercise) => exercise.position);
      expect(positions).toEqual([0, 1, 2, 3]);
      expect(new Set(positions).size).toBe(positions.length);
    }
  });

  it("creates the exact target set count with unique ascending set numbers", async () => {
    const user = await makeUser("hydration-set-counts");
    const routine = await makeTargetRoutine(user.id);
    const workout = await createFromWorkoutsEndpoint(user.id, routine.id);

    const structure = await hydratedStructure(workout.id);
    expect(findExercise(structure, "Squat").sets.map((set) => set.setNumber)).toEqual([1, 2, 3]);
    expect(findExercise(structure, "Bench").sets.map((set) => set.setNumber)).toEqual([1, 2]);
    expect(findExercise(structure, "Row").sets).toEqual([]);
    expect(findExercise(structure, "Curl").sets).toEqual([]);
  });

  it("copies numeric repetition targets to every generated set", async () => {
    const user = await makeUser("hydration-reps");
    const routine = await makeTargetRoutine(user.id);

    for (const workoutId of [
      (await createFromWorkoutsEndpoint(user.id, routine.id)).id,
      (await startRoutineEndpoint(user.id, routine.id)).id,
    ]) {
      const squat = findExercise(await hydratedStructure(workoutId), "Squat");
      expect(squat.sets.map((set) => set.reps)).toEqual([8, 8, 8]);
    }
  });

  it("copies numeric weight targets without altering their stored value", async () => {
    const user = await makeUser("hydration-weight");
    const routine = await makeTargetRoutine(user.id);
    const before = await routineSnapshot(routine.id);
    const targetWeight =
      before.exercises.find((exercise) => exercise.exerciseId && exercise.targetWeightKg !== null)
        ?.targetWeightKg ?? null;
    expect(targetWeight).not.toBeNull();

    const workout = await startRoutineEndpoint(user.id, routine.id);
    const squat = findExercise(await hydratedStructure(workout.id), "Squat");
    expect(squat.sets.map((set) => set.weightKg)).toEqual([targetWeight, targetWeight, targetWeight]);
  });

  it("leaves range reps unset while preserving the range in routine metadata", async () => {
    const user = await makeUser("hydration-range");
    const routine = await makeTargetRoutine(user.id);
    const before = await routineSnapshot(routine.id);
    const benchTarget = before.exercises.find((exercise) => exercise.targetReps === "6-10");
    expect(benchTarget).toBeDefined();

    const workout = await startRoutineEndpoint(user.id, routine.id);
    const bench = findExercise(await hydratedStructure(workout.id), "Bench");
    expect(bench.sets.map((set) => set.reps)).toEqual([null, null]);

    const after = await routineSnapshot(routine.id);
    expect(after.exercises.find((exercise) => exercise.id === benchTarget?.id)?.targetReps).toBe(
      "6-10",
    );
  });

  it("creates no sets for zero targetSets or missing targets", async () => {
    const user = await makeUser("hydration-zero");
    const routine = await makeTargetRoutine(user.id);
    const workout = await createFromWorkoutsEndpoint(user.id, routine.id);

    const structure = await hydratedStructure(workout.id);
    expect(findExercise(structure, "Row").sets).toEqual([]);
    expect(findExercise(structure, "Curl").sets).toEqual([]);
    expect(findExercise(structure, "Row").position).toBe(2);
    expect(findExercise(structure, "Curl").position).toBe(3);
  });

  it("does not modify routine rows or target metadata", async () => {
    const user = await makeUser("hydration-metadata");
    const routine = await makeTargetRoutine(user.id);
    const before = await routineSnapshot(routine.id);

    await createFromWorkoutsEndpoint(user.id, routine.id);
    await startRoutineEndpoint(user.id, routine.id);

    expect(await routineSnapshot(routine.id)).toEqual(before);
  });

  it("keeps manual workout creation unchanged without a routineId", async () => {
    const user = await makeUser("hydration-manual");

    const response = await callAs(user.id, "/workouts", {
      method: "POST",
      body: { name: "Manual workout" },
    });

    expect(response.status).toBe(201);
    const workout = (await json(response)).workout as {
      id: string;
      name: string;
      routineId: string | null;
    };
    expect(workout.name).toBe("Manual workout");
    expect(workout.routineId).toBeNull();
    expect(await hydratedStructure(workout.id)).toEqual([]);
  });

  it("rejects a foreign routine from POST /workouts without creating a workout", async () => {
    const victim = await makeUser("post-foreign-victim");
    const attacker = await makeUser("post-foreign-attacker");
    const routine = await createRoutine(victim.id, "Victim routine");
    const before = await routineSnapshot(routine.id);

    const response = await callAs(attacker.id, "/workouts", {
      method: "POST",
      body: { routineId: routine.id },
    });

    await expectSafeRoutineNotFound(response);
    expect(await userWorkouts(attacker.id)).toEqual([]);
    expect(await routineSnapshot(routine.id)).toEqual(before);
  });

  it("rejects a foreign routine from the start endpoint without creating a workout", async () => {
    const victim = await makeUser("start-foreign-victim");
    const attacker = await makeUser("start-foreign-attacker");
    const routine = await createRoutine(victim.id, "Victim routine");
    const before = await routineSnapshot(routine.id);

    const response = await callAs(attacker.id, `/routines/${routine.id}/start`, {
      method: "POST",
    });

    await expectSafeRoutineNotFound(response);
    expect(await userWorkouts(attacker.id)).toEqual([]);
    expect(await routineSnapshot(routine.id)).toEqual(before);
  });

  it("returns safe not-found responses for unknown routine IDs from both paths", async () => {
    const user = await makeUser("hydration-unknown");

    const fromWorkouts = await callAs(user.id, "/workouts", {
      method: "POST",
      body: { routineId: UNKNOWN_ID },
    });
    const fromStart = await callAs(user.id, `/routines/${UNKNOWN_ID}/start`, { method: "POST" });

    await expectSafeRoutineNotFound(fromWorkouts);
    await expectSafeRoutineNotFound(fromStart);
    expect(await userWorkouts(user.id)).toEqual([]);
  });
});
