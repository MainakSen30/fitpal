import { db } from "../db";
import { workouts, workoutExercises, workoutSets, exercises, users } from "@fitpal/database";
import { eq, and, desc, gte, lt, inArray, sql, isNotNull, or, isNull } from "drizzle-orm";
import { addDays, assertTimezone, localDateKey, weekStart, zonedDayStart } from "../lib/timezone";
import { ApiError } from "../lib/errors";

type Preferences = {
  timezone: string;
  weightUnit: "kg" | "lb";
};

function notFound(entity: string) {
  return new ApiError(`${entity} not found`, 404);
}

function round3(value: number) {
  return Math.round(value * 1000) / 1000;
}

function notNull<T>(value: T | null): value is T {
  return value !== null;
}

/** Unit and timezone come from the account; the device may request a zone while travelling. */
async function getPreferences(userId: string, requestedTimezone?: string): Promise<Preferences> {
  const [user] = await db
    .select({ timezone: users.timezone, unitSystem: users.unitSystem })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return {
    timezone: assertTimezone(requestedTimezone ?? user?.timezone ?? "UTC"),
    weightUnit: user?.unitSystem === "imperial" ? "lb" : "kg",
  };
}

function completedWorkoutCondition(userId: string) {
  return and(
    eq(workouts.userId, userId),
    eq(workouts.status, "completed"),
    isNotNull(workouts.completedAt),
  );
}

/** Exercise progress only counts an exercise that was actually performed. */
function hasCompletedSetCondition() {
  return sql`exists (select 1 from ${workoutSets} where ${workoutSets.workoutExerciseId} = ${workoutExercises.id} and ${workoutSets.completed})`;
}

type PaginationQuery = {
  limit: number;
  cursor?: string;
  startDate?: string;
  endDate?: string;
  exerciseId?: string;
  routineId?: string;
  timezone?: string;
};

type CompletedWorkout = {
  id: string;
  routineId: string | null;
  name: string | null;
  startedAt: string;
  completedAt: string;
  exerciseCount: number;
  completedSetCount: number;
  totalVolumeKg: number;
};

export async function listCompletedWorkouts(userId: string, query: PaginationQuery) {
  const { limit, cursor, startDate, endDate, exerciseId, routineId } = query;
  const { timezone, weightUnit } = await getPreferences(userId, query.timezone);

  const conditions = [completedWorkoutCondition(userId)];

  if (startDate) {
    conditions.push(gte(workouts.completedAt, zonedDayStart(startDate, timezone)));
  }
  if (endDate) {
    conditions.push(lt(workouts.completedAt, zonedDayStart(addDays(endDate, 1), timezone)));
  }
  if (routineId) {
    conditions.push(eq(workouts.routineId, routineId));
  }

  let workoutIds: string[] | undefined;
  if (exerciseId) {
    const matchingExercises = await db
      .select({ workoutId: workoutExercises.workoutId })
      .from(workoutExercises)
      .where(
        and(
          eq(workoutExercises.exerciseId, exerciseId),
          inArray(
            workoutExercises.workoutId,
            db
              .select({ id: workouts.id })
              .from(workouts)
              .where(completedWorkoutCondition(userId)),
          ),
        ),
      );
    workoutIds = matchingExercises.map((row) => row.workoutId);
    if (workoutIds.length === 0) {
      return { workouts: [], nextCursor: null, timezone, weightUnit };
    }
    conditions.push(inArray(workouts.id, workoutIds));
  }

  if (cursor) {
    const [cursorWorkout] = await db
      .select({ completedAt: workouts.completedAt, id: workouts.id })
      .from(workouts)
      .where(and(eq(workouts.id, cursor), completedWorkoutCondition(userId)))
      .limit(1);
    if (!cursorWorkout?.completedAt) throw new ApiError("Invalid cursor", 400);
    conditions.push(
      or(
        lt(workouts.completedAt, cursorWorkout.completedAt),
        and(eq(workouts.completedAt, cursorWorkout.completedAt), lt(workouts.id, cursor)),
      ),
    );
  }

  const workoutList = await db
    .select()
    .from(workouts)
    .where(and(...conditions))
    .orderBy(desc(workouts.completedAt), desc(workouts.id))
    .limit(limit + 1);

  const hasMore = workoutList.length > limit;
  const pageWorkouts = hasMore ? workoutList.slice(0, limit) : workoutList;
  const nextCursor = hasMore ? pageWorkouts[pageWorkouts.length - 1].id : null;

  if (pageWorkouts.length === 0) {
    return { workouts: [], nextCursor: null, timezone, weightUnit };
  }

  const workoutIdsForDetail = pageWorkouts.map((workout) => workout.id);

  const exerciseRows = await db
    .select({
      workoutId: workoutExercises.workoutId,
      id: workoutExercises.id,
      position: workoutExercises.position,
    })
    .from(workoutExercises)
    .where(inArray(workoutExercises.workoutId, workoutIdsForDetail))
    .orderBy(workoutExercises.workoutId, workoutExercises.position);

  const setRows = await db
    .select({
      workoutExerciseId: workoutSets.workoutExerciseId,
      reps: workoutSets.reps,
      weightKg: workoutSets.weightKg,
      completed: workoutSets.completed,
    })
    .from(workoutSets)
    .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
    .where(inArray(workoutExercises.workoutId, workoutIdsForDetail));

  const exercisesByWorkout = new Map<string, typeof exerciseRows>();
  for (const exercise of exerciseRows) {
    const list = exercisesByWorkout.get(exercise.workoutId) ?? [];
    list.push(exercise);
    exercisesByWorkout.set(exercise.workoutId, list);
  }

  const setsByExercise = new Map<string, typeof setRows>();
  for (const set of setRows) {
    const list = setsByExercise.get(set.workoutExerciseId) ?? [];
    list.push(set);
    setsByExercise.set(set.workoutExerciseId, list);
  }

  const result: CompletedWorkout[] = pageWorkouts.map((workout) => {
    const sessionExercises = exercisesByWorkout.get(workout.id) ?? [];
    let completedSetCount = 0;
    let totalVolumeKg = 0;

    for (const exercise of sessionExercises) {
      const sets = setsByExercise.get(exercise.id) ?? [];
      const completedSets = sets.filter((set) => set.completed);
      completedSetCount += completedSets.length;
      for (const set of completedSets) {
        totalVolumeKg += (set.reps ?? 0) * (set.weightKg ? Number.parseFloat(set.weightKg) : 0);
      }
    }

    return {
      id: workout.id,
      routineId: workout.routineId,
      name: workout.name,
      startedAt: workout.startedAt.toISOString(),
      completedAt: workout.completedAt?.toISOString() ?? "",
      exerciseCount: sessionExercises.length,
      completedSetCount,
      totalVolumeKg: round3(totalVolumeKg),
    };
  });

  return { workouts: result, nextCursor, timezone, weightUnit };
}

export async function getWorkoutDetail(
  userId: string,
  workoutId: string,
  requestedTimezone?: string,
) {
  const { timezone, weightUnit } = await getPreferences(userId, requestedTimezone);

  const [workout] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1);

  if (!workout) throw notFound("Workout");
  if (workout.status !== "completed" || !workout.completedAt) {
    throw new ApiError("Workout is not completed", 400);
  }

  const exerciseRows = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(workoutExercises.position);

  const exerciseIds = exerciseRows.map((exercise) => exercise.id);
  const setRows = exerciseIds.length
    ? await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, exerciseIds))
        .orderBy(workoutSets.workoutExerciseId, workoutSets.setNumber)
    : [];

  const setsByExercise = new Map<string, typeof setRows>();
  for (const set of setRows) {
    const list = setsByExercise.get(set.workoutExerciseId) ?? [];
    list.push(set);
    setsByExercise.set(set.workoutExerciseId, list);
  }

  let completedSetCount = 0;
  let totalVolumeKg = 0;
  let totalReps = 0;

  const exercisesResult = exerciseRows.map((exercise) => {
    const sets = (setsByExercise.get(exercise.id) ?? []).map((set) => ({
      setNumber: set.setNumber,
      reps: set.reps,
      weightKg: set.weightKg ? Number.parseFloat(set.weightKg) : null,
      completed: set.completed,
    }));

    const completedSets = sets.filter((set) => set.completed);
    completedSetCount += completedSets.length;
    for (const set of completedSets) {
      totalReps += set.reps ?? 0;
      totalVolumeKg += (set.reps ?? 0) * (set.weightKg ?? 0);
    }

    return {
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      name: exercise.exerciseNameSnapshot,
      position: exercise.position,
      sets,
    };
  });

  const durationMs = workout.completedAt.getTime() - workout.startedAt.getTime();
  const durationMinutes = durationMs >= 0 ? Math.round(durationMs / 60_000) : null;

  return {
    workout: {
      id: workout.id,
      routineId: workout.routineId,
      name: workout.name,
      startedAt: workout.startedAt.toISOString(),
      completedAt: workout.completedAt.toISOString(),
      durationMinutes,
      exerciseCount: exercisesResult.length,
      completedSetCount,
      totalReps,
      totalVolumeKg: round3(totalVolumeKg),
    },
    exercises: exercisesResult,
    timezone,
    weightUnit,
  };
}

type ExercisePerformanceSet = {
  setNumber: number;
  reps: number | null;
  weightKg: number | null;
  completed: boolean;
};

type ExercisePerformanceSession = {
  workoutId: string;
  workoutName: string | null;
  completedAt: string;
  exerciseName: string;
  sets: ExercisePerformanceSet[];
  heaviestWeightKg: number | null;
  totalReps: number;
  completedSets: number;
  volumeKg: number;
};

export async function getExercisePerformance(
  userId: string,
  exerciseId: string,
  limit: number,
  requestedTimezone?: string,
) {
  const { timezone, weightUnit } = await getPreferences(userId, requestedTimezone);

  const [exercise] = await db
    .select()
    .from(exercises)
    .where(
      and(
        eq(exercises.id, exerciseId),
        or(eq(exercises.userId, userId), isNull(exercises.userId)),
      ),
    )
    .limit(1);

  if (!exercise) throw notFound("Exercise");

  const sessionRows = await db
    .select({
      workoutExerciseId: workoutExercises.id,
      workoutId: workoutExercises.workoutId,
      workoutName: workouts.name,
      exerciseNameSnapshot: workoutExercises.exerciseNameSnapshot,
      completedAt: workouts.completedAt,
    })
    .from(workoutExercises)
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(
      and(
        eq(workoutExercises.exerciseId, exerciseId),
        eq(workouts.userId, userId),
        eq(workouts.status, "completed"),
        isNotNull(workouts.completedAt),
        hasCompletedSetCondition(),
      ),
    )
    .orderBy(desc(workouts.completedAt), desc(workouts.id))
    .limit(limit);

  if (sessionRows.length === 0) {
    return {
      exercise: { id: exercise.id, name: exercise.name },
      sessions: [] as ExercisePerformanceSession[],
      timezone,
      weightUnit,
    };
  }

  const workoutExerciseIds = sessionRows.map((row) => row.workoutExerciseId);
  const setRows = await db
    .select()
    .from(workoutSets)
    .where(inArray(workoutSets.workoutExerciseId, workoutExerciseIds))
    .orderBy(workoutSets.workoutExerciseId, workoutSets.setNumber);

  const setsByExercise = new Map<string, typeof setRows>();
  for (const set of setRows) {
    const list = setsByExercise.get(set.workoutExerciseId) ?? [];
    list.push(set);
    setsByExercise.set(set.workoutExerciseId, list);
  }

  const sessions: ExercisePerformanceSession[] = sessionRows.map((row) => {
    if (!row.completedAt) throw new Error("Completed workout is missing completedAt");
    const sets: ExercisePerformanceSet[] = (setsByExercise.get(row.workoutExerciseId) ?? []).map(
      (set) => ({
        setNumber: set.setNumber,
        reps: set.reps,
        weightKg: set.weightKg ? Number.parseFloat(set.weightKg) : null,
        completed: set.completed,
      }),
    );

    const completedSets = sets.filter((set) => set.completed);
    let heaviestWeightKg: number | null = null;
    let totalReps = 0;
    let volumeKg = 0;

    for (const set of completedSets) {
      const reps = set.reps ?? 0;
      const weightKg = set.weightKg ?? 0;
      totalReps += reps;
      volumeKg += reps * weightKg;
      if (set.weightKg !== null && reps > 0 && (heaviestWeightKg === null || set.weightKg > heaviestWeightKg)) {
        heaviestWeightKg = set.weightKg;
      }
    }

    return {
      workoutId: row.workoutId,
      workoutName: row.workoutName,
      completedAt: row.completedAt.toISOString(),
      exerciseName: row.exerciseNameSnapshot,
      sets,
      heaviestWeightKg: heaviestWeightKg === null ? null : round3(heaviestWeightKg),
      totalReps,
      completedSets: completedSets.length,
      volumeKg: round3(volumeKg),
    };
  });

  return {
    exercise: { id: exercise.id, name: exercise.name },
    sessions,
    timezone,
    weightUnit,
  };
}

type PersonalRecordType = "heaviest_set" | "highest_reps" | "highest_volume" | "estimated_1rm";

type PersonalRecord = {
  exerciseId: string | null;
  exerciseName: string;
  recordType: PersonalRecordType;
  value: number;
  unit: "kg" | "reps";
  achievedAt: string;
  workoutId: string;
  setNumber: number | null;
  reps: number | null;
  weightKg: number | null;
};

function estimate1RM(weightKg: number, reps: number): number | null {
  if (weightKg <= 0 || reps < 1 || reps > 12) return null;
  return round3(weightKg * (1 + reps / 30));
}

export async function getPersonalRecords(userId: string, requestedTimezone?: string) {
  const { timezone, weightUnit } = await getPreferences(userId, requestedTimezone);

  const rows = await db
    .select({
      workoutExerciseId: workoutExercises.id,
      exerciseId: workoutExercises.exerciseId,
      exerciseName: workoutExercises.exerciseNameSnapshot,
      workoutId: workouts.id,
      completedAt: workouts.completedAt,
      setNumber: workoutSets.setNumber,
      reps: workoutSets.reps,
      weightKg: workoutSets.weightKg,
    })
    .from(workoutSets)
    .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(
      and(
        eq(workouts.userId, userId),
        eq(workouts.status, "completed"),
        isNotNull(workouts.completedAt),
        eq(workoutSets.completed, true),
      ),
    )
    .orderBy(workouts.completedAt, workoutExercises.position, workoutSets.setNumber);

  type Row = (typeof rows)[number];
  const rowsByExercise = new Map<string, Row[]>();
  for (const row of rows) {
    const key = row.exerciseId ?? row.exerciseName;
    const list = rowsByExercise.get(key) ?? [];
    list.push(row);
    rowsByExercise.set(key, list);
  }

  const records: PersonalRecord[] = [];

  for (const exerciseRows of rowsByExercise.values()) {
    const exerciseId = exerciseRows[0].exerciseId;
    const exerciseName = exerciseRows[0].exerciseName;

    type SetAchievement = {
      weightKg: number;
      reps: number;
      workoutId: string;
      setNumber: number;
      achievedAt: string;
    };

    let heaviestSet: SetAchievement | null = null;
    let repRecord: SetAchievement | null = null;
    let bestEstimated1RM: { value: number; set: SetAchievement } | null = null;
    let bestVolume: { volumeKg: number; workoutId: string; achievedAt: string } | null = null;

    const volumeBySession = new Map<string, { volumeKg: number; workoutId: string; achievedAt: string }>();

    for (const row of exerciseRows) {
      if (!row.completedAt) continue;
      const completedAt = row.completedAt.toISOString();
      const reps = row.reps ?? 0;
      const weightKg = row.weightKg ? Number.parseFloat(row.weightKg) : 0;

      if (reps <= 0) continue;

      if (weightKg > 0) {
        const achievement: SetAchievement = {
          weightKg,
          reps,
          workoutId: row.workoutId,
          setNumber: row.setNumber,
          achievedAt: completedAt,
        };

        if (
          !heaviestSet ||
          weightKg > heaviestSet.weightKg ||
          (weightKg === heaviestSet.weightKg && reps > heaviestSet.reps)
        ) {
          heaviestSet = achievement;
        }

        const estimated = estimate1RM(weightKg, reps);
        if (estimated !== null && (!bestEstimated1RM || estimated > bestEstimated1RM.value)) {
          bestEstimated1RM = { value: estimated, set: achievement };
        }

        // The same exercise can appear more than once in a session; volume belongs to the workout.
        const sessionKey = row.workoutId;
        const session = volumeBySession.get(sessionKey) ?? {
          volumeKg: 0,
          workoutId: row.workoutId,
          achievedAt: completedAt,
        };
        session.volumeKg += reps * weightKg;
        volumeBySession.set(sessionKey, session);
      } else {
        const achievement: SetAchievement = {
          weightKg,
          reps,
          workoutId: row.workoutId,
          setNumber: row.setNumber,
          achievedAt: completedAt,
        };
        if (!repRecord || reps > repRecord.reps) repRecord = achievement;
      }
    }

    // Rep PRs are only comparable at a similar load, not against a much lighter set.
    if (heaviestSet) {
      const comparableFloor = heaviestSet.weightKg * 0.9;
      for (const row of exerciseRows) {
        if (!row.completedAt || !row.weightKg) continue;
        const reps = row.reps ?? 0;
        const weightKg = Number.parseFloat(row.weightKg);
        if (reps <= 0 || weightKg < comparableFloor) continue;
        if (!repRecord || reps > repRecord.reps || (reps === repRecord.reps && weightKg > repRecord.weightKg)) {
          repRecord = {
            weightKg,
            reps,
            workoutId: row.workoutId,
            setNumber: row.setNumber,
            achievedAt: row.completedAt.toISOString(),
          };
        }
      }
    }

    for (const session of volumeBySession.values()) {
      if (session.volumeKg <= 0) continue;
      if (!bestVolume || session.volumeKg > bestVolume.volumeKg) {
        bestVolume = {
          volumeKg: round3(session.volumeKg),
          workoutId: session.workoutId,
          achievedAt: session.achievedAt,
        };
      }
    }

    if (heaviestSet) {
      records.push({
        exerciseId,
        exerciseName,
        recordType: "heaviest_set",
        value: round3(heaviestSet.weightKg),
        unit: "kg",
        achievedAt: heaviestSet.achievedAt,
        workoutId: heaviestSet.workoutId,
        setNumber: heaviestSet.setNumber,
        reps: heaviestSet.reps,
        weightKg: round3(heaviestSet.weightKg),
      });
    }

    if (repRecord) {
      records.push({
        exerciseId,
        exerciseName,
        recordType: "highest_reps",
        value: repRecord.reps,
        unit: "reps",
        achievedAt: repRecord.achievedAt,
        workoutId: repRecord.workoutId,
        setNumber: repRecord.setNumber,
        reps: repRecord.reps,
        weightKg: repRecord.weightKg > 0 ? round3(repRecord.weightKg) : null,
      });
    }

    if (bestVolume) {
      records.push({
        exerciseId,
        exerciseName,
        recordType: "highest_volume",
        value: bestVolume.volumeKg,
        unit: "kg",
        achievedAt: bestVolume.achievedAt,
        workoutId: bestVolume.workoutId,
        setNumber: null,
        reps: null,
        weightKg: null,
      });
    }

    if (bestEstimated1RM) {
      records.push({
        exerciseId,
        exerciseName,
        recordType: "estimated_1rm",
        value: bestEstimated1RM.value,
        unit: "kg",
        achievedAt: bestEstimated1RM.set.achievedAt,
        workoutId: bestEstimated1RM.set.workoutId,
        setNumber: bestEstimated1RM.set.setNumber,
        reps: bestEstimated1RM.set.reps,
        weightKg: round3(bestEstimated1RM.set.weightKg),
      });
    }
  }

  const typeOrder: Record<PersonalRecordType, number> = {
    heaviest_set: 0,
    highest_reps: 1,
    highest_volume: 2,
    estimated_1rm: 3,
  };
  records.sort(
    (a, b) => a.exerciseName.localeCompare(b.exerciseName) || typeOrder[a.recordType] - typeOrder[b.recordType],
  );

  return { records, timezone, weightUnit };
}

type OverviewWeek = {
  weekStart: string;
  workouts: number;
  activeDays: number;
  completedSets: number;
  volumeKg: number;
};

export async function getLogbookOverview(userId: string, requestedTimezone?: string) {
  const { timezone, weightUnit } = await getPreferences(userId, requestedTimezone);

  const [totalsRow] = await db
    .select({
      completedSets: sql<number>`count(*)`.mapWith(Number),
      totalReps: sql<number>`coalesce(sum(${workoutSets.reps}), 0)`.mapWith(Number),
      totalVolumeKg: sql<number>`coalesce(sum(${workoutSets.reps} * ${workoutSets.weightKg}), 0)`.mapWith(Number),
    })
    .from(workoutSets)
    .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(
      and(
        eq(workouts.userId, userId),
        eq(workouts.status, "completed"),
        isNotNull(workouts.completedAt),
        eq(workoutSets.completed, true),
      ),
    );

  const completedWorkoutRows = await db
    .select({ id: workouts.id, completedAt: workouts.completedAt })
    .from(workouts)
    .where(completedWorkoutCondition(userId))
    .orderBy(workouts.completedAt);

  const activeDays = new Set(
    completedWorkoutRows
      .map((workout) => workout.completedAt)
      .filter(notNull)
      .map((completedAt) => localDateKey(completedAt, timezone)),
  );

  const currentWeekStart = weekStart(localDateKey(new Date(), timezone));
  const firstWeekStart = addDays(currentWeekStart, -11 * 7);
  const windowStart = zonedDayStart(firstWeekStart, timezone);
  const windowEnd = zonedDayStart(addDays(currentWeekStart, 7), timezone);

  const windowWorkouts = await db
    .select({ id: workouts.id, completedAt: workouts.completedAt })
    .from(workouts)
    .where(
      and(
        completedWorkoutCondition(userId),
        gte(workouts.completedAt, windowStart),
        lt(workouts.completedAt, windowEnd),
      ),
    );

  const weekByStart = new Map<string, OverviewWeek>();
  for (let index = 0; index < 12; index++) {
    const key = addDays(firstWeekStart, index * 7);
    weekByStart.set(key, {
      weekStart: key,
      workouts: 0,
      activeDays: 0,
      completedSets: 0,
      volumeKg: 0,
    });
  }

  if (windowWorkouts.length > 0) {
    const workoutIds = windowWorkouts.map((workout) => workout.id);
    const setRows = await db
      .select({
        workoutId: workoutExercises.workoutId,
        reps: workoutSets.reps,
        weightKg: workoutSets.weightKg,
      })
      .from(workoutSets)
      .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
      .where(and(inArray(workoutExercises.workoutId, workoutIds), eq(workoutSets.completed, true)));

    const setsByWorkout = new Map<string, number>();
    const volumeByWorkout = new Map<string, number>();
    for (const set of setRows) {
      setsByWorkout.set(set.workoutId, (setsByWorkout.get(set.workoutId) ?? 0) + 1);
      const volume = (set.reps ?? 0) * (set.weightKg ? Number.parseFloat(set.weightKg) : 0);
      volumeByWorkout.set(set.workoutId, (volumeByWorkout.get(set.workoutId) ?? 0) + volume);
    }

    const daysByWeek = new Map<string, Set<string>>();
    for (const workout of windowWorkouts) {
      if (!workout.completedAt) continue;
      const day = localDateKey(workout.completedAt, timezone);
      const week = weekStart(day);
      const bucket = weekByStart.get(week);
      if (!bucket) continue;
      bucket.workouts += 1;
      bucket.completedSets += setsByWorkout.get(workout.id) ?? 0;
      bucket.volumeKg = round3(bucket.volumeKg + (volumeByWorkout.get(workout.id) ?? 0));
      const days = daysByWeek.get(week) ?? new Set<string>();
      days.add(day);
      daysByWeek.set(week, days);
      bucket.activeDays = days.size;
    }
  }

  const weeks = [...weekByStart.values()];

  return {
    totals: {
      completedWorkouts: completedWorkoutRows.length,
      activeDays: activeDays.size,
      completedSets: totalsRow?.completedSets ?? 0,
      totalReps: totalsRow?.totalReps ?? 0,
      totalVolumeKg: round3(totalsRow?.totalVolumeKg ?? 0),
    },
    weeks,
    timezone,
    weightUnit,
  };
}

export async function getExerciseList(userId: string, requestedTimezone?: string) {
  const { timezone, weightUnit } = await getPreferences(userId, requestedTimezone);

  const exerciseRows = await db
    .select({
      exerciseId: workoutExercises.exerciseId,
      exerciseNameSnapshot: workoutExercises.exerciseNameSnapshot,
    })
    .from(workoutExercises)
    .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
    .where(and(completedWorkoutCondition(userId), hasCompletedSetCondition()));

  const byId = new Map<string, string>();
  for (const exercise of exerciseRows) {
    if (exercise.exerciseId && !byId.has(exercise.exerciseId)) {
      byId.set(exercise.exerciseId, exercise.exerciseNameSnapshot);
    }
  }

  const result = [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { exercises: result, timezone, weightUnit };
}
