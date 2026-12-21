import type { ReactNode } from "react";

/**
 * A small pixel-faced card that flips into its value. The visual is purely
 * presentational: the front face is decorative and the back keeps the real
 * text in the accessibility tree. GSAP drives the `--flip` custom property.
 */
export function FlipNumber({
  children,
  small = false,
  className = "",
}: {
  children: ReactNode;
  small?: boolean;
  className?: string;
}) {
  return (
    <span data-flip className={`flip-card ${small ? "flip-card--sm" : ""} ${className}`}>
      <span className="flip-face flip-front" aria-hidden="true" />
      <span className="flip-face flip-back">{children}</span>
    </span>
  );
}
