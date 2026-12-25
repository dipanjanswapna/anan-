# Paperfly integration audit — P1

Date: 2026-12-26. Branch: `freebuff/418b6db79c0a9ee1b4324115` (uncommitted).
Scope: phase **P1 — Existing Paperfly Integration Audit** of the Paperfly brief
only. No production code was changed in this phase.

Method: source reading of `apps/api/src/modules/delivery`, the installed
`routexpress-bd@1.2.1` package (`dist/index.js`, `dist/index.d.ts`,
`dist/controllers/webhooks/paperfly.js`), `apps/api/prisma/schema.prisma`, the
web courier components and proxy routes, and `docs/shipping/paperfly.md`. The
Paperfly API text in the request is the reference. No live Paperfly call was
made.

Related: [Paperfly seller note](paperfly.md), [Pathao integration](pathao-integration.md),
[RedX audit](redx-integration-audit-2026-12-26.md), [courier permissions](courier-permissions.md).

## 1. What exists today

| Area | Where | State |
|---|---|---|
| Provider | `COURIER_PROVIDERS` + `routexpress-bd` Paperfly client | Exists |
| Seller account | `SellerCourierAccount` fields `PAPERFLY_USERNAME`, `PAPERFLY_PASSWORD`, `PAPERFLY_API_KEY` | Exists, AES-256-GCM encrypted, approval flow from Phase 2 |
| Connection test | `probeConnection("PAPERFLY")` → tracking lookup with dummy reference | Exists |
| Booking | `bookDelivery` → `createPaperflyOrder` (`POST /merchant/api/service/new_order_v2.php`) with Basic Auth + `paperflykey` header | Exists |
| Exchange fields | `orderType`, `exchangeDescription`, `exchangePrice`, `exchangeWeight` | Exists in our call and in the library type |
| Weight | seller grams → kg string for `max_weight`, min 0.1 kg, default 1 kg | Exists |
| Charge | Paperfly returns no charge; ANAN estimates from the published chart (`paperfly-charge.ts`) | Exists |
| Tracking | `POST /API-Order-Tracking` `{ReferenceNumber}`; maps journey fields | Exists on demand |
| Cancel | `POST /api/v1/cancel-order` | Exists |
| Webhook route | `POST /api/v1/delivery/webhooks/paperfly` | Exists, verification mismatch (§4) |
| Intentional delivery note | `mapGenericStatus` treats Steadfast `delivery_approved_pending` as in transit; Paperfly partial/returned to merchant map through the same table | Exists |
| Admin screen | `components/admin-delivery.tsx` courier card (env credentials, on/off, mode, store), permission page and approval queue cover `PROVIDER:PAPERFLY` | Partly: env-only |
| Seller screen | `seller-couriers.tsx` + `seller-delivery.tsx` Paperfly connect/test, approval badge, booking | Exists |

No central Paperfly account row exists. As with RedX, "central" today means
server env `PAPERFLY_USERNAME`, `PAPERFLY_PASSWORD`, `PAPERFLY_API_KEY` used
when a seller has no usable own account and policy allows the fallback. The
generic `CourierAccount` model (Phase 4) already accepts `provider = PAPERFLY`,
so no new table is needed for a central account.

## 2. Documented API coverage

| Paperfly call in the request | ANAN use | State | Gap |
|---|---|---|---|
| `POST new_order_v2.php` | booking | Done | Request does not send documented optional `custAltPhone` and `specialInstruction`; library type has no fields for them |
| Exchange fields on the same endpoint | exchange booking | Done | No exchange eligibility or settlement workflow; replacement parcel decision is by the caller |
| `POST /API-Order-Tracking` | status refresh, connection test | Done | On demand only; no scheduled worker |
| `POST /api/v1/cancel-order` | cancellation | Done | Not clear whether our `order_id` carries the tracking number or the merchant reference (both documented); eligibility not enforced in one place |
| Webhook `POST` with `PFL-Courier-Signature` header | status events | Partial | Verification reads a different header name (§4) |
| Webhook events `parcel.created` … `parcel.return_to_merchant` | via `payload.event` | Partial | `parcel.partial` and `parcel.exchange` fall through to `UNKNOWN` in `mapGenericStatus`; no event allow-list per shipment |
| Sandbox URL | — | Not defined | The supplied document shows no sandbox host; none is invented. `Paperfly` has no environment switch |

Not in the document, so not to be invented: sandbox base URL, a COD
remittance/settlement API, a webhook signature algorithm, a rate-limit figure.
The code follows this already: charge is an estimate, not a Paperfly figure.

## 3. Database gap inventory

Reusable: `SellerCourierAccount`, `CourierAccount`, `CourierPermission`,
`CourierAccountApproval`, `CourierShipment` (`accountType`, booking
attempts, tracking events, `deliveryChargePaisa`, `actualCourierChargePaisa`),
`CourierBookingAttempt`, `CourierWebhookEvent`, `ShipmentEvent`,
`CodSettlement`, `ReturnShipment`, `CourierApiHealthLog` (provider enum
includes `PAPERFLY`), `SellerPickupAddress`, `SellerCourierPreferences`.

Missing for the Paperfly brief:

1. **Central account row and lifecycle** — no row, no Admin form, no audit of
   credential changes.
2. **Webhook inbox view** — rows exist in `CourierWebhookEvent` with a
   dedupe key; there is no Admin list, no stored event name, and no
   processed/error column shown to an Admin.
3. **Paperfly tracking timeline** — `ShipmentEvent` keeps a normalized note;
   the raw tracking journey fields (`PickTime`, `inTransitTime`, ...) and the
   provider message are not kept one row per event.
4. **COD by account type and remittance evidence** — `accountType` exists on
   the shipment, but settlements do not record which account type collected
   the COD, and there is no remittance table. Paperfly provides no remittance
   API in the document.
5. **Health log rows** — table exists; nothing writes Paperfly rows yet.
6. **Scheduled sync** — no worker or scheduled job calls tracking for open
   Paperfly shipments.

## 4. Security findings

1. **Exposed API key (critical, outside the repo).** The request includes a
   `paperflykey` value. Treat it as leaked: ask Paperfly (09613300800) to
   rotate it. Repo check: the string `Paperfly_` was not found in tracked
   files or `.env.local`. Never put a real key in chat, code, docs or a
   commit.
2. **Webhook signature header name mismatch.** Paperfly's portal text says the
   secret key is "sent in the `PFL-Courier-Signature` header". Current code:
   - `PaperflyWebhookHandler.verify` (library) reads
     `x-paperfly-webhook-secret` / `X-Paperfly-Webhook-Secret`;
   - `delivery.service.handleWebhook` also accepts a saved secret in
     `x-paperfly-webhook-secret` or `authorization: Bearer …`.
   - Neither reads `PFL-Courier-Signature`. So a real Paperfly callback using
     the documented header is rejected today. Also the library compare is a
     plain `!==`, not constant-time; the service `secretMatches` is
     constant-time.
   - The document does not say whether the header carries the raw secret or a
     signature. Do not build HMAC verification until Paperfly confirms the
     format. Until then, compare the header value to the stored secret with
     `secretMatches` and keep the webhook closed when no secret is set.
3. **Overview says webhook is not configured when a secret is saved in Admin**
   — `adminOverview` reads only the env var; `handleWebhook` also accepts the
   Admin-saved `CourierSetting.webhookSecret`. Same inconsistency as RedX.
4. **Dedupe/replay** exists (`provider + dedupeKey` claimed before update),
   covered by `courier-webhook-replay.spec.ts` for Steadfast only. No
   Paperfly-specific test.
5. **Tenant isolation**: seller booking, cancel, refresh and connection test
   run with the seller's own account row; no cross-seller RedX-style helper
   routes exist for Paperfly. No test proves the cross-seller refusal path.
6. **Central fallback and silent switch**: booking resolves the account
   through the permission engine and writes `accountType`; a provider failure
   on a seller account is not retried on the central account (the automatic
   switch the brief forbids is not present).
7. **PII**: tracking responses carry recipient name, phone and address in the
   raw payload and in notes; Admin and seller views must stay role-gated.
8. **Weight and price meaning**: `max_weight` is sent in kg while Paperfly
   examples show 0.3 / 1.5; `packagePrice` is documented only as "package
   price". Both must be confirmed with Paperfly before calling the booking
   contract final.

## 5. Admin and Seller UI inventory

Seller Centre: connect/test Paperfly account, approval badge and Admin note,
pickup address, book with Paperfly, refresh status, cancel, exchange flag and
charge estimate. Missing: a dedicated Paperfly section (it sits in the shared
courier screen), Paperfly tracking timeline with provider times, COD history
by account type.

Admin: Paperfly courier card (env credentials, mode, on/off, store), the
permission page provider row, approval queue rows. Missing: Paperfly dashboard,
central account form, webhook monitor, shipment monitor for Paperfly, API
health view, COD reconciliation view.

## 6. Roadmap P1–P12 with acceptance criteria

| Phase | Scope | Acceptance (proof needed) |
|---|---|---|
| **P1** | This audit | This document; no code changed |
| **P2** | Paperfly provider adapter | One adapter/rule module for the documented calls; `custAltPhone` and `specialInstruction` sent when present; `PFL-Courier-Signature` accepted with constant-time compare and webhook still closed when unset; `parcel.partial` / `parcel.exchange` mapped deliberately; unit tests with mocked responses |
| **P3** | Admin central account | One `CourierAccount` row for PAPERFLY with encrypted username/password/key, test connection, credential change audit, token/health status; Admin page; no secret in any reply; 403 for a role without permission |
| **P4** | Seller account connection + approval | Password change updates credentials while keeping the approval state rule; reason required on review (already shared); seller approval display |
| **P5** | Permission + resolver wiring | Provider `PAPERFLY` switches in the shared permission model; no invented fields; booking uses resolver and stores snapshot (already true; add tests) |
| **P6** | Order booking | Server validates phone, address, weight, COD, duplicate reference; timeout leaves `BOOKING_UNKNOWN` and reconciles before any retry; success stores tracking number and barcode |
| **P7** | Exchange and cancellation | Exchange eligibility rule; cancellation only after state check; a failed cancel never marks the shipment cancelled |
| **P8** | Tracking worker | Scheduled sync over open shipments, rate limit confirmed with Paperfly, immutable per-event timeline, notifications |
| **P9** | Webhook integration | Admin webhook config, raw event inbox with processed/error, duplicate/out-of-order guard, no status regression, 2xx returned before heavy work |
| **P10** | COD reconciliation | Remittance recorded only with evidence, duplicate blocked, account-type split, delivered never equals paid |
| **P11** | Security + tests | Mocked tests for the full matrix; refused path for every permission; no secret in log or response |
| **P12** | Production launch | Paperfly confirmations from §7, migration applied, rollout plan |

## 7. Confirm with Paperfly before production

| Topic | Why |
|---|---|
| Signature header format (raw secret or hash, which algorithm) | Only then add real signature verification |
| Sandbox environment or test account | Safe testing; no invented host |
| API rate limit and allowed polling frequency | Tracking worker interval |
| COD settlement API or report | Reconciliation evidence |
| Duplicate booking rule for one `merchantOrderReference` | Retry safety |
| Cancellation eligibility by status | P7 rule |
| `max_weight` unit and limit; `packagePrice` meaning (COD or declared) | P6 validation |

## 8. Not verified in P1

- No live Paperfly call; no key used.
- No browser run.
- The audit is based on source reading, the installed library and the supplied API text.

## 9. P2 + P3 result (2026-12-26)

P2 adapter:

- `paperfly/paperfly-rules.ts`: `buildPaperflyOrderPayload` sends the two
  documented optional fields — `custAltPhone` (only when it normalises to a
  valid BD mobile) and `specialInstruction` (trimmed, non-empty). The library
  validator only checks required fields and passes the body as JSON, so the
  local payload shape is cast at the call. Note: ANAN data has no alternate
  phone or instruction field today, so booking sends them only when such a
  snapshot key exists (`altPhone` / `specialInstruction` / `note`).
- Event mapping is deliberate: `parcel.partial` and `parcel.exchange` →
  `DELIVERED` (same outcome as the tracking `Partial` flag; neither proves COD
  paid), `parcel.created` → `LABEL_CREATED`, `parcel.picked` → `PICKED_UP`,
  `parcel.in_transit` → `IN_TRANSIT`, `parcel.out_for_delivery` →
  `OUT_FOR_DELIVERY`, `parcel.return_to_merchant` / `parcel.returned` →
  `RETURNED`, cancel/failed → `DELIVERY_FAILED`, anything unknown → `UNKNOWN`.
- `verifyPaperflyWebhook` compares the documented `PFL-Courier-Signature`
  header with the stored secret in constant time; the legacy
  `x-paperfly-webhook-secret` and `Bearer` forms stay accepted; no secret, no
  webhook (503 from the service). The library verifier is no longer used.
  No HMAC is claimed: the document does not say whether the header is the raw
  secret or a hash. `handleWebhook` also checks every non-RedX webhook header
  against the effective secret (saved over env).

P3 central account:

- `PaperflyAccountsService` + `AdminPaperflyController` under
  `admin/delivery/paperfly`, `PLATFORM_MANAGE`: `GET/POST accounts`,
  `PATCH accounts/:id`, `POST accounts/:id/test`, `GET health`. One central
  PAPERFLY `CourierAccount` row on the existing model (no schema change).
- Three credentials encrypted with AES-256-GCM; replies, audit metadata and
  health rows carry field names only. Rotation needs all three fields and
  writes `COURIER_ACCOUNT_CREDENTIALS_UPDATED`.
- Test calls the tracking endpoint for a dummy reference (same probe as the
  seller test; books nothing). Health: `MISSING` / `UNTESTED` / `OK` /
  `FAILED`; never `OK` without a real test.
- Admin page `/admin/delivery/paperfly` (proxy allow list extended, nav item)
  with create form, token health, test, credential rotation and health list.
- Booking is not switched to the central row in P3. Paperfly has no pickup
  store list and no remittance API in the document, so neither is built.

Checks: `prisma validate` 0, API `tsc --noEmit` 0, `nest build` 0, Jest
`src/modules/delivery` + `cod-payout-recon.spec.ts` 14 suites / 117 tests
pass, web `tsc --noEmit` 0, ESLint 0 on changed files. Not verified: live
Paperfly call, signed-in browser run, Paperfly confirmations in §7.
