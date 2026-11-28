import { db } from "../db";
import { routines, routineExercises, exercises } from "@fitpal/database";
import { eq, and, asc, desc, exists } from "drizzle-orm";
import { ApiError } from "../lib/errors";
import { findOrCreateExercise } from "./exercises";
import { createHydratedRoutineWorkout } from "./routine-hydration";
import { nextNumber, temporaryPositions } from "./ordering";

type QueryClient = Pick<typeof db, "select" | "insert" | "update" | "delete">;

function notFound(entity: string) {
  return new ApiError(`${entity} not found`, 404);
}

function invalidReorder() {
  return new ApiError("Invalid reorder", 400);
}

function routineExerciseInOwnedRoutine(userId: string, routineId: string, client: QueryClient = db) {
  return exists(
    client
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

async function getOwnedRoutineForUpdate(userId: string, routineId: string, client: QueryClient) {
  const [routine] = await client
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .limit(1)
    .for("update");
  if (!routine) throw notFound("Routine");
  return routine;
}

export type RoutineCreationExercise = {
  exerciseId: string;
  position?: number;
  targetSets?: number;
  targetReps?: string;
  targetWeightKg?: number;
};

/** Multi-row routine creation. The caller supplies the transaction executor. */
export async function createRoutineWithExercises(
  client: QueryClient,
  userId: string,
  name: string,
  exercisesToCreate: readonly RoutineCreationExercise[],
) {
  const [routine] = await client.insert(routines).values({ userId, name }).returning();

  for (const data of exercisesToCreate) {
    let position = data.position;
    if (position === undefined) {
      const [last] = await client
        .select({ position: routineExercises.position })
        .from(routineExercises)
        .where(eq(routineExercises.routineId, routine.id))
        .orderBy(desc(routineExercises.position))
        .limit(1);
      position = nextNumber(last?.position, 0);
    }

    await client.insert(routineExercises).values({
      routineId: routine.id,
      exerciseId: data.exerciseId,
      position,
      targetSets: data.targetSets ?? null,
      targetReps: data.targetReps ?? null,
      // numeric columns flow as strings through drizzle; boundary converts
      targetWeightKg: data.targetWeightKg != null ? String(data.targetWeightKg) : null,
    });
  }

  return routine;
}

export async function createRoutine(
  userId: string,
  name: string,
  exercisesToCreate: readonly RoutineCreationExercise[] = [],
) {
  if (exercisesToCreate.length === 0) {
    const [routine] = await db.insert(routines).values({ userId, name }).returning();
    return routine;
  }
  return db.transaction((tx) => createRoutineWithExercises(tx, userId, name, exercisesToCreate));
}

export async function listRoutines(userId: string) {
  return db.select().from(routines).where(eq(routines.userId, userId)).orderBy(asc(routines.createdAt));
}

export async function getRoutine(userId: string, routineId: string, client: QueryClient = db) {
  const [routine] = await client
    .select()
    .from(routines)
    .where(and(eq(routines.id, routineId), eq(routines.userId, userId)))
    .limit(1);
  if (!routine) throw notFound("Routine");

  const items = await client
    .select()
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.position));

  const result = [];
  for (const item of items) {
    const [ex] = await client
      .select()
      .from(exercises)
      .where(eq(exercises.id, item.exerciseId))
      .limit(1);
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
  return db.transaction(async (tx) => {
    await getOwnedRoutineForUpdate(userId, routineId, tx);
    await tx.delete(routines).where(and(eq(routines.id, routineId), eq(routines.userId, userId)));
    return { success: true };
  });
}

export async function addExerciseToRoutine(userId: string, routineId: string, data: { exerciseName: string; position?: number; targetSets?: number; targetReps?: string; targetWeightKg?: number }) {
  return db.transaction(async (tx) => {
    await getOwnedRoutineForUpdate(userId, routineId, tx);

    const exercise = await findOrCreateExercise(userId, data.exerciseName, tx);

    let position = data.position;
    if (position === undefined) {
      const [last] = await tx
        .select({ position: routineExercises.position })
        .from(routineExercises)
        .where(eq(routineExercises.routineId, routineId))
        .orderBy(desc(routineExercises.position))
        .limit(1);
      position = nextNumber(last?.position, 0);
    }

    const [re] = await tx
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
  });
}

export async function removeExerciseFromRoutine(userId: string, routineId: string, routineExerciseId: string) {
  return db.transaction(async (tx) => {
    await getOwnedRoutineForUpdate(userId, routineId, tx);

    const deleted = await tx
      .delete(routineExercises)
      .where(
        and(
          eq(routineExercises.id, routineExerciseId),
          routineExerciseInOwnedRoutine(userId, routineId, tx),
        ),
      )
      .returning({ id: routineExercises.id });
    if (deleted.length === 0) throw notFound("Routine exercise");
    return { success: true };
  });
}

export async function reorderRoutineExercises(userId: string, routineId: string, items: { id: string; position: number }[]) {
  return db.transaction(async (tx) => {
    await getOwnedRoutineForUpdate(userId, routineId, tx);

    const ids = items.map((item) => item.id);
    if (new Set(ids).size !== ids.length) throw notFound("Routine exercise");
    const positions = items.map((item) => item.position);
    if (positions.some((position) => !Number.isInteger(position)) || new Set(positions).size !== positions.length) {
      throw invalidReorder();
    }

    const rows = await tx
      .select({ id: routineExercises.id, position: routineExercises.position })
      .from(routineExercises)
      .where(
        and(
          eq(routineExercises.routineId, routineId),
          routineExerciseInOwnedRoutine(userId, routineId, tx),
        ),
      );
    const ownedIds = new Set(rows.map((row) => row.id));
    if (items.some((item) => !ownedIds.has(item.id))) throw notFound("Routine exercise");

    const temporary = temporaryPositions(rows.map((row) => row.position), positions);
    const updatedAt = new Date();

    for (let index = 0; index < items.length; index++) {
      const updated = await tx
        .update(routineExercises)
        .set({ position: temporary[index], updatedAt })
        .where(and(eq(routineExercises.id, items[index].id), eq(routineExercises.routineId, routineId)))
        .returning({ id: routineExercises.id });
      if (updated.length === 0) throw notFound("Routine exercise");
    }

    for (const item of items) {
      const updated = await tx
        .update(routineExercises)
        .set({ position: item.position, updatedAt })
        .where(and(eq(routineExercises.id, item.id), eq(routineExercises.routineId, routineId)))
        .returning({ id: routineExercises.id });
      if (updated.length === 0) throw notFound("Routine exercise");
    }
    return { success: true };
  });
}

export async function startWorkoutFromRoutine(userId: string, routineId: string) {
  return db.transaction(async (tx) => {
    const { routine, exercises } = await getRoutine(userId, routineId, tx);
    return createHydratedRoutineWorkout(tx, userId, routine, exercises);
  });
}
