# Commission settings (ANAN's share)

Status: local increment, uncommitted. Admin can set the platform default and a
rate per store. The rate is charged on delivery and stored with the order.

## What the rate means

Commission is stored in **basis points** (bps): `1000` = 10.00%, `250` = 2.50%.
The allowed range is 0–5000 bps (0–50%). A rate of 0% is a valid partner deal.

```
commission  = round(commission base × rateBps / 10000)
base        = delivered subtotal (after seller-funded discounts)
              + platform-funded discount snapshot
net earning = base − commission
```

Platform-funded campaigns and loyalty points are added back to the base, so a
platform discount never lowers ANAN's commission. A seller coupon does lower it.
See `seller-finance-settlements.md`.

## Data model

- `CommissionPolicy` — one row, id `platform`, holds `defaultRateBps` for new
  sellers. Default when the row is first created: `1000` (10%).
- `SellerProfile.commissionRateBps` — the store's own rate. It exists since the
  store-profile migration; the platform default now seeds it on approval.
- `StoreCommissionChange` — append-only trail: scope (`DEFAULT` or `STORE`),
  store name, old and new rate, reason, acting Admin and time.
- `SellerOrder.commissionRateBps` — checkout snapshot. Delivery reads this, so a
  later rate change never rewrites past earnings or refund reversals.

Migration: `20261211230000_commission_policy`.

## API

Admin session (or `STORE_MANAGE` permission via `StoreAuth`):

- `GET /api/v1/admin/commission` — policy, every store with its current rate,
  products and commission earned, plus the last 40 changes.
- `PATCH /api/v1/admin/commission/default` — body
  `{ rateBps, reason?, applyToStores?, moveZeroRateStores? }`. `applyToStores`
  moves stores on the old default. `moveZeroRateStores` moves stores that pay 0%
  today, for example stores created before a default existed. Running either
  switch alone works even when the default itself does not change. Stores with
  another custom rate are never touched.
- `PATCH /api/v1/admin/commission/stores/:id` — body `{ rateBps, reason? }`.
- `PATCH /api/v1/admin/stores/:id/commission` — existing store form, kept, and it
  now writes the same history row.

All mutations write `StoreCommissionChange` and the store form still writes its
`AdminAuditLog` entry. A change to the same value is a no-op.

Every moved or changed store also gets a `SellerNotification` row
(`COMMISSION_RATE_CHANGED`) that states the old and new rate and the reason.
The seller finance payload includes the last ten notices and an unread count;
`POST /api/v1/sellers/me/finance/notifications/read` marks them read.

### Email notice

The same change also tries an email through the Resend HTTP API. It needs two
environment values: `RESEND_API_KEY` and `EMAIL_FROM` (for example
`ANAN <no-reply@anan.com>`). Without them the email step is skipped and the
in-app notice still works. A refused or failed email never fails the rate
change; it is logged. The email goes only to the store owner's account email.

### Cancel and test

- `DELETE /api/v1/admin/commission/schedules/:id` cancels a schedule that has
  not started. An applied row stays as history and answers `404`.
- `POST /api/v1/admin/commission/test-email` sends a sample notice to the Admin
  account email, or to a `{ to }` address. Without email settings it answers
  `200` with `sent: false` and a clear message, so it never looks like a failure.
- The Admin page has a **Send test email** button and a **Cancel** button on each
  scheduled row.

### Future-dated rates

Both PATCH routes accept `effectiveAt` (ISO date-time). A value more than one
minute ahead is saved as a `CommissionSchedule` row instead of changing the rate
now; anything earlier applies immediately. `CommissionScheduleWorker` runs every
60 seconds under a PostgreSQL advisory lock, so several API replicas cannot
apply the same row twice. Applying a schedule writes the normal change row, the
seller notice and the email (store scope), or only the policy change for the
platform default. Checkout keeps using the store's current rate, so an order
placed before the effective date is never repriced. The Admin page lists
scheduled changes with their date.

One day before a store schedule starts, the worker claims the reminder and sends
one email. `CommissionSchedule.reminderSentAt` is kept only when the provider
accepts the email. A missing address, missing settings or a refused email clears
the claim, so a later sweep retries and the row never looks reminded without a
real send. Reminders need the same email settings as the change notice.

Retries are capped. `CommissionSchedule.reminderAttempts` counts each failed
send; at 3 the sweep stops picking the row, the Admin page shows **Reminder
email failed 3 times**, and one `AdminNotification` (`COMMISSION_REMINDER_FAILED`)
tells the Admin to contact the seller directly. A successful send never needs
the counter. The cap stops a bad address from emailing the provider forever.

### Dhaka time

Every date on the Admin page is shown in Dhaka time (Asia/Dhaka, UTC+6, no
daylight saving). The `datetime-local` input is read as Dhaka wall time and
saved with a `+06:00` offset; the database keeps UTC.

## Where it appears

- Admin: **Commission** under People & partners (`/admin/commission`) — default
  rate with an optional reason, two move switches (old default and 0% stores), a
  store table with inline rates, and the change trail.
- Admin store detail (`/admin/stores`) still has the per-store field.
- Seller finance (`/seller/finance`) shows the seller's current rate next to the
  commission card, and a **Commission updates** panel lists the notices with a
  "Mark all read" button.
- New seller approval copies `CommissionPolicy.defaultRateBps` into the store.

## Checks recorded

- API `tsc --noEmit` and web `tsc --noEmit` + ESLint pass. Jest covers ten
  commission-service cases (default change, old-default and 0% moves, schedules,
  same-rate no-op, invalid rate, history/notice/email writes, due store and
  default schedules, advisory-lock skip) and three email-sender cases
  (not configured, success, refused).
- Migration applied locally; `prisma migrate diff` reports no difference.
- Live check against the local API, 9/9: overview loads; default changes to
  12.5%; store changes to 7.5%; both appear in overview and history; 60% is
  refused with `400`; no session gets `401`.
- Live approval check, 7/7: default set to 13.5%; a real seller application
  approved through `PATCH /admin/seller-applications/:id/review` produced a store
  at exactly 13.5%; a separate 0% store moved to 13.5% with
  `moveZeroRateStores`; it received an unread notice reading
  "ANAN commission moved from 0.00% to 13.50%". Test data and rates restored.
- Browser check of `/admin/commission` against the local dev server: page renders
  with the Commission heading, default card at 10.00%, both move checkboxes, five
  stores and the change trail; no page errors.
- Browser check of the seller notice panel at `/seller/finance` with a real seller
  session: the panel showed "1 unread notice" and both notices, and "Mark all
  read" changed it to "All notices are read." The first attempt returned no
  change because the web proxy had no route for the new endpoint; the route was
  added and the flow then worked. Screenshot recorded.
- Email delivery itself was not sent: no Resend key is configured here. The
  sender was covered by unit tests with a mocked HTTP endpoint.
- Live polish check, 10/10: a future store rate stayed scheduled and did not
  change the store; the schedule appeared in the overview; cancel removed it and
  a second cancel got `404`; the test-email route reported the unconfigured
  state; the money split loaded with one delivered row and its notes; no session
  got `401`.
- Browser check: Admin page shows "From 15 Dec 2026, 02:04 Dhaka", the cancel
  button and the test-email message; the money split page shows totals and one
  delivered row with the seller/ANAN/courier split. No page errors.
- Not checked: production migration and real email delivery.
