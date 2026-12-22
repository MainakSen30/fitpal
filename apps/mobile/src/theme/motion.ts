/**
 * Restrained motion tokens. Motion never loops for decoration.
 * The standard curve matches --ease-editorial: cubic-bezier(0.22, 1, 0.36, 1).
 */

export const motion = {
  durations: {
    instant: 0,
    fast: 120,
    normal: 180,
    slow: 240,
    entrance: 320,
  },
  easing: {
    standard: [0.22, 1, 0.36, 1] as const,
  },
} as const;

export type MotionDuration = keyof typeof motion.durations;

/** Zero when the user prefers reduced motion. */
export function resolveMotionDuration(duration: MotionDuration, reduceMotion: boolean): number {
  if (reduceMotion) return motion.durations.instant;
  return motion.durations[duration];
}
