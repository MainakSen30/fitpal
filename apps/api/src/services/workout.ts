import { db } from "../db";
import { routines, workouts, workoutExercises, workoutSets } from "@fitpal/database";
import { eq, and, desc, exists, inArray } from "drizzle-orm";
import { ApiError } from "../lib/errors";
import { findOrCreateExercise } from "./exercises";

function notFound(entity: string) {
  return new ApiError(`${entity} not found`, 404);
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

function workoutExerciseInOwnedWorkout(userId: string, workoutId: string) {
  return exists(
    db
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

function workoutSetInOwnedWorkout(userId: string, workoutId: string) {
  return exists(
    db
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
  if (data.routineId) {
    const [routine] = await db
      .select({ id: routines.id })
      .from(routines)
      .where(and(eq(routines.id, data.routineId), eq(routines.userId, userId)))
      .limit(1);
    if (!routine) throw notFound("Routine");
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
  await getActiveWorkout(userId, workoutId);

  const exercise = await findOrCreateExercise(userId, exerciseName);

  const existing = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(workoutExercises.position);

  const pos = position ?? existing.length;

  const [we] = await db
    .insert(workoutExercises)
    .values({
      workoutId,
      exerciseId: exercise.id,
      exerciseNameSnapshot: exercise.name,
      position: pos,
    })
    .returning();

  return { ...we, sets: [] };
}

export async function removeExerciseFromWorkout(userId: string, workoutId: string, workoutExerciseId: string) {
  await getActiveWorkout(userId, workoutId);

  const deleted = await db
    .delete(workoutExercises)
    .where(
      and(
        eq(workoutExercises.id, workoutExerciseId),
        workoutExerciseInOwnedWorkout(userId, workoutId),
      ),
    )
    .returning({ id: workoutExercises.id });
  if (deleted.length === 0) throw notFound("Workout exercise");
  return { success: true };
}

export async function reorderExercises(userId: string, workoutId: string, items: { id: string; position: number }[]) {
  await getActiveWorkout(userId, workoutId);

  const ids = items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw notFound("Workout exercise");

  const found = await db
    .select({ id: workoutExercises.id })
    .from(workoutExercises)
    .where(
      and(
        inArray(workoutExercises.id, ids),
        workoutExerciseInOwnedWorkout(userId, workoutId),
      ),
    );
  if (found.length !== ids.length) throw notFound("Workout exercise");

  for (const item of items) {
    await db
      .update(workoutExercises)
      .set({ position: item.position })
      .where(
        and(
          eq(workoutExercises.id, item.id),
          workoutExerciseInOwnedWorkout(userId, workoutId),
        ),
      );
  }
  return { success: true };
}

export async function addSet(userId: string, workoutId: string, workoutExerciseId: string, data: { reps?: number; weightKg?: number; completed?: boolean }) {
  await getActiveWorkout(userId, workoutId);

  const [exercise] = await db
    .select({ id: workoutExercises.id })
    .from(workoutExercises)
    .where(
      and(
        eq(workoutExercises.id, workoutExerciseId),
        workoutExerciseInOwnedWorkout(userId, workoutId),
      ),
    )
    .limit(1);
  if (!exercise) throw notFound("Workout exercise");

  const existingSets = await db
    .select()
    .from(workoutSets)
    .where(eq(workoutSets.workoutExerciseId, workoutExerciseId))
    .orderBy(workoutSets.setNumber);

  const setNumber = existingSets.length + 1;

  const [set] = await db
    .insert(workoutSets)
    .values({
      workoutExerciseId,
      setNumber,
      reps: data.reps ?? null,
      // numeric columns flow as strings through drizzle; boundary converts
      weightKg: data.weightKg != null ? String(data.weightKg) : null,
      completed: data.completed ?? false,
    })
    .returning();

  return set;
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
  await getActiveWorkout(userId, workoutId);

  const deleted = await db
    .delete(workoutSets)
    .where(
      and(
        eq(workoutSets.id, setId),
        workoutSetInOwnedWorkout(userId, workoutId),
      ),
    )
    .returning({ id: workoutSets.id });
  if (deleted.length === 0) throw notFound("Workout set");
  return { success: true };
}

export async function completeWorkout(userId: string, workoutId: string) {
  const workout = await getOwnedWorkout(userId, workoutId);
  if (workout.status === "completed") throw new Error("Workout already completed");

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
