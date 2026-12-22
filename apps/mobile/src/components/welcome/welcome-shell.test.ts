/// <reference types="bun-types" />
import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../..');
const read = (file: string) => fs.readFileSync(path.join(app, file), 'utf8');

const welcome = read('app/(auth)/welcome.tsx');
const layout = read('app/_layout.tsx');
const index = read('app/index.tsx');
const pkg = read('package.json');

describe('welcome experience shell', () => {
  it('renders the choice immediately for returning signed-out users', () => {
    expect(welcome).toContain(
      "useState<'intro' | 'choice'>(completed ? 'choice' : 'intro')",
    );
    expect(welcome).toContain('complete();');
  });

  it('guards duplicate completion and navigation', () => {
    expect(welcome).toContain('if (finished.current) return;');
    expect(welcome).toContain('finished.current = true;');
  });

  it('keeps skip and reduced motion from trapping the user', () => {
    expect(welcome).toContain('accessibilityLabel="Skip introduction"');
    expect(welcome).toContain('sequence.current?.stop();');
    expect(welcome).toContain('if (reducedMotion) {');
    expect(welcome).toContain('finish();');
  });

  it('sends both choice actions into the existing auth flows', () => {
    expect(welcome).toContain("router.push('/(auth)/signup')");
    expect(welcome).toContain("router.push('/(auth)/login')");
  });

  it('hydrates the welcome flag before navigating and keeps session policy', () => {
    expect(layout).toContain('!welcome.hydrated');
    expect(index).toContain('UNAUTHENTICATED_ENTRY');
    expect(index).toContain('getRootIndexRedirect');
  });

  it('keeps the fixed-black intro status bar light and finishes onboarding for signed-in users', () => {
    expect(welcome).toContain('<StatusBar style="light" />');
    expect(layout).toContain('boundary.kind === "verified"');
    expect(layout).toContain('welcome.complete()');
  });

  it('waits for reduced-motion detection and resets the finished guard per intro', () => {
    expect(welcome).toContain('motionResolved');
    expect(welcome).toContain('finished.current = false;');
  });

  it('keeps the replay control development-only and scoped to the welcome key', () => {
    expect(welcome).toContain("params.replay !== '1'");
    expect(welcome).toContain('DevSettings.reload()');
    expect(welcome).toContain('reset()');
  });

  it('adds no animation dependency and keeps preview tooling out of production', () => {
    expect(pkg).not.toContain('react-native-reanimated');
    expect(pkg).not.toContain('"gsap"');
    expect(pkg).not.toContain('"three"');
    expect(fs.existsSync(path.join(app, 'app/__welcome-preview.tsx'))).toBe(false);
  });
});
