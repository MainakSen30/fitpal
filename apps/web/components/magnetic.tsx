"use client";

import type { ReactNode } from "react";
import { useFinePointer } from "@/lib/motion-environment";
import { useGsap } from "@/lib/use-gsap";

/**
 * Pulls its child a fraction of the way toward the pointer. Mouse-only:
 * touch devices and reduced-motion users get the untouched child.
 */
export function Magnetic({
  children,
  strength = 0.2,
  className = "",
}: {
  children: ReactNode;
  strength?: number;
  className?: string;
}) {
  const finePointer = useFinePointer();

  const scope = useGsap<HTMLSpanElement>(
    ({ gsap, scope }) => {
      if (!finePointer) return;

      const xTo = gsap.quickTo(scope, "x", { duration: 0.4, ease: "power3.out" });
      const yTo = gsap.quickTo(scope, "y", { duration: 0.4, ease: "power3.out" });

      const onMove = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        const rect = scope.getBoundingClientRect();
        xTo((event.clientX - rect.left - rect.width / 2) * strength);
        yTo((event.clientY - rect.top - rect.height / 2) * strength);
      };

      const onLeave = () => {
        xTo(0);
        yTo(0);
      };

      scope.addEventListener("pointermove", onMove);
      scope.addEventListener("pointerleave", onLeave);

      return () => {
        scope.removeEventListener("pointermove", onMove);
        scope.removeEventListener("pointerleave", onLeave);
      };
    },
    [finePointer, strength],
  );

  return (
    <span ref={scope} className={`inline-block ${className}`}>
      {children}
    </span>
  );
}
