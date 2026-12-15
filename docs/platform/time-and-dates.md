# Time and dates

The API runs in UTC. The people who use it live in Bangladesh (UTC+6). Every
date that a person types, and every date that is shown per day, must use the
helpers in `apps/api/src/database/platform-time.ts`.

## Why

`new Date("2026-12-20T20:00")` reads the value as **server** local time. In a UTC
container that is 20:00 UTC, which is 02:00 the next morning in Dhaka. A
promotion meant to start at 20:00 started six hours late, and a coupon meant to
end at midnight stayed usable into the next morning.

`toISOString().slice(0, 10)` has the same problem in reverse: a sale at 00:30 in
Dhaka is 18:30 UTC on the **previous** day, so a per-day chart counted it on the
wrong day.

## Rules

| Need | Use |
|---|---|
| Read a date typed by a person | `parsePlatformDateTime(value)` |
| Show or group by a day | `platformDayKey(date)` |
| The instant of 00:00 Dhaka | `startOfPlatformDay(date)` |
| Compare two instants | Plain `Date` comparison — instants are zone-free |

`parsePlatformDateTime` behaves like this:

- `2026-12-20T20:00` and `2026-12-20 20:00` → 20:00 **Dhaka** (14:00 UTC).
- `2026-12-20` → 00:00 Dhaka on that day (18:00 UTC the day before).
- `2026-12-20T20:00:00+06:00` and `...Z` → kept exactly as sent.
- Anything else → `null`, so the caller answers 400 instead of guessing.

Asia/Dhaka has no daylight saving (fixed +06:00 since 2009), so a fixed offset is
exact. If the platform ever serves a country with DST, change
`PLATFORM_OFFSET_MINUTES` in that one file.

## Where it is applied

- Promotion campaign and promo-code windows (`promotions.service.ts`).
- Commission rate schedules (`commission.service.ts`).
- Delivery rule windows (`delivery.service.ts`).
- Pre-order start, end and expected-delivery dates (`preorder.service.ts`).
- Store announcement expiry (`seller-store.service.ts`).
- The seller 14-day order and revenue chart, grouped by Dhaka day
  (`seller-store.service.ts`).

## Not verified

- A live Admin form that sends a value without an offset (the API is correct;
  the browser form was not opened).
- Staging and Production.
