/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../..');
const read = (file: string) => fs.readFileSync(path.join(app, file), 'utf8');

const dashboard = read('app/(tabs)/index.tsx');
const workout = read('app/(tabs)/workout.tsx');
const sections = read('src/components/dashboard/DashboardSections.tsx');
const restCard = read('src/components/rest-timer/RestTimerCard.tsx');

describe('UI-09 dashboard and workout shell', () => {
  it('covers dashboard loading, error, empty and offline states', () => {
    expect(sections).toContain('TrainingSkeleton');
    expect(sections).toContain('TrainingErrorState');
    expect(sections).toContain('TrainingEmptyState');
    expect(dashboard).toContain("connectivity === 'offline'");
    expect(dashboard).toContain('TrainingNotice');
  });

  it('keeps the primary workout actions on the dashboard', () => {
    expect(sections).toContain('title="Start workout"');
    expect(sections).toContain('title="Resume workout"');
    expect(sections).toContain('onStart(routine.id)');
    expect(sections).toContain('onResume');
  });

  it('renders active workout progress, sets and rest timer', () => {
    expect(workout).toContain('<Progress');
    expect(workout).toContain('<RestTimerCard />');
    expect(workout).toContain('accessibilityRole="checkbox"');
    expect(workout).toContain('accessibilityState={{ checked: set.completed, disabled: pending }}');
    expect(workout).toContain('title="Finish workout"');
  });

  it('keeps completion behind a confirmation and preserves mutation cache updates', () => {
    expect(workout).toContain("Alert.alert('Finish workout?'");
    expect(workout).toContain('queryKey: dashboardKeys.workouts(userId)');
    expect(workout).toContain('queryKey: weeklyPlanKeys.all(userId)');
    expect(workout).toContain('queryKey: dashboardKeys.weekly(userId)');
    expect(workout).toContain('queryKey: logbookKeys.all(userId)');
  });

  it('uses the UI-07 theme instead of legacy wine tokens and lets the root own the status bar', () => {
    for (const source of [dashboard, workout, sections, restCard]) {
      expect(source).not.toContain('theme/tokens');
      expect(source).not.toContain('StatusBar');
    }
  });
});
