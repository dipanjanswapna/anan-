import { parsePlatformDateTime, platformDayKey, startOfPlatformDay } from "./platform-time";

/**
 * Timezone / date boundary (KI-073).
 *
 * The API runs in UTC; the people who use it live in Bangladesh (UTC+6). A date
 * typed without an offset used to be read as UTC, so a promotion meant for
 * 20:00 Dhaka started at 02:00 the next morning, and a per-day revenue chart
 * counted a 00:30 sale on the day before.
 */

const iso = (date: Date | null) => date?.toISOString() ?? null;

describe("parsePlatformDateTime", () => {
  it("reads a typed wall-clock time as Dhaka time", () => {
    expect(iso(parsePlatformDateTime("2026-12-14T20:00"))).toBe("2026-12-14T14:00:00.000Z");
    expect(iso(parsePlatformDateTime("2026-12-14 20:00"))).toBe("2026-12-14T14:00:00.000Z");
    expect(iso(parsePlatformDateTime("2026-12-14T20:00:30"))).toBe("2026-12-14T14:00:30.000Z");
  });

  it("reads a date alone as the start of that Dhaka day", () => {
    expect(iso(parsePlatformDateTime("2026-12-15"))).toBe("2026-12-14T18:00:00.000Z");
  });

  it("keeps an instant that already carries an offset", () => {
    expect(iso(parsePlatformDateTime("2026-12-14T20:00:00+06:00"))).toBe("2026-12-14T14:00:00.000Z");
    expect(iso(parsePlatformDateTime("2026-12-14T20:00:00Z"))).toBe("2026-12-14T20:00:00.000Z");
    expect(iso(parsePlatformDateTime("2026-12-14T20:00:00.000Z"))).toBe("2026-12-14T20:00:00.000Z");
  });

  it("refuses a value that is not a date instead of guessing a zone", () => {
    expect(parsePlatformDateTime("")).toBeNull();
    expect(parsePlatformDateTime("   ")).toBeNull();
    expect(parsePlatformDateTime(null)).toBeNull();
    expect(parsePlatformDateTime("20:00")).toBeNull();
    expect(parsePlatformDateTime("next friday")).toBeNull();
    expect(parsePlatformDateTime("2026-13-45T99:99")).toBeNull();
  });
});

describe("platform day", () => {
  it("puts a sale just after midnight Dhaka on the new day", () => {
    // 2026-12-14 19:00 UTC = 2026-12-15 01:00 Dhaka
    expect(platformDayKey(new Date("2026-12-14T19:00:00.000Z"))).toBe("2026-12-15");
    // 2026-12-14 17:59 UTC = 2026-12-14 23:59 Dhaka
    expect(platformDayKey(new Date("2026-12-14T17:59:00.000Z"))).toBe("2026-12-14");
  });

  it("starts the Dhaka day at 18:00 UTC the day before", () => {
    expect(iso(startOfPlatformDay(new Date("2026-12-14T19:00:00.000Z")))).toBe("2026-12-14T18:00:00.000Z");
    expect(iso(startOfPlatformDay(new Date("2026-12-14T10:00:00.000Z")))).toBe("2026-12-13T18:00:00.000Z");
  });
});
