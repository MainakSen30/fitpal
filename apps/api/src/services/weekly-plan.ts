import {
  weeklyPlans,
  weeklyPlanDays,
  routines,
  routineExercises,
  exercises,
  users,
} from "@fitpal/database";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { ApiError } from "../lib/errors";
import { assertTimezone, localDateKey } from "../lib/timezone";
import { findOrCreateExercise, normalizeExerciseName } from "./exercises";

type QueryClient = Pick<typeof db, "select" | "insert" | "update" | "delete">;

export type WeeklyPlanExerciseInput = {
  exerciseName: string;
  targetSets?: number | null;
  targetReps?: string | null;
  targetWeightKg?: number | null;
};

export type WeeklyPlanDayInput = {
  weekday: number;
  routine: null | {
    id?: string;
    name: string;
    exercises: WeeklyPlanExerciseInput[];
  };
};

export type WeeklyPlanInput = {
  days: WeeklyPlanDayInput[];
};

/** ISO weekday from a UTC date key: Monday=1 ... Sunday=7. */
export function isoWeekday(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function invalid(message: string) {
  return new ApiError(message, 400);
}

function validatePlan(input: WeeklyPlanInput) {
  if (input.days.length !== 7) throw invalid("A weekly plan needs exactly seven days");

  const weekdays = input.days.map((day) => day.weekday).sort((a, b) => a - b);
  if (weekdays.some((weekday, index) => weekday !== index + 1)) {
    throw invalid("Weekdays must be exactly 1 to 7");
  }

  const workoutDays = input.days.filter((day) => day.routine);
  if (workoutDays.length === 0) throw invalid("Choose at least one workout day");

  const routineIds = workoutDays.flatMap((day) => (day.routine?.id ? [day.routine.id] : []));
  if (new Set(routineIds).size !== routineIds.length) {
    throw invalid("A routine can only be assigned to one day");
  }

  for (const day of workoutDays) {
    const routine = day.routine as NonNullable<WeeklyPlanDayInput["routine"]>;
    if (!routine.name.trim()) throw invalid("Every workout day needs a name");
    if (routine.exercises.length === 0) throw invalid("Every workout day needs at least one exercise");

    const names = new Set<string>();
    for (const exercise of routine.exercises) {
      const normalized = normalizeExerciseName(exercise.exerciseName);
      if (!normalized) throw invalid("Every exercise needs a name");
      if (names.has(normalized)) throw invalid("An exercise can only appear once per day");
      names.add(normalized);
    }
  }
}

export async function getWeeklyPlan(userId: string, requestedTimezone?: string) {
  const [user] = await db.select({ timezone: users.timezone }).from(users).where(eq(users.id, userId)).limit(1);
  const timezone = assertTimezone(requestedTimezone || user?.timezone || "UTC");
  const todayDate = localDateKey(new Date(), timezone);
  const todayWeekday = isoWeekday(todayDate);

  const [plan] = await db.select().from(weeklyPlans).where(eq(weeklyPlans.userId, userId)).limit(1);
  if (!plan) return { timezone, todayDate, todayWeekday, plan: null };

  const rows = await db
    .select()
    .from(weeklyPlanDays)
    .where(eq(weeklyPlanDays.planId, plan.id))
    .orderBy(asc(weeklyPlanDays.weekday));

  const routineIds = rows.flatMap((row) => (row.routineId ? [row.routineId] : []));
  const routineRows = routineIds.length
    ? await db
        .select()
        .from(routines)
        .where(and(inArray(routines.id, routineIds), eq(routines.userId, userId)))
    : [];

  const exerciseRows = routineIds.length
    ? await db
        .select({
          id: routineExercises.id,
          routineId: routineExercises.routineId,
          exerciseId: routineExercises.exerciseId,
          position: routineExercises.position,
          targetSets: routineExercises.targetSets,
          targetReps: routineExercises.targetReps,
          targetWeightKg: routineExercises.targetWeightKg,
          name: exercises.name,
        })
        .from(routineExercises)
        .innerJoin(exercises, eq(routineExercises.exerciseId, exercises.id))
        .where(inArray(routineExercises.routineId, routineIds))
        .orderBy(asc(routineExercises.position))
    : [];

  const routineById = new Map(routineRows.map((routine) => [routine.id, routine]));
  const exercisesByRoutine = new Map<string, typeof exerciseRows>();
  for (const exercise of exerciseRows) {
    const list = exercisesByRoutine.get(exercise.routineId) ?? [];
    list.push(exercise);
    exercisesByRoutine.set(exercise.routineId, list);
  }

  const byWeekday = new Map(rows.map((row) => [row.weekday, row]));
  const days = Array.from({ length: 7 }, (_, index) => {
    const weekday = index + 1;
    const row = byWeekday.get(weekday);
    const routine = row?.routineId ? routineById.get(row.routineId) : undefined;
    return {
      weekday,
      routine: routine
        ? {
            id: routine.id,
            name: routine.name,
            exercises: (exercisesByRoutine.get(routine.id) ?? []).map((exercise) => ({
              id: exercise.id,
              exerciseId: exercise.exerciseId,
              name: exercise.name,
              position: exercise.position,
              targetSets: exercise.targetSets,
              targetReps: exercise.targetReps,
              targetWeightKg: exercise.targetWeightKg,
            })),
          }
        : null,
    };
  });

  return {
    timezone,
    todayDate,
    todayWeekday,
    plan: {
      id: plan.id,
      trainingDays: days.filter((day) => day.routine).length,
      updatedAt: plan.updatedAt,
      days,
    },
  };
}

async function writeRoutineExercises(
  client: QueryClient,
  userId: string,
  routineId: string,
  exercisesToWrite: readonly WeeklyPlanExerciseInput[],
) {
  for (let position = 0; position < exercisesToWrite.length; position++) {
    const data = exercisesToWrite[position];
    const exercise = await findOrCreateExercise(userId, data.exerciseName, client);
    await client.insert(routineExercises).values({
      routineId,
      exerciseId: exercise.id,
      position,
      targetSets: data.targetSets ?? null,
      targetReps: data.targetReps?.trim() || null,
      // numeric columns flow as strings through drizzle; boundary converts
      targetWeightKg: data.targetWeightKg != null ? String(data.targetWeightKg) : null,
    });
  }
}

export async function saveWeeklyPlan(userId: string, input: WeeklyPlanInput) {
  validatePlan(input);

  const providedRoutineIds = input.days.flatMap((day) => (day.routine?.id ? [day.routine.id] : []));

  return db.transaction(async (tx) => {
    if (providedRoutineIds.length > 0) {
      const owned = await tx
        .select({ id: routines.id })
        .from(routines)
        .where(and(eq(routines.userId, userId), inArray(routines.id, providedRoutineIds)));
      if (owned.length !== new Set(providedRoutineIds).size) throw new ApiError("Routine not found", 404);
    }

    const [existing] = await tx
      .select()
      .from(weeklyPlans)
      .where(eq(weeklyPlans.userId, userId))
      .limit(1)
      .for("update");

    const [plan] = existing
      ? await tx
          .update(weeklyPlans)
          .set({ updatedAt: new Date() })
          .where(eq(weeklyPlans.id, existing.id))
          .returning()
      : await tx.insert(weeklyPlans).values({ userId }).returning();

    const dayValues: { planId: string; weekday: number; routineId: string | null }[] = [];

    for (const day of input.days) {
      if (!day.routine) {
        dayValues.push({ planId: plan.id, weekday: day.weekday, routineId: null });
        continue;
      }

      let routineId = day.routine.id;
      if (routineId) {
        await tx
          .update(routines)
          .set({ name: day.routine.name.trim(), updatedAt: new Date() })
          .where(and(eq(routines.id, routineId), eq(routines.userId, userId)));
        // Replacing the rows keeps the routine's exercise list atomic and lets
        // targets change even though there is no per-row update endpoint.
        await tx.delete(routineExercises).where(eq(routineExercises.routineId, routineId));
      } else {
        const [created] = await tx
          .insert(routines)
          .values({ userId, name: day.routine.name.trim() })
          .returning();
        routineId = created.id;
      }

      await writeRoutineExercises(tx, userId, routineId, day.routine.exercises);
      dayValues.push({ planId: plan.id, weekday: day.weekday, routineId });
    }

    // The plan is one atomic document: all seven assignments are replaced at once.
    // Removed workout days keep their routines; only the day assignment is dropped.
    await tx.delete(weeklyPlanDays).where(eq(weeklyPlanDays.planId, plan.id));
    await tx.insert(weeklyPlanDays).values(dayValues);

    return { success: true };
  });
}
