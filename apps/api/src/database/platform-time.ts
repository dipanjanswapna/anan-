/**
 * Platform wall-clock time.
 *
 * The API runs in UTC, but the people who use it live in Bangladesh (UTC+6).
 * An Admin who types `2026-12-14T20:00` in a promotion form means 20:00 in
 * Dhaka. `new Date("2026-12-14T20:00")` reads that as 20:00 **UTC**, which is
 * 02:00 the next morning in Dhaka: the promotion starts six hours late, the
 * coupon expires six hours late, and a "today" report counts the wrong day.
 *
 * Every date that comes from a person must go through `parsePlatformDateTime`.
 * Every date that is shown per day must use `platformDayKey`. Instants that
 * already carry an offset (`Z`, `+06:00`) are kept exactly as sent.
 *
 * Asia/Dhaka has no daylight saving (fixed +06:00 since 2009), so a fixed offset
 * is exact. If the platform ever serves a country with DST, this file is the one
 * place to change.
 */

export const PLATFORM_TIME_ZONE = "Asia/Dhaka";
export const PLATFORM_OFFSET_MINUTES = 360;
const OFFSET = "+06:00";

const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/;

/**
 * Reads a date typed by a person as Bangladesh wall-clock time.
 * Returns null when the value is not a date, so the caller can raise 400.
 */
export function parsePlatformDateTime(value: string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const text = value.trim();
  if (!text) return null;
  if (DATE_ONLY.test(text)) {
    const parsed = new Date(`${text}T00:00:00${OFFSET}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (LOCAL_DATE_TIME.test(text)) {
    // Normalise the space separator; keep the wall-clock digits as typed.
    const normalised = text.replace(" ", "T");
    const parsed = new Date(`${normalised}${OFFSET}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (HAS_OFFSET.test(text)) {
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  // A format we do not model (for example a bare time): refuse it rather than
  // guess a timezone the person did not mean.
  return null;
}

/** `YYYY-MM-DD` for the Dhaka day that contains this instant. */
export function platformDayKey(date: Date): string {
  const shifted = new Date(date.getTime() + PLATFORM_OFFSET_MINUTES * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/** The instant of 00:00 Dhaka on the day that contains `date`. */
export function startOfPlatformDay(date: Date): Date {
  const shifted = new Date(date.getTime() + PLATFORM_OFFSET_MINUTES * 60 * 1000);
  const dayStart = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  );
  return new Date(dayStart - PLATFORM_OFFSET_MINUTES * 60 * 1000);
}
