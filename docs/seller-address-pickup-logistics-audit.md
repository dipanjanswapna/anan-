# Seller address, warehouse, pickup and courier logistics — Phase 0 audit

Date: 2026-12-26. Branch: `freebuff/418b6db79c0a9ee1b4324115` (uncommitted).
Scope: **Phase 0 — Repository Audit only**. No code, schema, migration,
production booking or commit was done in this phase.

Method: source reading of the schema, `delivery` and `sellers` modules,
`CourierAccountResolver`, web components and existing Jest suites. No live
courier call and no browser run.

Related: [Customer address and courier recipient audit](customer-address-courier-audit.md),
[Paperfly audit](shipping/paperfly-integration-audit-2026-12-26.md),
[RedX audit](shipping/redx-integration-audit-2026-12-26.md),
[courier permissions](shipping/courier-permissions.md).

## 1. Existing architecture (reuse, do not duplicate)

| Model / service | Where | State |
|---|---|---|
| `SellerPickupAddress` | `schema.prisma:1769` | `sellerId`, `label`, `contactName`, `phone`, `addressLine`, `area`, `upazila`, `district`, `division`, `postalCode`, `isDefault`; index `(sellerId)`; relations to `CourierShipment.pickupAddressId` (`onDelete: SetNull`) and `SellerCourierPreferences.defaultPickupAddressId` (`onDelete: SetNull`) |
| `SellerCourierPreferences` | `:1793` | one row per seller: `defaultCourierAccountId`, `defaultPickupAddressId`, `bookingMode`, `serviceType`, `codEnabled` |
| Pickup API | `delivery.controller.ts:332-379` | seller routes `GET/POST/PATCH pickup-addresses`, `POST pickup-addresses/:id/default`, `DELETE pickup-addresses/:id`; `GET/PUT courier-preferences` — all scoped by session seller |
| Pickup service | `seller-couriers.service.ts:326-407` | list, create (first address becomes default), update, set default (transaction), delete (hard delete) |
| Seller UI | `seller-couriers.tsx:252-300` | "Pickup addresses" card: flat form (label, contact, phone, address line, area, upazila, district, division, postal), Make default, delete; preference dropdown "Default pickup" |
| Booking | `delivery.service.ts` `bookDelivery` :1680-1910 | requires accepted order and `parcelReadyAt`; resolves the account through `CourierPermissionsService.resolveBookingAccount` (Phase 2); picks **one** pickup (`findFirst` `isDefault desc, createdAt asc`, :1754); saves `pickupAddressId` on the shipment (:1864, :1896) and `accountType` |
| Booking safety that exists | same | idempotent replay on a real tracking number, retry cooldown, append-only `CourierBookingAttempt`, typed failure reasons, `pickupAddressId` on shipment, no silent fallback to the central account |
| Account permission | `courier-account-resolver.ts`, `courier-permissions.service.ts` | global/provider/seller switches, approval state, central fallback; reuse as is |
| Shipment statuses | `ShipmentStatus` (`:1571`) | `LABEL_CREATED`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `DELIVERY_FAILED`, `RETURNED` |
| Webhook / status refresh | `delivery.service.handleWebhook`, `refresh*` | `CourierWebhookEvent` dedupe, `ShipmentEvent` timeline, generic mapping (pickup → `PICKED_UP`) |
| Notification | `CustomerNotification` + outbox, `AdminNotification` | Customer outbox exists for order events; `bookDelivery` writes an `AdminNotification` on booking. No seller pickup notification |
| Seller orders UI | `seller-orders.tsx` | "Mark parcel ready for pickup" then book; no pickup selector, no pickup/ rider status panel |

## 2. Verified findings (confirmed problems)

| # | Finding | Evidence | Risk |
|---|---|---|---|
| S1 | **Booking ignores `SellerCourierPreferences.defaultPickupAddressId`** | `delivery.service.ts:1754` `findFirst({ sellerId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }])` | The "Default pickup" preference the seller set is ignored unless it is also the `isDefault` row |
| S2 | **No order-specific pickup selection** | `BookDeliveryDto` has no pickup field; `seller-orders.tsx` has no picker | A seller with shop + warehouse cannot choose per order |
| S3 | **Hard delete of pickup addresses** | `seller-couriers.service.ts:402-407` plain `delete` | A shipment that used it loses the link (`SetNull`) and the pickup record; no archive, no in-use check |
| S4 | **No pickup snapshot on the shipment** | `CourierShipment` stores only `pickupAddressId`; address row stays editable | Editing a pickup address rewrites the history of booked shipments |
| S5 | **Pickup store / identifiers are not tied to the pickup address** | Pathao store, REDX area/store, CarryBee store, EcoCourier city/thana come from `CmsSetting` `courier_identifiers:<sellerId>`; only `storeName` and Paperfly/REDX pickup area use the pickup row | A pickup address in Savar can be booked with a Dhaka store ID / area; wrong pickup or refusal |
| S6 | **No address type, status, verification, warehouse data** | `SellerPickupAddress` has none of them | Brief §2 types (Main Warehouse, Shop, Branch, Pickup Point, Return, Fulfillment, Other), active/inactive, verification, warehouse name/code/manager, pickup days/time, instructions, landmark, coordinates, soft delete do not exist |
| S7 | **Pickup UI uses plain text fields, no Bangladesh geo picker** | `seller-couriers.tsx:255-261` | Typo-prone district/upazila text, no geo IDs, so no reliable mapping |
| S8 | **No Admin view or action for seller pickup addresses** | `admin-delivery.tsx`, `admin-delivery-ops.tsx`, `admin-courier-approvals.tsx` show only courier settings and account approvals | No verify/reject/flag/suspend/audit/usage history |
| S9 | **No pickup lifecycle statuses or rider info** | `ShipmentStatus` has 7 values; no pickup-assigned, rider-on-the-way, pickup-failed, at-hub, booking-failed, etc. | Brief §9 status list cannot be represented; no transition guard beyond webhook mapping |
| S10 | **No bulk pickup, handover record or pickup history view** | No model, no API | Cannot record parcel count, handover time, courier confirmation or remarks |
| S11 | **No seller/customer notification on booking or pickup** | `bookDelivery` notifies Admin only; webhook update does not call the customer outbox for courier events | Customer and seller learn of pickup only by opening the order |
| S12 | **No stale-store / provider serviceability check** | booking sends whatever identifiers exist | Only the courier API refusal is the check |
| S13 | **Pickup address phone is optional and unvalidated** | `createPickup` accepts null phone, normalizes only if present | Courier may need a pickup contact phone |
| S14 | **Cross-seller isolation is coded but untested** | every pickup query filters `sellerId`; no spec covers it | Refused path unproven |
| S15 | **`pickupAddressId` filter/relationship for Admin usage history does not exist** | only `shipments` relation | Admin cannot ask "which shipments used this address" without new query code |

## 3. Missing capability vs the brief

1. Pickup address fields: business/store/branch/warehouse names, designation, alternate/WhatsApp phone, union/city corporation/ward, road/house/building/floor, landmark, coordinates, map link, pickup instructions, days, start/end time, preferred time, emergency contact, rider/access instructions, active flag, soft delete, last used, created/updated by.
2. `Warehouse`/`Branch` entity (or fields on the pickup address plus a small `SellerWarehouse` table). No `Warehouse` model exists; the only `warehouse` string is in an unrelated model (`:1036`).
3. Verification workflow (`DRAFT/PENDING/VERIFIED/REJECTED/FLAGGED/SUSPENDED`) and history.
4. Admin "Seller Pickup Address Management" section and audit log.
5. `CourierLocationMapping` (see the address audit KI-103) — needed so a pickup's district/upazila resolves to a provider pickup area/store instead of seller-guessed identifiers.
6. Booking snapshot: provider, account id, account type, seller id, seller order id, pickup id, pickup snapshot, provider store id, booking reference. Today only account type, seller account id, pickup id, provider and merchant reference are stored.
7. Status machine with transition guards; rider fields only when a provider sends them (no provider gives rider name/phone in the current adapters — do not invent).
8. Bulk pickup and handover record.
9. Notifications for pickup events using the existing outbox; duplicate-safe.
10. Automated tests for all of the above.

## 4. Duplicate architecture to avoid

- Do **not** add a second pickup-address table; extend `SellerPickupAddress`.
- Do **not** add a second courier account resolver; extend `resolveBookingAccount` result use.
- Do **not** add a new geo dataset; `data/geo` + `apps/web/public/geo` is the single source. Backend validation must read the same dataset.
- Do **not** add a second status column next to `CourierShipment.status` unless an additive enum extension is agreed; webhook mapping, seller UI and customer tracking all read `ShipmentStatus`.
- Do **not** build a separate Rider system; ANAN does not assign riders.

## 5. Provider pickup mapping today

| Provider | Pickup data sent | Source | Gap |
|---|---|---|---|
| Steadfast | No pickup fields in the create call | — | Documented API takes no pickup address; do not invent |
| Pathao | `store_id` | identifiers (`pathaoStoreId`) or `CourierSetting.storeId` | Store not linked to the pickup address; no pickup contact sent (Pathao API does not take one here) |
| REDX | `pickup_store_id` | identifiers (`redxStoreId`) or setting | Store not linked to the pickup address; `delivery_area` uses recipient district |
| CarryBee | `store_id` | identifiers (`carrybeeStoreId`) | Same |
| Paperfly | `storeName` | pickup `label` or setting `storeName` or seller store name | Pickup address text is not sent (Paperfly API takes only `storeName`); no pickup contact/phone field in the documented call |
| EcoCourier | No pickup field in our call | — | Pickup is tied to the merchant account; do not invent |

Provider "pickup confirmation" arrives today only as status `PICKED_UP` through
webhook or refresh. No adapter in `routexpress-bd@1.2.1` returns pickup agent
or rider name/phone, so ANAN must not show one.

## 6. Security review

- Ownership is filtered on every seller pickup query; checkout/seller order
  lookup is scoped by seller. No spec proves the refused path (S14).
- Credentials stay server-side through `SellerCourierAccount` and
  `CourierAccount`; pickup code never touches them.
- PII: pickup contact phone is business data, but the recipient phone in
  `Order.addressSnapshot` is customer PII; do not copy one into the other's
  field. Keep masking in lists where the role does not need the full value.
- No audit log exists for pickup address changes or Admin decisions.
- `deletePickup` hard-deletes without checking bookings (S3).
- Admin actions on pickup addresses need an explicit permission (reuse
  `PLATFORM_MANAGE` unless a narrower permission exists in Phase 3).

## 7. Test coverage gaps

No automated test exists for: pickup CRUD, default pickup selection, booking
choosing `defaultPickupAddressId`, order-specific pickup, cross-seller
refusal, pickup delete with bookings, pickup snapshot, pickup payload fields
per provider, pickup webhook status transition, bulk pickup, handover, or
pickup notification dedupe. Existing delivery specs cover account resolution,
queueing, Pathao rules/token/accounts, Steadfast webhook replay and COD
reconciliation only.

## 8. Phase plan (brief §24) with status

| Phase | Scope | Status |
|---|---|---|
| 0 | This audit | **Completed** (document only) |
| 1 | Database and domain design: additive fields on `SellerPickupAddress`, pickup snapshot on `CourierShipment`, `SellerWarehouse` only if the flat model cannot cover it, status/verification enum, audit table | Not started |
| 2 | Seller pickup address backend: extended CRUD, archive, types, verification, default route, validation, ownership tests | Not started |
| 3 | Warehouse / branch management | Not started |
| 4 | `CourierLocationMapping` (shared with the address workstream) | Not started |
| 5 | Order-specific pickup selection + default preference fix + pickup snapshot | Not started |
| 6 | Resolver integration: pickup validation before booking | Not started |
| 7 | Six adapters: pickup fields, remove wrong-provider ID reuse, no fake fallbacks | Not started |
| 8 | Pickup status / rider fields when the provider sends them | Not started |
| 9 | Seller Centre pickup UI (address book, warehouse, preferences, schedule, history) | Not started |
| 10 | Admin pickup address centre + mapping UI | Not started |
| 11 | Notifications + webhook pickup events | Not started |
| 12 | Security, idempotency, retry, reconciliation checks | Not started |
| 13 | Automated tests (backend + UI) | Not started |
| 14 | Production readiness report | Not started |
| — | Final report `docs/seller-address-pickup-logistics-implementation-report.md` | Not started |

## 9. Blocked / not verified

- No database in this workspace: no migration replay.
- No live courier call; provider pickup constraints (store binding, pickup
  area) must be confirmed per provider and are partly noted in the Paperfly
  and RedX audits.
- No browser run.
- Phase 1 is blocked on your approval of this audit and the additive schema
  plan.

## 10. Phase 1 schema + pickup review result (2026-12-26)

Migration `20270101000000_pickup_address_phase1` (additive, unapplied here)
adds to `SellerPickupAddress`: `pickupType`, `businessName`, `designation`,
`altPhone`, `landmark`, `mapLink`, `pickupDays`, `startTime`, `endTime`,
`preferredTime`, `emergencyContactName`, `emergencyContactPhone`,
`riderInstructions`, `verificationStatus` (`PickupVerificationStatus`),
`verificationNote`, `verifiedAt`, `verifiedByUserId`, `lastUsedAt`,
`createdByUserId`, `updatedByUserId`. New `PickupAddressAudit` table stores
append-only history per pickup. No separate `SellerWarehouse` table was added:
the flat pickup row carries the warehouse type, name and schedule.

Backend: `pickup-policy.ts` (pure rules + tests), seller pickup CRUD with the
new fields, validation and history rows; Admin review service/controller
`admin/delivery/pickup-addresses` (GET list, POST `:id/review`, audited); Admin
page `/admin/delivery/pickups`; booking accepts optional per-order
`pickupAddressId` and refuses REJECTED/FLAGGED/SUSPENDED pickups.

Still open: seller pickup form UI fields + Bangladesh geo picker; per-order
pickup selector in the seller order screen; shipment status extension and
pickup/rider statuses; bulk pickup and handover; seller/customer pickup
notifications; shipment pickup usage history filter; production readiness.
