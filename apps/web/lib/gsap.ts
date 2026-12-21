"use client";

import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let registered = false;

/**
 * Registers ScrollTrigger and applies site-wide GSAP defaults once, in the
 * browser only. Call it from client-side animation setup (`useGsap` does this
 * for you) rather than at module scope, so nothing runs while pre-rendering.
 */
export function registerGsap() {
  if (registered || typeof window === "undefined") return;

  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ ease: "power3.out", duration: 0.6 });
  ScrollTrigger.config({ ignoreMobileResize: true });

  registered = true;
}

/** Non-hook check for code that runs outside a component. */
export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export { gsap, ScrollTrigger };
