# Operations runbooks

Short, testable steps for the background jobs that run inside the API process.
Every one of them is idempotent and safe to re-run; none needs a manual clock.

## Where to look first

| Signal | Screen or command |
|---|---|
| Outbox backlog, dead letters, digital review count | `/admin/platform` → Live operational queues |
| Outbox event detail and replay | `GET /api/v1/admin/outbox`, `POST /api/v1/admin/outbox/:id/replay` |
| Digital order stuck | `/admin/digital` → order → item status and last error |
| API is down | `watchdog` log, `WATCHDOG_ALERT_WEBHOOK` target |

## 1. CMS scheduling does not publish on time

**Expected:** the API publishes a `SCHEDULED` row when `startAt` has passed and
archives a row when `endAt` has passed. The sweep runs at start and every
`CMS_SCHEDULE_INTERVAL_MS` (default 60 s, range 10 s – 15 min). A public page
request also runs it.

1. Open `/admin/platform` and check the API is healthy.
2. Read the API log for `CMS schedule sweep` lines. `CMS schedule sweep could
   not update: <entities>` names the tables that failed; the rest succeeded.
3. Call `GET /api/v1/cms/home`. That request runs the sweep too, so a row that
   publishes now points at the worker, not at the data.
4. Check the row: `status` must be `SCHEDULED`, `startAt` must be in the past.
   A row with `endAt` in the past is archived even if it never published.

**Do not** set `CMS_SCHEDULE_WORKER=false` on a single-replica deployment; the
sweep then runs only when someone browses the site.

## 2. A promotion still shows as active after its end

**Expected:** every minute the API expires a campaign whose `endsAt` passed
(status `ACTIVE` or `PAUSED` → `EXPIRED`) and deactivates every code whose own
`endsAt` passed, or whose campaign ended or is `EXPIRED`.

1. Check the code in `/admin/promotions`. `isActive` must be `false` after the
   sweep.
2. A code with `isActive: false` that checkout still accepts is a checkout bug,
   not an expiry bug: checkout re-checks the window on every price.
3. Expiry never deletes a redemption or a ledger row. A refund after expiry
   still restores the code for that customer only if the campaign window allows
   it.

## 3. Outbox has a backlog or dead letters

**Expected:** the dispatcher claims with `SKIP LOCKED`, retries with backoff
(5 s doubling to 15 min) and dead-letters after `OUTBOX_MAX_ATTEMPTS`.

1. `/admin/platform` shows `Queued outbox events`, `Dead-letter events` and a
   warning when the oldest queued event is older than 15 minutes.
2. Check the API log for `Outbox sweep:` lines. No lines at all means
   `OUTBOX_DISPATCHER_ENABLED=false` or no replica is running the dispatcher.
3. `GET /api/v1/admin/outbox?status=DEAD_LETTER` lists the failures with
   `lastError`.
4. Fix the cause, then replay one event with
   `POST /api/v1/admin/outbox/:id/replay`. A replay resets attempts, is audited
   and is refused if another operator already replayed it.
5. Handlers are idempotent (dedupe keys), so a replay after a partial success
   does not create a second notification.

## 4. A paid digital order is stuck

**See** [phase6-fulfilment-recovery](../digital/phase6-fulfilment-recovery.md).

Quick path:

1. `/admin/digital` → open the order → read the item status.
2. `PROCESSING` with `lastError` starting `SUPPLIER_MAY_HAVE_DELIVERED:` means
   a supplier call may have completed. Ask the supplier, then use **Retry
   fulfilment** and confirm the question. A blind retry is refused with `409`.
3. `QUEUED` more than 5 minutes is swept automatically. If it stays, the retry
   worker is not running (`DIGITAL_RETRY_ENABLED=disabled`).
4. `MANUAL_REVIEW` with "No codes are in stock" needs stock, then Retry.

## 5. The watchdog restarts the API

`scripts/watchdog.mjs` checks `WATCHDOG_HEALTH_PATH` (default `/health`) every
`WATCHDOG_CHECK_MS` (default 10 s).

| Variable | Meaning |
|---|---|
| `WATCHDOG_ALERT_WEBHOOK` | JSON `{ text, level, at }` is POSTed here on every alert |
| `WATCHDOG_ALERT_COOLDOWN_MS` | minimum gap between alerts, default 15 min |
| `WATCHDOG_MAX_RESTARTS_PER_HOUR` | default 5; after that restarts stop and a critical alert is sent |

The watchdog stops instead of looping: a restart loop that never recovers keeps
killing in-flight work. When it stops, the API needs a human. Without
`WATCHDOG_ALERT_WEBHOOK`, alerts go to stderr only — set the variable in
production.

## 6. Notifications

Admin notifications are rows in `AdminNotification`, written with stable dedupe
keys by the orders, payment, courier, expiry and chat paths. They are read in
`/admin/notifications`. There is **no** email or SMS delivery channel and no
push to sellers or customers yet; nobody is alerted while the console is closed.
Treat a notification as an in-app record, not a paging system.
