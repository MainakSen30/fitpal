import { ApiError } from "../lib/errors";

const INT_MIN = -2_147_483_648;
export const MAX_INTEGER = 2_147_483_647;

/** Append after the highest value; never derive an allocation from row count. */
export function nextNumber(max: number | undefined, first: number) {
  if (max === undefined) return first;
  if (max >= MAX_INTEGER) throw new ApiError("Numbering exhausted", 409);
  return max + 1;
}

/**
 * Temporary positions for a two-phase reorder. The parent row is locked by the
 * caller, so these only need to avoid values that exist or are requested now.
 */
export function temporaryPositions(existingPositions: number[], targetPositions: number[]) {
  const reserved = [...new Set([...existingPositions, ...targetPositions])].sort((a, b) => a - b);
  const count = targetPositions.length;
  let previous = INT_MIN - 1;

  for (const position of reserved) {
    const start = previous + 1;
    if (position - start >= count) return range(start, count);
    previous = position;
  }

  const start = reserved.length ? reserved[reserved.length - 1] + 1 : INT_MIN;
  if (start <= MAX_INTEGER && MAX_INTEGER - start + 1 >= count) return range(start, count);
  throw new ApiError("Unable to reorder", 409);
}

function range(start: number, count: number) {
  return Array.from({ length: count }, (_, index) => start + index);
}
