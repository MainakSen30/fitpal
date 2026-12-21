"use client";

import { gsap } from "@/lib/gsap";

/**
 * Arms every flip card at the pixel face and flips it into its value.
 * Must be called inside a GSAP context: the `gsap.set` is reverted on cleanup,
 * which restores the plain, fully visible number.
 */
export function flipReveal(timeline: gsap.core.Timeline, targets: Element[], position?: gsap.Position) {
  if (!targets.length) return;

  gsap.set(targets, { "--flip": 0 });
  timeline.to(
    targets,
    { "--flip": 1, duration: 0.45, stagger: { each: 0.03, from: "random" }, ease: "power2.out" },
    position,
  );
}

type HeroSequenceOptions = {
  /** Direction the product visual enters from. */
  visual?: "left" | "right" | "bottom";
};

/**
 * Shared hero entrance: heading, copy, product visual, then any accent plate.
 * Targets are optional, so pages without a hero visual keep the same timing.
 */
export function featureHeroSequence(scope: HTMLElement, { visual = "right" }: HeroSequenceOptions = {}) {
  const q = gsap.utils.selector(scope);
  const timeline = gsap.timeline({ defaults: { ease: "power3.out" } });

  const heading = q("[data-hero-heading]");
  const mark = q("[data-hero-heading] span");
  const copy = q("[data-hero-copy]");
  const visualTargets = q("[data-hero-visual]");
  const accent = q("[data-hero-accent]");

  if (heading.length) timeline.from(heading, { y: 32, autoAlpha: 0, duration: 0.75 });
  if (mark.length) {
    timeline.from(mark, { backgroundColor: "rgba(0, 0, 0, 0)", duration: 0.6, ease: "power2.out" }, "-=0.4");
  }
  if (copy.length) timeline.from(copy, { y: 16, autoAlpha: 0, duration: 0.6 }, "-=0.45");
  if (visualTargets.length) {
    timeline.from(
      visualTargets,
      {
        x: visual === "left" ? -28 : visual === "right" ? 28 : 0,
        y: visual === "bottom" ? 28 : 0,
        scale: 0.97,
        autoAlpha: 0,
        duration: 0.8,
      },
      "-=0.5",
    );
  }
  if (accent.length) timeline.from(accent, { x: -14, y: -14, autoAlpha: 0, duration: 0.5 }, "-=0.6");

  flipReveal(timeline, q("[data-flip]"), "-=0.45");

  return timeline;
}

type RevealStep = {
  target: string;
  from: gsap.TweenVars;
  position?: gsap.Position;
};

/**
 * Declarative scroll reveal for a section: one timeline and one ScrollTrigger,
 * with each step targeting elements inside the section scope.
 */
export function revealTimeline(scope: HTMLElement, steps: RevealStep[], start = "top 90%") {
  const timeline = gsap.timeline({
    defaults: { ease: "power3.out", duration: 0.6 },
    scrollTrigger: { trigger: scope, start, once: true },
  });

  for (const { target, from, position } of steps) {
    const targets = scope.querySelectorAll(target);
    if (targets.length) timeline.from(targets, from, position);
  }

  flipReveal(timeline, [...scope.querySelectorAll("[data-flip]")], 0);

  return timeline;
}
