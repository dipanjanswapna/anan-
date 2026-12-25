# Courier permissions and account resolution

Phase 2 of the delivery brief. One Admin policy decides whether a seller may use
their own courier credentials, whether that seller's account may book, and which
account books a parcel. The same rules run for every booking, on the server.

Read with [the delivery audit](delivery-system-audit-2026-12-25.md) and
[the hybrid delivery system](hybrid-delivery-system.md).

## What exists now

| Piece | Path |
|---|---|
| Pure rules (no database) | `apps/api/src/modules/delivery/courier-account-resolver.ts` |
| Unit tests | `courier-account-resolver.spec.ts` (21 cases) |
| Policy rows and decisions (database) | `courier-permissions.service.ts` |
| Schema | `CourierPermission`, `CourierAccountApproval`, `SellerCourierAccount.approvalStatus` |
| Migration | `20261228000000_courier_permissions_and_approval` |
| Admin API | `GET/PATCH /admin/delivery/permissions*`, `GET /admin/delivery/seller-accounts`, `POST /admin/delivery/seller-accounts/:id/review` |
| Admin UI (Phase 3) | `/admin/delivery/permissions`, `/admin/delivery/approvals`, delivery sub-menu `admin-delivery-nav.tsx` |
| UI rules and tests | `apps/web/src/lib/courier-permissions-ui.ts` + `courier-permissions-ui.test.ts` |
| Queue filter rules and tests | `apps/api/src/modules/delivery/courier-account-queue.ts` + `.spec.ts` |

## Policy levels

`CourierPermission.key` is unique, so one row per scope:

| Key | Scope | Fields used |
|---|---|---|
| `GLOBAL` | every seller | all eight switches |
| `PROVIDER:<PROVIDER>` | one courier | `allowSellerOwnCredentials` |
| `SELLER:<sellerId>` | one seller | `allowSellerOwnCredentials`, `allowCentralFallback`, `allowedProviders`, `dailyShipmentLimit`, `note` |

A null seller or provider value means "follow the level above". A missing row
means the shipped default.

Global defaults (also written by the migration):

| Switch | Default | Meaning |
|---|---|---|
| `allowSellerOwnCredentials` | off | sellers may not connect personal credentials |
| `allowSellerCourierConnection` | off | connection screen refuses new submissions |
| `requireAdminApproval` | on | a saved account starts `PENDING` |
| `allowAutoApproval` | off | a good test does not approve on its own |
| `allowSellerDisconnect` | off | seller cannot delete credentials |
| `allowSellerSwitching` | off | seller cannot change the default courier |
| `allowCentralFallback` | on | the ANAN account still books, so current work is unbroken |
| `allowSellerBulkBooking` | off | no seller bulk booking |

## Account states

`SellerCourierAccount.approvalStatus` is separate from `connectionStatus`:

- `connectionStatus` — technical probe result: `UNTESTED`, `CONNECTED`, `FAILED`.
- `approvalStatus` — Admin decision: `PENDING`, `APPROVED`, `REJECTED`, `SUSPENDED`.

Only `APPROVED` may book. A connection test records the probe result and, when
`allowAutoApproval` is on, may move `PENDING` to `APPROVED`; it never reopens a
rejected or suspended account. Every state change writes one
`CourierAccountApproval` row (append-only) and one `AdminAuditLog` entry for
Admin actions. Credentials themselves are still never returned by any route.

## Resolution order

`resolveCourierAccount` runs in this order and stops at the first answer:

1. Provider switched off → `PROVIDER_DISABLED`.
2. Provider cannot serve the address (`serviceable === false`) → `SERVICE_NOT_AVAILABLE`.
3. The seller's own account, when all of these hold: seller credentials allowed
   globally, allowed for this provider, not overridden off for this seller,
   provider on the seller's allow list, `APPROVED`, active, has credentials,
   inside the daily limit, pickup location allowed → `SELLER`.
4. Otherwise the central account, when the seller or global policy allows it and
   server credentials exist → `CENTRAL`.
5. Otherwise the most specific refusal.

Error codes (thrown as HTTP 403 with `{ code, message }`):

`PROVIDER_DISABLED`, `SELLER_PERMISSION_DENIED`, `SELLER_ACCOUNT_PENDING`,
`SELLER_ACCOUNT_REJECTED`, `SELLER_ACCOUNT_SUSPENDED`,
`SELLER_CREDENTIAL_INVALID`, `PICKUP_LOCATION_UNSUPPORTED`,
`CENTRAL_FALLBACK_DISABLED`, `CENTRAL_ACCOUNT_UNAVAILABLE`,
`SERVICE_NOT_AVAILABLE`, `SHIPMENT_VALIDATION_FAILED`.

The chosen type is written to `CourierShipment.accountType` (`SELLER` or
`CENTRAL`) at booking time, together with `sellerCourierAccountId`. A later
policy change never rewrites either field, so an old parcel keeps its meaning.
A central booking never stores another seller's account id.

## Where the rules are enforced

- `POST /sellers/me/delivery/courier-accounts` — connection allowed?
- `POST /sellers/me/delivery/courier-accounts/:provider/test` — approval state after test.
- `DELETE /sellers/me/delivery/courier-accounts/:provider` — disconnect allowed?
- `PUT /sellers/me/delivery/courier-preferences` — switching the default account.
- `POST /sellers/me/delivery/orders/:id/book` — full resolution before any provider call.
- `GET /sellers/me/delivery/orders/:id/courier-options` — the list is built by the
  same resolver, so it never offers a courier that booking would refuse.

Existing shipments are untouched: tracking refresh and cancel read the stored
account, not the current policy.

## Admin API

```
GET   /api/v1/admin/delivery/permissions
PATCH /api/v1/admin/delivery/permissions/global
PATCH /api/v1/admin/delivery/permissions/providers/:provider
PUT   /api/v1/admin/delivery/permissions/sellers/:sellerId
GET   /api/v1/admin/delivery/seller-accounts?status=PENDING
POST  /api/v1/admin/delivery/seller-accounts/:id/review
```

Review actions: `APPROVE`, `REJECT`, `SUSPEND`, `REINSTATE`,
`REQUEST_CORRECTION`. Reject, suspend and correction require a note. The web
proxy allow list at `apps/web/src/app/api/admin/delivery/[...path]/route.ts`
already accepts these paths.

## Migration and grandfathering

`20261228000000_courier_permissions_and_approval`:

1. Adds the two tables, three enums and the approval columns.
2. Sets every account whose `connectionStatus` was `CONNECTED` to `APPROVED`
   with a note and one `CourierAccountApproval` row that says it was
   grandfathered. Those sellers keep booking.
3. Leaves every other account `PENDING`.
4. Adds `CourierShipment.accountType` (null on old rows: the type is never guessed).
5. Writes the `GLOBAL` row and six `PROVIDER:` rows with seller credentials off.

Deployment: review the SQL, run `prisma migrate deploy` once in the release job,
then check `GET /admin/delivery/permissions` shows the defaults.

## Phase 3 — Admin UI

Two Admin pages were added. Both call the existing Phase 2 routes through the
Admin proxy `/api/admin/delivery/*`; neither talks to a courier provider.

### Courier permissions — `/admin/delivery/permissions`

- Three main switches (seller-owned credentials, Admin approval, central
  fallback) and the five supporting switches. Each switch opens a confirmation
  dialog; turning a sensitive switch off is marked as a danger and says that
  old parcels keep tracking.
- Six provider rows. Each has its own seller-owned-credentials switch. When the
  global switch is off, a provider row that is on shows "Blocked by global
  switch" so the Admin is not misled.
- A status block shows the three main values, the count of open providers, the
  last update time and the Admin name when the server recorded one.
- Writes: `PATCH permissions/global` with only the changed field, and
  `PATCH permissions/providers/:provider` with `allowSellerOwnCredentials`.
- A 403 shows an inline permission message and leaves the switches unchanged.
  A 401 goes to `/admin/login`. Other failures show the API message and typed
  code.

### Seller account approvals — `/admin/delivery/approvals`

- Tabs: All, Pending, Approved, Rejected, Suspended, Correction requested,
  with counts over the loaded rows. Search matches seller name, seller id,
  provider code and account label. Pages of 10 rows.
- "Correction requested" means `PENDING` with a `CORRECTION_REQUESTED` newest
  history row, because a correction request is stored in the append-only
  history, not as a status column.
- The review dialog shows only the actions that fit the current status, asks
  for a reason of at least 5 characters on reject, suspend and correction
  request, and shows a confirmation panel with the action, the seller, the
  account and the reason before it sends anything. Only one request per
  account can be in flight.
- The detail drawer shows the seller, provider, masked account and seller ids,
  connection state, approval state, submitted and last-reviewed times,
  reviewer name, pickup location, last connection test result, saved credential
  **field names** and the review history. No credential value is ever sent by
  the API or shown.

### Server additions in Phase 3

- `GET /admin/delivery/seller-accounts` accepts `q` (search) as well as
  `status`, and `status` also accepts `CORRECTION_REQUESTED`.
- Each account row now carries `pickup`, `reviewerName`, `lastReviewedAt` and
  the reviewer `actorName` per history row. `GET /admin/delivery/permissions`
  adds `globalUpdatedByName` and per-provider `updatedByName`.
- The response is bounded to the newest 200 accounts. The API has no cursor
  pagination; the page paginates what it received.

### Seller side

`components/seller-couriers.tsx` now shows the approval state next to the
connection state (`Approved by Admin`, `Waiting for Admin approval`, `Rejected
by Admin`, `Suspended by Admin`) and the Admin review note when there is one.

### Phase 3 checks run

- `prisma validate` exit 0.
- API `tsc --noEmit` exit 0, `nest build` exit 0.
- API Jest: `src/modules/delivery` (resolver 21, queue 12, webhook replay) +
  `cod-payout-recon.spec.ts` → 4 suites / 40 tests passed.
- Web `tsc --noEmit` exit 0; ESLint on the changed files exit 0.
- Web Vitest `src/lib/courier-permissions-ui.test.ts` → 26 tests passed.
- Not verified: signed-in browser run of either page, the pages against a live
  API with a real database (no PostgreSQL here), the migration on a real
  database, any provider call.

## Not done after Phase 2 (still open)

- ~~No Admin page for these switches or the approval queue~~ — added in Phase 3
  (see above). Seller-wise overrides (`PUT /admin/delivery/permissions/sellers/:sellerId`)
  still have no Admin UI; they are API-only.
- `pickupAllowed` is not computed from provider data yet; the resolver accepts
  it and treats "not checked" as allowed.
- `serviceable` is not asked of the provider before booking.
- The bulk-booking gate (`BULK_BOOK`) exists in the rules, but no bulk route
  exists yet.
- Central accounts are still one set of server env credentials per provider; a
  database-backed central account is Phase 4.
- `SELLER_CREDENTIAL_INVALID` covers a missing or undecryptable blob; a
  provider-side 401 during a test is reported by the test route, not by the
  resolver.
- No provider call was made and the migration was not applied to a real
  database in this session.
