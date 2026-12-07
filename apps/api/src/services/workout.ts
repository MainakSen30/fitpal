import { db } from "../db";
import { workouts, workoutExercises, workoutSets } from "@fitpal/database";
import { eq, and, desc, exists } from "drizzle-orm";
import { ApiError } from "../lib/errors";
import { findOrCreateExercise } from "./exercises";
import { createHydratedRoutineWorkout } from "./routine-hydration";
import { getRoutine } from "./routines";
import { nextNumber, temporaryPositions } from "./ordering";

type QueryClient = Pick<typeof db, "select" | "insert" | "update" | "delete">;

function notFound(entity: string) {
  return new ApiError(`${entity} not found`, 404);
}

function invalidReorder() {
  return new ApiError("Invalid reorder", 400);
}

type AddSetData = {
  reps?: number;
  weightKg?: number;
  completed?: boolean;
  clientOpId?: string;
};

function clientOpConflict() {
  return new ApiError("Operation ID already used with different data", 409);
}

/** numeric(10,3) rounds a supplied weight; compare at the stored precision. */
function sameWeightKg(stored: string | null, requested: number | undefined) {
  if (stored === null) return requested == null;
  return requested != null && Math.abs(Number(stored) - requested) <= 0.0005;
}

function setMatchesRequest(
  set: typeof workoutSets.$inferSelect,
  workoutExerciseId: string,
  data: AddSetData,
) {
  return (
    set.workoutExerciseId === workoutExerciseId &&
    set.reps === (data.reps ?? null) &&
    sameWeightKg(set.weightKg, data.weightKg) &&
    set.completed === (data.completed ?? false)
  );
}

function isClientOpIdConflict(error: unknown) {
  const value = error as { code?: string; constraint_name?: string } | null;
  return value?.code === "23505" && value.constraint_name === "workout_sets_client_op_id_unique";
}

/**
 * Resolve a replay before the active-workout check: a set created just before
 * the workout was completed must still be returned on retry. The operation ID
 * is globally unique, so reuse for another workout or user is a conflict.
 */
async function findSetReplay(
  userId: string,
  workoutId: string,
  workoutExerciseId: string,
  data: AddSetData,
): Promise<typeof workoutSets.$inferSelect | null> {
  if (!data.clientOpId) return null;

  const [set] = await db
    .select()
    .from(workoutSets)
    .where(eq(workoutSets.clientOpId, data.clientOpId))
    .limit(1);
  if (!set) return null;

  const [ownedWorkout] = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1);
  if (!ownedWorkout) throw notFound("Workout");

  const [ownedExercise] = await db
    .select({ id: workoutExercises.id })
    .from(workoutExercises)
    .where(
      and(
        eq(workoutExercises.id, set.workoutExerciseId),
        eq(workoutExercises.workoutId, workoutId),
      ),
    )
    .limit(1);
  if (!ownedExercise || !setMatchesRequest(set, workoutExerciseId, data)) throw clientOpConflict();

  return set;
}

/** The workout iff it exists AND belongs to this user. */
async function getOwnedWorkout(userId: string, workoutId: string) {
  const [workout] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1);
  if (!workout) throw notFound("Workout");
  return workout;
}

/** getOwnedWorkout plus the "no edits after finish" invariant. */
async function getActiveWorkout(userId: string, workoutId: string) {
  const workout = await getOwnedWorkout(userId, workoutId);
  if (workout.status === "completed") throw new ApiError("Cannot modify completed workout", 400);
  return workout;
}

async function getActiveWorkoutForUpdate(userId: string, workoutId: string, client: QueryClient) {
  const [workout] = await client
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1)
    .for("update");
  if (!workout) throw notFound("Workout");
  if (workout.status === "completed") throw new ApiError("Cannot modify completed workout", 400);
  return workout;
}

function workoutExerciseInOwnedWorkout(userId: string, workoutId: string, client: QueryClient = db) {
  return exists(
    client
      .select({ id: workouts.id })
      .from(workouts)
      .where(
        and(
          eq(workouts.id, workoutExercises.workoutId),
          eq(workouts.id, workoutId),
          eq(workouts.userId, userId),
        ),
      ),
  );
}

function workoutSetInOwnedWorkout(userId: string, workoutId: string, client: QueryClient = db) {
  return exists(
    client
      .select({ id: workoutExercises.id })
      .from(workoutExercises)
      .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
      .where(
        and(
          eq(workoutExercises.id, workoutSets.workoutExerciseId),
          eq(workoutExercises.workoutId, workoutId),
          eq(workouts.userId, userId),
        ),
      ),
  );
}

export async function startWorkout(userId: string, data: { name?: string; routineId?: string }) {
  const { routineId } = data;
  if (routineId) {
    return db.transaction(async (tx) => {
      const { routine, exercises } = await getRoutine(userId, routineId, tx);
      return createHydratedRoutineWorkout(tx, userId, routine, exercises, {
        name: data.name ?? null,
      });
    });
  }

  const [workout] = await db
    .insert(workouts)
    .values({
      userId,
      name: data.name || null,
      routineId: data.routineId || null,
      status: "in_progress",
    })
    .returning();

  return workout;
}

export async function getWorkout(userId: string, workoutId: string) {
  const workout = await getOwnedWorkout(userId, workoutId);

  const exs = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(workoutExercises.position);

  const result = [];
  for (const ex of exs) {
    const sets = await db
      .select()
      .from(workoutSets)
      .where(eq(workoutSets.workoutExerciseId, ex.id))
      .orderBy(workoutSets.setNumber);
    result.push({ ...ex, sets });
  }

  return { workout, exercises: result };
}

export async function listWorkouts(userId: string) {
  return db
    .select()
    .from(workouts)
    .where(eq(workouts.userId, userId))
    .orderBy(desc(workouts.startedAt));
}

export async function addExerciseToWorkout(userId: string, workoutId: string, exerciseName: string, position?: number) {
  return db.transaction(async (tx) => {
    await getActiveWorkoutForUpdate(userId, workoutId, tx);

    const exercise = await findOrCreateExercise(userId, exerciseName, tx);

    let pos = position;
    if (pos === undefined) {
      const [last] = await tx
        .select({ position: workoutExercises.position })
        .from(workoutExercises)
        .where(eq(workoutExercises.workoutId, workoutId))
        .orderBy(desc(workoutExercises.position))
        .limit(1);
      pos = nextNumber(last?.position, 0);
    }

    const [we] = await tx
      .insert(workoutExercises)
      .values({
        workoutId,
        exerciseId: exercise.id,
        exerciseNameSnapshot: exercise.name,
        position: pos,
      })
      .returning();

    return { ...we, sets: [] };
  });
}

export async function removeExerciseFromWorkout(userId: string, workoutId: string, workoutExerciseId: string) {
  return db.transaction(async (tx) => {
    await getActiveWorkoutForUpdate(userId, workoutId, tx);

    const deleted = await tx
      .delete(workoutExercises)
      .where(
        and(
          eq(workoutExercises.id, workoutExerciseId),
          workoutExerciseInOwnedWorkout(userId, workoutId, tx),
        ),
      )
      .returning({ id: workoutExercises.id });
    if (deleted.length === 0) throw notFound("Workout exercise");
    return { success: true };
  });
}

export async function reorderExercises(userId: string, workoutId: string, items: { id: string; position: number }[]) {
  return db.transaction(async (tx) => {
    await getActiveWorkoutForUpdate(userId, workoutId, tx);

    const ids = items.map((item) => item.id);
    if (new Set(ids).size !== ids.length) throw notFound("Workout exercise");
    const positions = items.map((item) => item.position);
    if (positions.some((position) => !Number.isInteger(position)) || new Set(positions).size !== positions.length) {
      throw invalidReorder();
    }

    const rows = await tx
      .select({ id: workoutExercises.id, position: workoutExercises.position })
      .from(workoutExercises)
      .where(
        and(
          eq(workoutExercises.workoutId, workoutId),
          workoutExerciseInOwnedWorkout(userId, workoutId, tx),
        ),
      );
    const ownedIds = new Set(rows.map((row) => row.id));
    if (items.some((item) => !ownedIds.has(item.id))) throw notFound("Workout exercise");

    const temporary = temporaryPositions(rows.map((row) => row.position), positions);

    for (let index = 0; index < items.length; index++) {
      const updated = await tx
        .update(workoutExercises)
        .set({ position: temporary[index] })
        .where(and(eq(workoutExercises.id, items[index].id), eq(workoutExercises.workoutId, workoutId)))
        .returning({ id: workoutExercises.id });
      if (updated.length === 0) throw notFound("Workout exercise");
    }

    for (const item of items) {
      const updated = await tx
        .update(workoutExercises)
        .set({ position: item.position })
        .where(and(eq(workoutExercises.id, item.id), eq(workoutExercises.workoutId, workoutId)))
        .returning({ id: workoutExercises.id });
      if (updated.length === 0) throw notFound("Workout exercise");
    }
    return { success: true };
  });
}

export async function addSet(userId: string, workoutId: string, workoutExerciseId: string, data: AddSetData) {
  // A retry may arrive after the workout was completed, so resolve the replay
  // before the "no edits after finish" check.
  const replay = await findSetReplay(userId, workoutId, workoutExerciseId, data);
  if (replay) return replay;

  try {
    return await db.transaction(async (tx) => {
      await getActiveWorkoutForUpdate(userId, workoutId, tx);

      const [exercise] = await tx
        .select({ id: workoutExercises.id })
        .from(workoutExercises)
        .where(
          and(
            eq(workoutExercises.id, workoutExerciseId),
            workoutExerciseInOwnedWorkout(userId, workoutId, tx),
          ),
        )
        .limit(1)
        .for("update");
      if (!exercise) throw notFound("Workout exercise");

      const [last] = await tx
        .select({ setNumber: workoutSets.setNumber })
        .from(workoutSets)
        .where(eq(workoutSets.workoutExerciseId, workoutExerciseId))
        .orderBy(desc(workoutSets.setNumber))
        .limit(1);

      const [set] = await tx
        .insert(workoutSets)
        .values({
          workoutExerciseId,
          setNumber: nextNumber(last?.setNumber, 1),
          reps: data.reps ?? null,
          // numeric columns flow as strings through drizzle; boundary converts
          weightKg: data.weightKg != null ? String(data.weightKg) : null,
          completed: data.completed ?? false,
          clientOpId: data.clientOpId ?? null,
        })
        .returning();

      return set;
    });
  } catch (error) {
    if (!isClientOpIdConflict(error)) throw error;

    // A concurrent request inserted the same operation first. The failed
    // transaction is rolled back, so read the winning row and return it.
    const winner = await findSetReplay(userId, workoutId, workoutExerciseId, data);
    if (winner) return winner;
    throw clientOpConflict();
  }
}

export async function updateSet(userId: string, workoutId: string, setId: string, data: { reps?: number; weightKg?: number; completed?: boolean }) {
  await getActiveWorkout(userId, workoutId);

  // numeric columns flow as strings through drizzle; boundary converts
  const [set] = await db
    .update(workoutSets)
    .set({
      ...(data.reps !== undefined && { reps: data.reps }),
      ...(data.weightKg !== undefined && { weightKg: String(data.weightKg) }),
      ...(data.completed !== undefined && { completed: data.completed }),
    })
    .where(
      and(
        eq(workoutSets.id, setId),
        workoutSetInOwnedWorkout(userId, workoutId),
      ),
    )
    .returning();
  if (!set) throw notFound("Workout set");
  return set;
}

export async function removeSet(userId: string, workoutId: string, setId: string) {
  return db.transaction(async (tx) => {
    await getActiveWorkoutForUpdate(userId, workoutId, tx);

    const deleted = await tx
      .delete(workoutSets)
      .where(
        and(
          eq(workoutSets.id, setId),
          workoutSetInOwnedWorkout(userId, workoutId, tx),
        ),
      )
      .returning({ id: workoutSets.id });
    if (deleted.length === 0) throw notFound("Workout set");
    return { success: true };
  });
}

export async function completeWorkout(userId: string, workoutId: string) {
  const workout = await getOwnedWorkout(userId, workoutId);
  // Repeating a completed workout is a no-op success: a retried request must
  // not report failure or write again.
  if (workout.status === "completed") return workout;

  const [completed] = await db
    .update(workouts)
    .set({ status: "completed", completedAt: new Date() })
    .where(eq(workouts.id, workoutId))
    .returning();

  return completed;
}

export async function updateWorkout(userId: string, workoutId: string, data: { name?: string }) {
  await getOwnedWorkout(userId, workoutId);

  const [updated] = await db
    .update(workouts)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(workouts.id, workoutId))
    .returning();
  return updated;
}

export async function deleteWorkout(userId: string, workoutId: string) {
  await getOwnedWorkout(userId, workoutId);

  await db.delete(workouts).where(eq(workouts.id, workoutId));
  return { success: true };
}
