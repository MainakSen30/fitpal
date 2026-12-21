"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { DependencyList } from "react";
import { gsap, prefersReducedMotion, registerGsap } from "@/lib/gsap";
import { usePrefersReducedMotion } from "@/lib/motion-environment";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export type GsapContext = {
  gsap: typeof gsap;
  scope: HTMLElement;
};

/**
 * Runs a GSAP setup callback inside a `gsap.context` scoped to the returned
 * ref. The context is reverted on unmount and on dependency change, which also
 * kills every ScrollTrigger created inside it and restores original styles.
 *
 * Reduced motion: the callback is skipped entirely, so markup stays in its
 * final visible state and no content depends on the animation running.
 *
 * Positions measured by ScrollTrigger can shift after late content (fonts,
 * images); call `ScrollTrigger.refresh()` once that content settles.
 *
 * @example
 * const scope = useGsap<HTMLDivElement>(({ gsap, scope }) => {
 *   gsap.from(scope.querySelectorAll("[data-reveal]"), { y: 24, autoAlpha: 0, stagger: 0.08 });
 * }, []);
 */
export function useGsap<T extends HTMLElement = HTMLDivElement>(
  callback: (context: GsapContext) => void,
  deps: DependencyList = [],
) {
  const scope = useRef<T>(null);
  const reducedMotion = usePrefersReducedMotion();

  useIsomorphicLayoutEffect(() => {
    const element = scope.current;
    if (!element || reducedMotion || prefersReducedMotion()) return;

    registerGsap();
    const context = gsap.context(() => {
      callback({ gsap, scope: element });
    }, element);

    return () => context.revert();
  }, [reducedMotion, ...deps]);

  return scope;
}
