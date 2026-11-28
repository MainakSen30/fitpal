import { db } from "../db";
import { routines, routineExercises, exercises, workouts, workoutExercises, workoutSets } from "@fitpal/database";
import { eq, and, asc, exists, inArray } from "drizzle-orm";
import { ApiError } from "../lib/errors";
import { findOrCreateExercise } from "./exercises";

function notFound(entity: string) {
  return new ApiError(`${entity} not found`, 404);
}

function routineExerciseInOwnedRoutine(userId: string, routineId: string) {
  return exists(
    db
      .select({ id: routines.id })
      .from(routines)
      .where(
        and(
          eq(routines.id, routineExercises.routineId),
          eq(routines.id, routineId),
          eq(routines.userId, userId),
        ),
      ),
  );
}

export async function createRoutine(userId: string, name: string) {
  const [routine] = await db.insert(routines).values({ userId, name }).returning();
  return routine;
}

export async function listRoutines(userId: string) {
  return db.select().from(routines).where(eq(routines.userId, userId)).orderBy(asc(routines.createdAt));
}

export async function getRoutine(userId: string, routineId: string) {
  const [routine] = await db
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .limit(1);
  if (!routine) throw notFound("Routine");

  const items = await db
    .select()
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.position));

  const result = [];
  for (const item of items) {
    const [ex] = await db.select().from(exercises).where(eq(exercises.id, item.exerciseId)).limit(1);
    result.push({ ...item, exercise: ex });
  }

  return { routine, exercises: result };
}

export async function updateRoutine(userId: string, routineId: string, name: string) {
  const [routine] = await db
    .update(routines)
    .set({ name, updatedAt: new Date() })
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .returning();
  if (!routine) throw notFound("Routine");
  return routine;
}

export async function deleteRoutine(userId: string, routineId: string) {
  await db.delete(routines).where(and(eq(routines.id, routineId), eq(routines.userId, userId)));
  return { success: true };
}

export async function addExerciseToRoutine(userId: string, routineId: string, data: { exerciseName: string; position?: number; targetSets?: number; targetReps?: string; targetWeightKg?: number }) {
  const [routine] = await db
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .limit(1);
  if (!routine) throw notFound("Routine");

  const exercise = await findOrCreateExercise(userId, data.exerciseName);

  const existing = await db
    .select()
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.position));

  const position = data.position ?? existing.length;

  const [re] = await db
    .insert(routineExercises)
    .values({
      routineId,
      exerciseId: exercise.id,
      position,
      targetSets: data.targetSets ?? null,
      targetReps: data.targetReps ?? null,
      // numeric column flows as string through drizzle; boundary converts
      targetWeightKg: data.targetWeightKg != null ? String(data.targetWeightKg) : null,
    })
    .returning();

  return { ...re, exercise };
}

export async function removeExerciseFromRoutine(userId: string, routineId: string, routineExerciseId: string) {
  const deleted = await db
    .delete(routineExercises)
    .where(
      and(
        eq(routineExercises.id, routineExerciseId),
        routineExerciseInOwnedRoutine(userId, routineId),
      ),
    )
    .returning({ id: routineExercises.id });
  if (deleted.length === 0) throw notFound("Routine exercise");
  return { success: true };
}

export async function reorderRoutineExercises(userId: string, routineId: string, items: { id: string; position: number }[]) {
  const ids = items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw notFound("Routine exercise");

  const found = await db
    .select({ id: routineExercises.id })
    .from(routineExercises)
    .where(
      and(
        inArray(routineExercises.id, ids),
        routineExerciseInOwnedRoutine(userId, routineId),
      ),
    );
  if (found.length !== ids.length) throw notFound("Routine exercise");

  for (const item of items) {
    await db
      .update(routineExercises)
      .set({ position: item.position, updatedAt: new Date() })
      .where(
        and(
          eq(routineExercises.id, item.id),
          routineExerciseInOwnedRoutine(userId, routineId),
        ),
      );
  }
  return { success: true };
}

export async function startWorkoutFromRoutine(userId: string, routineId: string) {
  const { routine, exercises: routineExs } = await getRoutine(userId, routineId);

  const [workout] = await db
    .insert(workouts)
    .values({
      userId,
      routineId: routine.id,
      name: routine.name,
      status: "in_progress",
    })
    .returning();

  for (const re of routineExs) {
    const [we] = await db
      .insert(workoutExercises)
      .values({
        workoutId: workout.id,
        exerciseId: re.exerciseId,
        exerciseNameSnapshot: re.exercise?.name || "",
        position: re.position,
      })
      .returning();

    // Optionally pre-populate sets based on targetSets
    if (re.targetSets && re.targetSets > 0) {
      for (let i = 1; i <= re.targetSets; i++) {
        await db.insert(workoutSets).values({
          workoutExerciseId: we.id,
          setNumber: i,
          reps: null,
          weightKg: re.targetWeightKg ?? null,
          completed: false,
        });
      }
    }
  }

  return workout;
}
