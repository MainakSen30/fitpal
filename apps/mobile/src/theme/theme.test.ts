/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { borderWidths, hardShadow, radii, resolveLayoutSize, spacing } from "./layout";
import { motion, resolveMotionDuration } from "./motion";
import { clampProgress } from "./progress";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_STORAGE_KEY,
  accentColors,
  loadThemePreference,
  parseStoredThemePreference,
  persistThemePreference,
  resolveTheme,
  resolveThemeName,
  themes,
  type ThemePreferenceStorage,
} from "./theme";
import { fontFamilies, fontFamilyAliases, typography } from "./typography";

function createMemoryStorage(initial: Record<string, string> = {}): ThemePreferenceStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    async getItem(key) {
      return data[key] ?? null;
    },
    async setItem(key, value) {
      data[key] = value;
    },
  };
}

describe("approved theme tokens", () => {
  it("uses the approved light palette with black borders and black shadows", () => {
    expect(themes.light.colors).toMatchObject({
      canvas: "#FAF8F5",
      surface1: "#FFFFFF",
      surface2: "#F1EDE6",
      surface3: "#E6E1D8",
      textPrimary: "#111111",
      textSecondary: "#4A4A4A",
      textMuted: "#575757",
      textDisabled: "#8F8A80",
      borderStrong: "#000000",
      shadow: "#000000",
    });
    expect(themes.light.statusBarStyle).toBe("dark");
  });

  it("uses the approved dark palette with cream borders and cream hard shadows", () => {
    expect(themes.dark.colors).toMatchObject({
      canvas: "#0B0B0B",
      surface1: "#141414",
      surface2: "#1C1C1C",
      surface3: "#262626",
      textPrimary: "#FAF8F5",
      textSecondary: "#C9C5BD",
      textMuted: "#8A8A8A",
      textDisabled: "#5C5C5C",
      borderStrong: "#FAF8F5",
      shadow: "#FAF8F5",
      link: "#6B8AFF",
    });
    expect(themes.dark.statusBarStyle).toBe("light");
  });

  it("maps accent fills to the approved foreground colours", () => {
    for (const theme of [themes.light, themes.dark]) {
      expect(theme.colors.accentPrimary).toBe(accentColors.primary);
      expect(theme.colors.accentSecondary).toBe(accentColors.secondary);
      expect(theme.colors.accentTertiary).toBe(accentColors.tertiary);
      expect(theme.colors.accentHighlight).toBe(accentColors.highlight);
      expect(theme.colors.onAccentPrimary).toBe("#000000");
      expect(theme.colors.onAccentHighlight).toBe("#000000");
      expect(theme.colors.onAccentSecondary).toBe("#000000");
      expect(theme.colors.onAccentTertiary).toBe("#FFFFFF");
    }
  });
});

describe("theme preference", () => {
  it("defaults first-time and unknown stored values to light", () => {
    expect(DEFAULT_THEME_PREFERENCE).toBe("light");
    expect(parseStoredThemePreference(null)).toBe("light");
    expect(parseStoredThemePreference("sepia")).toBe("light");
    expect(parseStoredThemePreference("")).toBe("light");
    expect(parseStoredThemePreference("dark")).toBe("dark");
    expect(parseStoredThemePreference("system")).toBe("system");
    expect(parseStoredThemePreference("light")).toBe("light");
  });

  it("resolves explicit overrides independently of system appearance", () => {
    expect(resolveThemeName("light", "dark")).toBe("light");
    expect(resolveThemeName("dark", "light")).toBe("dark");
    expect(resolveThemeName("dark", null)).toBe("dark");
  });

  it("resolves system preference from the OS colour scheme and defaults unknown to light", () => {
    expect(resolveThemeName("system", "dark")).toBe("dark");
    expect(resolveThemeName("system", "light")).toBe("light");
    expect(resolveThemeName("system", null)).toBe("light");
    expect(resolveThemeName("system", undefined)).toBe("light");
  });

  it("returns stable theme objects so consumers do not churn on re-render", () => {
    expect(resolveTheme("light", "dark")).toBe(themes.light);
    expect(resolveTheme("dark", "light")).toBe(themes.dark);
    expect(resolveTheme("system", "dark")).toBe(themes.dark);
  });

  it("loads and persists the preference under the shared fitpal-theme key", async () => {
    const storage = createMemoryStorage({ [THEME_STORAGE_KEY]: "dark" });
    expect(THEME_STORAGE_KEY).toBe("fitpal-theme");
    expect(await loadThemePreference(storage)).toBe("dark");
    expect(await persistThemePreference(storage, "system")).toBe(true);
    expect(storage.data[THEME_STORAGE_KEY]).toBe("system");
    expect(await loadThemePreference(createMemoryStorage())).toBe("light");
  });

  it("falls back gracefully when storage fails", async () => {
    const failing: ThemePreferenceStorage = {
      async getItem() {
        throw new Error("storage unavailable");
      },
      async setItem() {
        throw new Error("storage unavailable");
      },
    };
    expect(await loadThemePreference(failing)).toBe("light");
    expect(await persistThemePreference(failing, "dark")).toBe(false);
  });
});

describe("typography and font loading contract", () => {
  const variants = [
    "displayXL",
    "display",
    "headline",
    "title",
    "subtitle",
    "item",
    "bodyLarge",
    "body",
    "bodySmall",
    "labelLarge",
    "label",
    "caption",
    "metricXL",
    "metric",
    "metricSmall",
  ] as const;

  it("defines all 15 variants with a loaded family alias and no synthetic fontWeight", () => {
    expect(Object.keys(typography).sort()).toEqual([...variants].sort());
    for (const variant of variants) {
      const style = typography[variant];
      expect(fontFamilyAliases).toContain(style.fontFamily as (typeof fontFamilyAliases)[number]);
      expect(style.fontWeight).toBeUndefined();
      expect(style.fontSize).toBeGreaterThan(0);
      expect(style.lineHeight).toBeGreaterThan(0);
    }
    expect(typography.displayXL.fontFamily).toBe(fontFamilies.display.bold);
    expect(typography.body.fontFamily).toBe(fontFamilies.body.regular);
    expect(typography.metricXL.fontFamily).toBe(fontFamilies.mono.bold);
    expect(typography.caption.fontFamily).toBe(fontFamilies.mono.medium);
  });

  it("wires every alias to an existing static font file", () => {
    const fontsSource = fs.readFileSync(path.resolve(import.meta.dir, "fonts.ts"), "utf8");
    const entries = new Map<string, string>();
    const pattern = /["']([^"']+)["']:\s*require\(["']([^"']+)["']\)/g;
    for (const match of fontsSource.matchAll(pattern)) {
      entries.set(match[1], match[2]);
    }
    expect([...entries.keys()].sort()).toEqual([...fontFamilyAliases].sort());
    for (const relativePath of entries.values()) {
      const absolutePath = path.resolve(import.meta.dir, relativePath);
      expect(fs.existsSync(absolutePath)).toBe(true);
      expect(fs.statSync(absolutePath).size).toBeGreaterThan(10_000);
    }
  });
});

describe("layout, motion and progress tokens", () => {
  it("uses a 4px spacing base, approved border widths and near-zero radii", () => {
    expect(spacing[1]).toBe(4);
    expect(spacing[4]).toBe(16);
    expect(borderWidths).toEqual({ hairline: 1, chip: 2, control: 3, card: 4 });
    expect(radii).toEqual({ none: 0, data: 2 });
  });

  it("builds hard offset shadows using the theme shadow colour", () => {
    expect(hardShadow("lg", "#000000").boxShadow).toBe("4px 4px 0px #000000");
    expect(hardShadow("hero", "#FAF8F5").boxShadow).toBe("8px 8px 0px #FAF8F5");
  });

  it("handles compact, regular and tablet layouts", () => {
    expect(resolveLayoutSize(320)).toBe("compact");
    expect(resolveLayoutSize(359)).toBe("compact");
    expect(resolveLayoutSize(360)).toBe("regular");
    expect(resolveLayoutSize(767)).toBe("regular");
    expect(resolveLayoutSize(768)).toBe("tablet");
  });

  it("zeroes motion durations when reduced motion is enabled", () => {
    expect(resolveMotionDuration("fast", false)).toBe(motion.durations.fast);
    expect(resolveMotionDuration("entrance", false)).toBe(motion.durations.entrance);
    expect(resolveMotionDuration("entrance", true)).toBe(0);
    expect(resolveMotionDuration("normal", true)).toBe(0);
  });

  it("clamps progress values safely", () => {
    expect(clampProgress(-0.4)).toBe(0);
    expect(clampProgress(0)).toBe(0);
    expect(clampProgress(0.42)).toBe(0.42);
    expect(clampProgress(1)).toBe(1);
    expect(clampProgress(2)).toBe(1);
    expect(clampProgress(Number.NaN)).toBe(0);
    expect(clampProgress(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("text contrast", () => {
  function luminance(hex: string): number {
    const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
    const [r, g, b] = channels.map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a: string, b: string): number {
    const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (lighter + 0.05) / (darker + 0.05);
  }

  it("keeps danger text AA-readable on every surface", () => {
    for (const theme of [themes.light, themes.dark]) {
      for (const surface of [
        theme.colors.canvas,
        theme.colors.surface1,
        theme.colors.surface2,
        theme.colors.surface3,
      ]) {
        expect(contrast(theme.colors.stateDangerText, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
