/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "../../..");
const control = fs.readFileSync(
  path.join(root, "src/components/settings/AppearanceControl.tsx"),
  "utf8",
);
const preferences = fs.readFileSync(
  path.join(root, "app/profile/preferences.tsx"),
  "utf8",
);

describe("appearance preference control wiring", () => {
  it("offers Light, Dark and System and calls ThemeProvider setPreference", () => {
    expect(control).toContain("useThemePreference");
    expect(control).toContain("setPreference(option.value)");
    expect(control).toContain('value: "light"');
    expect(control).toContain('value: "dark"');
    expect(control).toContain('value: "system"');
  });

  it("exposes accessible radio semantics and shows the current selection", () => {
    expect(control).toContain('accessibilityRole="radiogroup"');
    expect(control).toContain('accessibilityRole="radio"');
    expect(control).toContain(
      "accessibilityState={{ checked: active, selected: active }}",
    );
    expect(control).toContain("Selected:");
  });

  it("is mounted in the preferences settings entry", () => {
    expect(preferences).toContain(
      'import { AppearanceControl } from "../../src/components/settings/AppearanceControl"',
    );
    expect(preferences).toContain("<AppearanceControl />");
  });
});
