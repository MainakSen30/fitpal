/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../..');
const read = (file: string) => fs.readFileSync(path.join(app, file), 'utf8');

const routines = read('app/(tabs)/routines.tsx');
const detail = read('app/routine/[id].tsx');
const builder = read('app/routine-builder.tsx');
const weekly = read('app/weekly-plan-builder.tsx');
const ui = read('src/components/routines/RoutinesUI.tsx');

describe('UI-10 routines and training management shell', () => {
  it('covers routine list loading, empty, error and offline states', () => {
    expect(routines).toContain('TrainingSkeleton');
    expect(routines).toContain('TrainingEmptyState');
    expect(routines).toContain('TrainingErrorState');
    expect(routines).toContain("connectivity === 'offline'");
  });

  it('keeps routine start, edit, delete and their confirmation', () => {
    expect(routines).toContain('startMutation.mutate(routine.id)');
    expect(routines).toContain('onEdit={');
    expect(routines).toContain('onDelete={() => confirmDelete(routine)}');
    expect(routines).toContain("Alert.alert('Delete routine?'");
    expect(detail).toContain("Alert.alert('Delete routine?'");
    expect(detail).toContain('startMutation.mutate(id)');
  });

  it('keeps routine builder validation and save flow', () => {
    expect(builder).toContain('routineNameError(name)');
    expect(builder).toContain('parseTargets(draft)');
    expect(builder).toContain('hasDuplicateExercise(drafts, rawName)');
    expect(builder).toContain('saveMutation.mutate()');
    expect(builder).toContain('accessibilityLiveRegion="polite"');
  });

  it('keeps weekly plan steps and accessible day toggles without horizontal scrolling', () => {
    expect(weekly).toContain('validateSchedule(trainingDays, days)');
    expect(weekly).toContain('validatePlanDraft(days)');
    expect(weekly).toContain('saveWeeklyPlan(buildWeeklyPlanPayload(days))');
    expect(weekly).toContain('accessibilityRole="switch"');
    expect(weekly).toContain('accessibilityState={{ checked: day.workout }}');
    expect(weekly).not.toContain('<ScrollView');
  });

  it('uses the shared square back control on every routine screen', () => {
    for (const source of [detail, builder, weekly]) {
      expect(source).toContain('<BackButton');
    }
    expect(ui).toContain('componentSizes.touchTarget');
  });

  it('uses UI-07 primitives instead of legacy wine tokens and root-owned status bars', () => {
    for (const source of [routines, detail, builder, weekly, ui]) {
      expect(source).not.toContain('theme/tokens');
      expect(source).not.toContain('StatusBar');
    }
    expect(ui).not.toContain('DashboardUI');
    expect(ui).toContain('hardShadow');
  });
});
