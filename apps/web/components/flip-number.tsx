import { Children } from "react";
import type { ReactNode } from "react";

/**
 * Renders a value as a run of small pixel-faced flip cards, one per character.
 * The visual is presentational: the wrapper exposes the full value through
 * `aria-label` and the characters themselves are hidden from assistive tech.
 * GSAP drives each card's `--flip` custom property.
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
  const text = Children.toArray(children).join("");
  const characters = Array.from(text);

  return (
    <span role="img" aria-label={text} className={`flip-number ${className}`}>
      {characters.map((character, index) =>
        character === " " ? (
          <span key={index} aria-hidden="true" className="whitespace-pre">
            {" "}
          </span>
        ) : (
          <span
            key={index}
            data-flip
            aria-hidden="true"
            className={`flip-card ${small ? "flip-card--sm" : ""}`}
          >
            <span className="flip-face flip-front" />
            <span className="flip-face flip-back">{character}</span>
          </span>
        ),
      )}
    </span>
  );
}
