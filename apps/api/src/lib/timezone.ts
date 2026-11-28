import { ApiError } from "./errors";

/** Intl is the only timezone source needed; unknown zones are a client error. */
export function assertTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    throw new ApiError("Invalid timezone", 400);
  }
}

export function localDateKey(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dateKeyToUtc(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function utcToDateKey(milliseconds: number): string {
  return new Date(milliseconds).toISOString().slice(0, 10);
}

export function addDays(key: string, days: number): string {
  return utcToDateKey(dateKeyToUtc(key) + days * DAY_MS);
}

/** Monday-based week start in calendar days, independent of the host timezone. */
export function weekStart(key: string): string {
  const weekday = new Date(dateKeyToUtc(key)).getUTCDay();
  return addDays(key, weekday === 0 ? -6 : 1 - weekday);
}

const ISO_DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoDateKeyToUtc(key: string) {
  const match = ISO_DATE_KEY_PATTERN.exec(key);
  if (!match) throw new ApiError("Invalid date", 400);
  const [year, month, day] = match.slice(1).map(Number);
  const utc = Date.UTC(year, month - 1, day);
  if (Number.isNaN(utc) || new Date(utc).toISOString().slice(0, 10) !== key) {
    throw new ApiError("Invalid date", 400);
  }
  return utc;
}

function localWallTimeAsUtc(instant: number, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const value = (type: string) => {
    const part = parts.find((candidate) => candidate.type === type)?.value;
    return part === undefined ? Number.NaN : Number(part);
  };
  return Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
}

/** First instant of a local calendar date; handles DST days that are not 24h. */
export function zonedDayStart(key: string, timezone: string): Date {
  assertTimezone(timezone);
  const target = isoDateKeyToUtc(key);
  let instant = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = target - (localWallTimeAsUtc(instant, timezone) - instant);
    if (localDateKey(new Date(candidate), timezone) === key) return new Date(candidate);
    instant = candidate;
  }
  throw new ApiError("Invalid date", 400);
}

export function monthRange(month: string): { start: string; endExclusive: string } {
  const [year, monthNumber] = month.split("-").map(Number);
  const start = `${month}-01`;
  const endYear = monthNumber === 12 ? year + 1 : year;
  const endMonth = monthNumber === 12 ? 1 : monthNumber + 1;
  return {
    start,
    endExclusive: `${endYear}-${String(endMonth).padStart(2, "0")}-01`,
  };
}

/**
 * A deliberately wide UTC window avoids DST/offset boundary mistakes. Rows are
 * bucketed afterwards with localDateKey, so no meal is dropped at midnight.
 */
export function wideUtcWindow(startKey: string, endKeyExclusive: string) {
  return {
    from: new Date(dateKeyToUtc(startKey) - 2 * DAY_MS),
    to: new Date(dateKeyToUtc(endKeyExclusive) + 2 * DAY_MS),
  };
}
