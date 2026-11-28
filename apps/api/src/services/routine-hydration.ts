import {
  workouts,
  workoutExercises,
  workoutSets,
  type Exercise,
  type RoutineExercise,
} from "@fitpal/database";
import type { db } from "../db";

/** A global database handle or a transaction from db.transaction(). */
export type RoutineHydrationClient = Pick<typeof db, "insert">;

type HydratedRoutineExercise = Pick<
  RoutineExercise,
  "exerciseId" | "position" | "targetSets" | "targetReps" | "targetWeightKg"
> & { exercise?: Pick<Exercise, "name"> | null };

/** Only an integer string is safe for the integer reps column; ranges stay null. */
export function targetRepsToSetReps(targetReps: string | null | undefined): number | null {
  if (targetReps == null) return null;
  const trimmed = targetReps.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Create a workout from an already-loaded, ordered routine. The caller owns
 * routine lookup, authorization, and the transaction; this helper only writes
 * through the supplied executor and never opens a transaction of its own.
 */
export async function createHydratedRoutineWorkout(
  client: RoutineHydrationClient,
  userId: string,
  routine: { id: string; name: string },
  exercises: readonly HydratedRoutineExercise[],
  options: { name?: string | null } = {},
) {
  const [workout] = await client
    .insert(workouts)
    .values({
      userId,
      routineId: routine.id,
      name: options.name === undefined ? routine.name : options.name,
      status: "in_progress",
    })
    .returning();

  for (const routineExercise of exercises) {
    const [workoutExercise] = await client
      .insert(workoutExercises)
      .values({
        workoutId: workout.id,
        exerciseId: routineExercise.exerciseId,
        exerciseNameSnapshot: routineExercise.exercise?.name ?? "",
        position: routineExercise.position,
      })
      .returning();

    if (!routineExercise.targetSets || routineExercise.targetSets <= 0) continue;

    const reps = targetRepsToSetReps(routineExercise.targetReps);
    for (let setNumber = 1; setNumber <= routineExercise.targetSets; setNumber++) {
      await client.insert(workoutSets).values({
        workoutExerciseId: workoutExercise.id,
        setNumber,
        reps,
        // numeric columns flow as strings through drizzle; preserve the
        // routine value without parsing or rounding it
        weightKg: routineExercise.targetWeightKg ?? null,
        completed: false,
      });
    }
  }

  return workout;
}
