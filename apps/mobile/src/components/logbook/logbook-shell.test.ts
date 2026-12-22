/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../..');
const read = (file: string) => fs.readFileSync(path.join(app, file), 'utf8');

const overview = read('app/(tabs)/logbook.tsx');
const detail = read('app/logbook/[id].tsx');
const exercises = read('app/logbook/exercises.tsx');
const exercise = read('app/logbook/exercise/[id].tsx');
const records = read('app/logbook/records.tsx');
const ui = read('src/components/logbook/LogbookUI.tsx');

describe('UI-11 logbook and history shell', () => {
  it('covers logbook loading, error, empty, offline, filtering and pagination', () => {
    expect(overview).toContain('TrainingSkeleton');
    expect(overview).toContain('TrainingErrorState');
    expect(overview).toContain('TrainingEmptyState');
    expect(overview).toContain("connectivity === 'offline'");
    expect(overview).toContain('setDateFilter');
    expect(overview).toContain('fetchNextPage');
    expect(overview).toContain('ExerciseFilterModal');
  });

  it('keeps workout history detail read-only', () => {
    expect(detail).toContain('fetchLogbookWorkoutDetail');
    expect(detail).not.toContain('useMutation');
    expect(detail).not.toContain('updateWorkoutSet');
    expect(detail).not.toContain('addWorkoutSet');
    expect(detail).toContain('/logbook/exercise/');
  });

  it('preserves exercise history trend, comparison, chart and session links', () => {
    expect(exercise).toContain('classifyTrend');
    expect(exercise).toContain('compareSessions');
    expect(exercise).toContain('buildExerciseChart');
    expect(exercise).toContain('MiniBarChart');
    expect(exercise).toContain('session.workoutId');
    expect(exercises).toContain('filterExercises(exercises, query)');
  });

  it('preserves grouped records and the 1RM explanation', () => {
    expect(records).toContain('groupRecordsByExercise(records)');
    expect(records).toContain('<RecordRow');
    expect(records).toContain('Estimated 1RM');
  });

  it('uses UI-07 primitives and retires the legacy DashboardUI', () => {
    for (const source of [overview, detail, exercises, exercise, records, ui]) {
      expect(source).not.toContain('theme/tokens');
      expect(source).not.toContain('StatusBar');
      expect(source).not.toContain('DashboardUI');
    }
    expect(ui).toContain('useTheme');
    expect(ui).toContain('componentSizes.touchTarget');
    expect(fs.existsSync(path.join(app, 'src/components/dashboard/DashboardUI.tsx'))).toBe(false);
  });
});
