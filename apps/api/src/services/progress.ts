import { isoToDateOnly } from "@fitpal/shared";
import { db } from "../db";
import { workouts, workoutExercises, workoutSets, users } from "@fitpal/database";
import { eq, and, gte, lt } from "drizzle-orm";
import { addDays, assertTimezone, localDateKey, weekStart, zonedDayStart } from "../lib/timezone";

export function getWeekBounds(date: Date, tz = "UTC") {
  const timezone = assertTimezone(tz);
  const startKey = weekStart(localDateKey(date, timezone));
  return {
    start: zonedDayStart(startKey, timezone),
    end: zonedDayStart(addDays(startKey, 7), timezone),
  };
}

function kgToLb(kg: number) {
  return kg * 2.2046226218;
}

export async function getWeeklyProgress(userId: string, weekStartDate?: string, requestedTimezone?: string) {
  // users holds the canonical preferences; profiles keeps legacy columns.
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const weightUnit = user?.unitSystem === "imperial" ? "lb" : "kg";
  const timezone = requestedTimezone ? assertTimezone(requestedTimezone) : assertTimezone(user?.timezone ?? "UTC");

  const startKey = weekStart(weekStartDate ?? localDateKey(new Date(), timezone));
  const endKey = addDays(startKey, 7);
  const start = zonedDayStart(startKey, timezone);
  const end = zonedDayStart(endKey, timezone);

  // Previous week
  const prevStart = zonedDayStart(addDays(startKey, -7), timezone);
  const prevEnd = start;

  // Get completed workouts in current week
  const currentWorkouts = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, userId), eq(workouts.status, "completed"), gte(workouts.completedAt, start), lt(workouts.completedAt, end)));

  const prevWorkouts = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.userId, userId), eq(workouts.status, "completed"), gte(workouts.completedAt, prevStart), lt(workouts.completedAt, prevEnd)));

  // Calculate metrics for current week
  let totalSets = 0;
  let totalVolumeKg = 0;
  const trainingDays = new Set<string>();
  const exerciseStats = new Map<string, { name: string; sets: number; volumeKg: number }>();

  for (const workout of currentWorkouts) {
    if (workout.completedAt) {
      trainingDays.add(localDateKey(workout.completedAt, timezone));
    }

    const exs = await db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, workout.id));
    for (const ex of exs) {
      const sets = await db.select().from(workoutSets).where(eq(workoutSets.workoutExerciseId, ex.id));
      const completedSets = sets.filter((s) => s.completed);
      totalSets += completedSets.length;

      let exVolumeKg = 0;
      for (const s of completedSets) {
        const reps = s.reps || 0;
        const weightKg = s.weightKg ? Number.parseFloat(s.weightKg) : 0;
        exVolumeKg += reps * weightKg;
        totalVolumeKg += reps * weightKg;
      }

      const key = ex.exerciseId || ex.exerciseNameSnapshot;
      const existing = exerciseStats.get(key) || { name: ex.exerciseNameSnapshot, sets: 0, volumeKg: 0 };
      existing.sets += completedSets.length;
      existing.volumeKg += exVolumeKg;
      exerciseStats.set(key, existing);
    }
  }

  // Previous week volume
  let prevTotalVolumeKg = 0;
  for (const workout of prevWorkouts) {
    const exs = await db.select().from(workoutExercises).where(eq(workoutExercises.workoutId, workout.id));
    for (const ex of exs) {
      const sets = await db.select().from(workoutSets).where(eq(workoutSets.workoutExerciseId, ex.id));
      for (const s of sets.filter((s) => s.completed)) {
        const reps = s.reps || 0;
        const weightKg = s.weightKg ? Number.parseFloat(s.weightKg) : 0;
        prevTotalVolumeKg += reps * weightKg;
      }
    }
  }

  const convertVolume = (kg: number) => (weightUnit === "lb" ? kgToLb(kg) : kg);

  const exercises = Array.from(exerciseStats.values()).map((e) => ({
    name: e.name,
    sets: e.sets,
    volume: Math.round(convertVolume(e.volumeKg) * 100) / 100,
  }));

  return {
    weekStart: isoToDateOnly(startKey),
    weekEnd: isoToDateOnly(addDays(startKey, 6)),
    weightUnit,
    timezone,
    current: {
      completedWorkouts: currentWorkouts.length,
      activeDays: trainingDays.size,
      totalSets,
      totalVolume: Math.round(convertVolume(totalVolumeKg) * 100) / 100,
    },
    previous: {
      completedWorkouts: prevWorkouts.length,
      totalVolume: Math.round(convertVolume(prevTotalVolumeKg) * 100) / 100,
    },
    comparison: {
      workoutsChange: currentWorkouts.length - prevWorkouts.length,
      volumeChange: Math.round((convertVolume(totalVolumeKg) - convertVolume(prevTotalVolumeKg)) * 100) / 100,
    },
    exercises,
  };
}
