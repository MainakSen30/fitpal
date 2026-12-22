/** Clamp a 0..1 progress value; non-finite input reads as empty. */
export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
