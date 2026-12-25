# Customer address and courier recipient pipeline — Phase 1 audit

Date: 2026-12-26. Branch: `freebuff/418b6db79c0a9ee1b4324115` (uncommitted).
Scope: **Phase 1 — Repository Audit and Architecture Report** only. No code,
schema or migration was changed in this phase.

Method: source reading of the schema, the customer, preorder, seller and
delivery modules, the installed `routexpress-bd@1.2.1` package, the web
components and the existing Jest suites. No browser run, no live courier call.

## 1. Existing functionality

| Area | Where | What exists |
|---|---|---|
| Customer address model | `CustomerAddress` (`schema.prisma:371`) | `label`, `recipientName`, `phone`, `division`, `district`, `upazila`, `area`, `addressLine`, `postalCode`, geo IDs (`divisionId`, `districtId`, `upazilaId`, `unionId`, `cityCorporationId`, `postcodeId`), `latitude`, `longitude`, `isDefault` |
| Address API | `customers.controller.ts:44-69`, `customers.service.ts:242-345` | list, create, update, delete under the customer session; every query filters `userId`; default handling runs in a transaction |
| Geo dataset | `data/geo`, `apps/web/public/geo/*.json` (bangladesh-geocode) | Used by `bangladesh-address-picker.tsx` only. No server-side geo lookup endpoint or validator |
| Address Book UI | `account/account-portal.tsx` (`addresses` section) | list, add, edit, delete, set default |
| Checkout | `customer-checkout.tsx`, `customer-commerce.service.ts:411-420`, `checkout` (~line 880) | cards + picker; sends `addressId`; server checks `findFirst({ id, userId })`; price, COD and delivery fee come from the server |
| Snapshot | `customer-commerce.service.ts:903-913` | `Order.addressSnapshot` copies `recipientName`, `phone`, `division`, `district`, `upazila`, `area`, `addressLine`, `postalCode`, `label` |
| Multi-vendor | `SellerOrder`, `CourierShipment.sellerOrderId @unique` | one parent order, one snapshot, one shipment per seller order |
| Booking | `delivery.service.ts` `bookDelivery`, `recipientOf` (:1558), `CourierClient.book` | joins the snapshot text, normalizes the phone, picks a pickup address, builds the provider payload, saves tracking and `pickupAddressId` |
| Seller pickup | `SellerPickupAddress`, `seller-couriers.service.ts:326-430`, `delivery.controller.ts` | CRUD, default flag, `SellerCourierPreferences.defaultPickupAddressId` stored |
| Courier identifiers | `CmsSetting` key `courier_identifiers:<sellerId>`, `delivery.service.ts:1484-1546`, `seller-delivery.tsx` | seller-entered Pathao city/zone/area, REDX store/area, CarryBee store, EcoCourier city/thana/area/zip |
| Phone helper | `normalizeBdPhone` in `courier-providers.ts:95`, second copy in `payments/mfs/mfs.service.ts:50` | strips non-digits; `880` prefix → `0` |
| Tests | `delivery/*.spec.ts` | cover permissions resolver, account queue, Pathao rules/token/accounts, Steadfast webhook replay, COD payout recon. No address, snapshot, pickup or payload test |

## 2. Missing functionality

1. **No geo validation on the server.** `divisionId/districtId/upazilaId/...` are optional unverified integers. The text fields are not checked against the IDs or the hierarchy.
2. **No mapping table.** There is no `CourierLocationMapping` model, no Admin mapping screen and no mapping per destination. The seller stores **one** set of provider IDs for the whole shop, so every customer in every district is booked with the same Pathao city/zone, REDX area and EcoCourier city/thana.
3. **No address fields for alternate phone, address type, delivery note, relationship, house/road/floor, phone verification.** `label` is the only type.
4. **No snapshot version, timestamp, geo IDs, coordinates or alternate phone** in `Order.addressSnapshot`. `preorder.service.ts` writes a second snapshot shape; both must stay compatible.
5. **No pickup snapshot.** `CourierShipment.pickupAddressId` points to a row the seller can edit or delete (`onDelete: SetNull`); the historical pickup address is lost or changes.
6. **No address correction workflow or audit** (before or after booking).
7. **No Admin address/mapping/booking-failure view.**
8. **No default-address endpoint** (`PATCH { isDefault: true }` exists, a dedicated route does not) and no "duplicate address" helper.
9. **No rate limit or audit log** on address create/update/delete.

## 3. Incorrect or risky behaviour

| # | Finding | Evidence | Risk |
|---|---|---|---|
| R1 | Fake fallback values are sent to couriers | `recipientOf`: name `"Customer"`, address `"Bangladesh"`, city `"Dhaka"`, thana/area `"Unknown"` | Wrong parcel or refused parcel; real booking on guessed data |
| R2 | REDX area ID can be sent to Pathao | `delivery.service.ts:1805` `areaId: ids.pathaoAreaId ?? ids.redxDeliveryAreaId` | Wrong provider ID in a live booking |
| R3 | CarryBee receives Pathao identifiers | `:1803-1805` `cityId/zoneId/areaId` come from `pathaoCityId/ZoneId/AreaId` | Wrong CarryBee area or silent wrong booking |
| R4 | CarryBee zone uses Pathao zone | same lines; CarryBee has no own zone field | Same as R3 |
| R5 | Precedence expression is ambiguous | `:1803` `cityId: ids.pathaoCityId ?? ids.carrybeeStoreId ? ids.pathaoCityId : undefined` | A CarryBee store string makes the condition true, value becomes `undefined` or the Pathao ID |
| R6 | One identifier set for all destinations | identifiers are per seller, not per customer district/upazila | Any seller cannot serve customers in two areas with Pathao/REDX/EcoCourier |
| R7 | `defaultPickupAddressId` is ignored by booking | `delivery.service.ts:1754` uses `isDefault desc, createdAt asc`; `SellerCourierPreferences.defaultPickupAddressId` read only in `seller-couriers.service.ts` | Seller's chosen default pickup is not used |
| R8 | Silent truncation of address / item text | Steadfast `recipientName.slice(0,100)`, `recipientAddress.slice(0,250)`, REDX 500, item description 200/250 | Location detail can be cut without warning |
| R9 | Hardcoded weights | Pathao `item_weight: 0.5`, CarryBee `item_weight: 500`; seller parcel weight is not used | Wrong charge / wrong courier bill |
| R10 | Snapshot has no geo IDs, so booking depends on live seller identifiers | `:1756-1812` | A later identifier edit changes how an old order can be booked |
| R11 | Booking falls back to the account phone when the snapshot phone is bad | `:1761` `recipient.phone || normalizeBdPhone(order.user.phone)` | Parcel goes to a different recipient number than the snapshot |
| R12 | `normalizeBdPhone` does not handle `00880…` and silently keeps junk digits | `courier-providers.ts:95`; booking only checks `/^01\d{9}$/` afterwards | Inconsistent stored phone; DTO save path does not normalize |
| R13 | `Order.addressSnapshot` lacks a version; two writers (checkout and preorder) | `preorder.service.ts` also writes it | Future field changes can break old readers |
| R14 | No check that geo IDs exist and belong to the parent | DTO only `@IsInt()` | Broken hierarchy saved |
| R15 | `isDefault: false` on a non-default address, or `true` on update, does not lock concurrent default writes | transaction only, no row lock / conditional update | Two defaults under a race (needs test) |
| R16 | `deleteAddress` allows deleting an address used by an open cart/checkout | `customers.service.ts:327` | Checkout with a deleted `addressId` fails at order time (safely, but late) |

## 4. Duplicate functionality

- **Phone normalization is written twice**: `delivery/courier-providers.ts:95` and `payments/mfs/mfs.service.ts:50`. Phase 5 must keep one shared utility and make the other delegate.
- **Address formatting is written in several places**: `recipientOf` (delivery), checkout card, account portal, tracking screen. A shared normalizer/formatter is needed.
- **Address UI exists in two screens**: account portal (address book) and checkout (inline add form). Reuse the same picker and validation; do not build a third.
- **Geography data exists once** (`data/geo`), but no server reader; do not copy it.

## 5. Database changes required (proposal for Phase 2)

All additive and backward compatible. No new address table.

| Model | Change | Why |
|---|---|---|
| `CustomerAddress` | `altPhone String?`, `deliveryNote String?`, `addressType String?` (HOME/OFFICE/BUSINESS/OTHER; keep `label` display), `roadOrArea` fields only if needed, `phoneVerifiedAt DateTime?`, `phoneVerifiedSource String?` | Brief §4, §5 |
| `SellerPickupAddress` | geo IDs (`divisionId`…`postcodeId`), `latitude/longitude`, `instructions`, `contactPhone` already present | Same mapping needs for pickup |
| `CourierShipment` | `pickupSnapshot Json?`, `corridorSnapshot` reuse of `addressSnapshot` version, `addressSnapshotVersion Int?` on `Order` | Immutable history after pickup edit |
| `Order` | `addressSnapshotVersion Int @default(1)`; snapshot keeps old keys for legacy readers | Brief §7 |
| New `CourierLocationMapping` | `provider`, `level` (DISTRICT/THANA/POSTCODE/AREA), `ananGeoId`, `ananName`, `providerCityId`, `providerZoneId`, `providerAreaId`, `providerStoreId`, `status` (VERIFIED/UNVERIFIED/DISABLED), `verifiedAt`, `verifiedByUserId`, `source`; unique `(provider, level, ananGeoId, providerStoreId?)`; index `(provider, ananGeoId)` | Brief §11, §9 |
| New `CourierMappingAudit` (or reuse existing audit pattern) | mapping create/update/disable actor, before/after | Audit |
| New `AddressCorrectionAudit` | orderId, sellerOrderId, oldSnapshot, newSnapshot, actor, reason, at | Brief §14 |
| No change | `SellerCourierPreferences`, `CourierSetting`, `CourierPermission`, `CourierAccount` | Reuse |

A migration must be reviewed, replayed on an empty DB and applied by release
job; none is applied here (no PostgreSQL in this workspace).

## 6. Frontend changes required

| Screen | Change | Phase |
|---|---|---|
| Account → Addresses | type selector, alternate phone, delivery note, duplicate action, default badge, delete confirmation | 3 |
| Checkout | address cards with type/alt phone, confirm block, backend error display per field; no fake defaults in form | 3/4 |
| Seller → Pickup addresses | full geo picker (reuse Bangladesh picker), per-courier default pickup display | 7 |
| Seller → Delivery settings | show resolved mapping per destination; remove manual city/zone guessing where mapping exists | 6/7 |
| Admin → Delivery → Location Mapping | new centre: filter by provider, list mappings, missing-mapping report, verify/disable, audit | 8 |
| Admin → Orders | recipient snapshot, pickup used, provider IDs, booking failures caused by address, correction review | 9 |
| Customer order tracking | per-seller shipment block with courier, tracking, events; masked phone | 9 |

## 7. Backend changes required

1. Shared `normalizeBdPhone` with `+880`, `880`, `00880`, local forms; one copy.
2. Server-side geo validation service that reads `data/geo`; validates hierarchy and IDs; no frontend trust.
3. `RecipientAddressNormalizer`: builds the address string, rejects empty parts, removes every fake fallback (`"Dhaka"`, `"Bangladesh"`, `"Unknown"`, `"Customer"`), checks limits, applies a deterministic formatter for long addresses.
4. `CourierLocationResolver`: looks up `CourierLocationMapping` by provider + ANAN district/upazila/postcode; returns typed error when missing; never falls back to another provider's ID (fixes R2–R6).
5. `CourierAddressMapper` per provider: pure functions producing the documented payload; missing required ID throws before any provider call.
6. Booking validation pipeline in the order of brief §12; idempotency check before validation of external data.
7. Pickup selection: use `SellerCourierPreferences.defaultPickupAddressId` first, then `isDefault`, then oldest; block if none; write `pickupSnapshot`.
8. Address snapshot writer: single helper used by checkout and preorder; snapshot includes geo IDs, alt phone, note, version, timestamp; legacy keys preserved.
9. Address correction endpoint with audit; no mutation of a booked shipment snapshot without courier cancel/rebook.
10. Admin mapping CRUD + missing-mapping report + address-related booking failures.
11. Redaction: `CourierWebhookEvent.rawBody` keeps full recipient name/phone/address today; review retention or redact recipient fields while keeping provider references.

## 8. Provider-specific mapping gaps

| Provider | Current fields sent | Uses customer address for location ID? | Gap |
|---|---|---|---|
| Steadfast | `recipient_name`, `recipient_phone`, `recipient_address`, `invoice`, `cod_amount`, `item_description`, `total_lot`, `delivery_type` | No IDs needed | Silent 250-char truncation; no formatter; phone/name fallbacks |
| Pathao | `recipient_name`, `recipient_phone`, `recipient_address`, `recipient_city`, `recipient_zone`, optional `recipient_area`, `store_id` | **No** — seller identifier set | IDs not per destination; REDX area can leak into `recipient_area`; hardcoded weight 0.5 kg |
| REDX | `customer_name`, `customer_phone`, `customer_address`, `delivery_area` (name), `delivery_area_id`, `merchant_invoice_id`, `cash_collection_amount`, `pickup_store_id`, weight, value | **No** — one `redxDeliveryAreaId` per seller | `delivery_area` falls back to `"Bangladesh"`; one area for all customers |
| CarryBee | `recipient_name`, `recipient_phone`, `recipient_address`, `store_id`, `city_id/zone_id/area_id` | **No** — takes Pathao identifiers | Wrong provider IDs (R3/R4); `item_weight` fixed 500 |
| Paperfly | `customerName`, `customerPhone`, `customerAddress`, `merchantOrderReference`, `storeName`, `productBrief`, `packagePrice`, `max_weight` | No IDs (text only) | `custAltPhone`, `specialInstruction` not sent; no address length rule; packagePrice = COD (meaning unconfirmed) |
| EcoCourier | `recipient_name`, `recipient_mobile`, `recipient_address`, `recipient_city`, `recipient_thana`, `recipient_area`, `recipient_zip` | Partial: seller `ecourier*` overrides, else snapshot text | Falls back to `"Dhaka"` / `"Unknown"`; ZIP may be empty; thana/area strings instead of verified codes |

## 9. Security and privacy gaps

1. Customer ownership checks exist on address CRUD and checkout (`userId` filter). Refused path is coded but has **no test**.
2. Geo IDs and texts are not validated; a malformed address is accepted.
3. No audit log for address edits/deletes; no rate limit on address writes.
4. PII: `CourierWebhookEvent.rawBody` stores full recipient name, phone and address long-term. `ShipmentEvent.description` may carry courier text. Logs must redact phones.
5. No recipient-phone verification model or link to the existing OTP/session policy. Do not claim account-phone verification for a different recipient number.
6. Provider identifiers are entered by sellers in a free JSON setting; nothing proves a Pathao city ID is truly Pathao's. The mapping table with `verifiedBy` is the control.
7. No Admin permission split for viewing full recipient PII; today any delivery-viewing Admin can see the whole snapshot.
8. Seller sees the customer address of their own SellerOrder through admin/seller order views; confirm no endpoint returns another seller's order snapshot.

## 10. Test coverage gaps

No automated test covers any of the following today:

- Customer address create/update/delete/default, ownership refused path, invalid phone, invalid geo hierarchy.
- Checkout with a foreign `addressId`, snapshot content, snapshot unchanged after edit/delete of the source address, multi-seller snapshot equality.
- `recipientOf` / address normalizer: no fake fallback, long address formatting, phone forms (`+880`, `880`, `00880`).
- Courier payloads for all six providers with mocked clients; missing mapping blocks booking; wrong provider ID rejected.
- Seller pickup: own pickup used, `defaultPickupAddressId` respected, missing pickup blocks, pickup snapshot unchanged after edit.
- Phone redaction in logs and webhook storage.
- Existing suites: `duplicate-order-checkout.spec.ts` covers idempotency only; it does not assert the snapshot.

## 11. Roadmap (matches brief §22)

| Phase | Scope | First failing → passing check |
|---|---|---|
| 1 | This audit | Document only |
| 2 | Schema additions + geo validation + shared phone normalizer + snapshot helper/version | Address validation tests, migration replay |
| 3 | Address Book UI/API completion (type, alt phone, note, duplicate, default route) | Address service + ownership tests |
| 4 | Checkout selection + immutable snapshot hardening (checkout and preorder) | Snapshot stability tests |
| 5 | Normalizer + geo resolver + location resolver + address mapper | Pure unit tests |
| 6 | Six provider mappers, fix R2–R6, remove fake fallbacks, block missing mapping | Mocked provider payload tests |
| 7 | Pickup default preference fix + pickup snapshot + geo picker | Pickup selection tests |
| 8 | Admin Location Mapping Centre + missing-mapping report | Controller permission + refused-path tests |
| 9 | Customer tracking per seller shipment + Admin address/booking-failure visibility | Service access tests |
| 10 | Full test matrix, security review, docs (`customer-address-management.md`, `customer-address-snapshot.md`, `courier-recipient-mapping.md`, `bangladesh-courier-location-mapping.md`, `seller-pickup-address.md`, `customer-address-security.md`) | All owning Jest suites + `tsc --noEmit` + web checks |

## 12. Limitations of this audit

- No live courier call and no browser run.
- No database was available, so the migration replay claim is a plan only.
- The CarryBee and EcoCourier payload requirements are taken from the
  installed `routexpress-bd@1.2.1` types and our adapter, not from a fresh
  provider document.

## 13. Phase 2 + mapping + default pickup result (2026-12-26)

Implemented on this branch (migration `20261231000000_address_mapping_phase2`,
unapplied here):

- Schema: `CustomerAddress.addressType/altPhone/deliveryNote`;
  `Order.addressSnapshotVersion`; `SellerPickupAddress` geo IDs, coordinates,
  instructions, `isActive`, `archivedAt`; `CourierShipment.pickupSnapshot`,
  `addressSnapshotVersion`; new `CourierLocationMapping`.
- One shared phone normalizer `common/bd-phone.ts` (+880, 880, 00880, local);
  delivery and `mfs.service.ts` both use it.
- `common/bd-geo.ts` validates geo IDs and hierarchy from the existing
  `apps/web/public/geo` files; used by customer address create/update, pickup
  create/update and booking.
- `customers/address-snapshot.ts` is the single snapshot writer (v2, legacy
  keys preserved); checkout and pre-order both use it.
- `delivery/address-rules.ts`: strict recipient normalizer (no fake values,
  no silent truncation), verified-mapping location resolver (thana → postcode
  → district; only same-provider seller IDs as fallback), pickup chooser
  (preference → default → oldest active), pickup snapshot.
- Booking changes: `defaultPickupAddressId` honoured; active pickup required;
  Pathao/CarryBee/REDX get only their own IDs; REDX area ID no longer reaches
  Pathao; CarryBee gets its own city/zone/area fields; CarryBee weight uses the
  real parcel weight; Pathao/CarryBee require weight; EcoCourier fake
  `Dhaka`/`Unknown` values removed; Steadfast/other length limits refused
  with a clear message instead of cut.
- Admin location mapping API (`admin/delivery/location-mappings`, audited,
  `PLATFORM_MANAGE`) and page `/admin/delivery/location-mappings`.
- Pickup delete now archives; list hides archived rows.

Checks: `prisma validate` 0, `prisma generate` 0, API `tsc --noEmit` 0,
`nest build` 0, Jest delivery + COD + MFS 15 suites / 127 tests pass, web
`tsc --noEmit` 0. Not verified: migration replay on PostgreSQL, live courier
call, browser run. Still open: per-order pickup selection, address correction
audit, Admin booking-failure view, webhook rawBody PII retention review,
address create/delete rate limiting, pickup geo picker UI.
