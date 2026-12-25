# Courier location mapping rollout (2026-12-26)

How to roll out destination → courier location mappings safely.

## What the code does

- Admin → Delivery → Location mapping (`/admin/delivery/location-mappings`):
  add one row per provider per ANAN geo unit (division / district / upazila /
  postcode) with the provider's own location ID. Only `VERIFIED` rows are used.
- On every booking, the server reads the recipient's district/upazila/postcode
  IDs, loads `VERIFIED` mappings for that provider, and resolves the most
  specific match first. A provider's ID never crosses to another provider.
- If no verified mapping exists, the provider's own seller settings IDs are
  used where that provider supports them; otherwise the booking is refused
  with `COURIER_LOCATION_NOT_MAPPED`. IDs are never guessed.
- A saved mapping applies to the next booking at once. The mapping list has
  no cache to clear.

## Rollout order

1. Paperfly: no location ID needed. Enable and book.
2. Steadfast: no location ID needed for the documented single booking body.
3. EcoCourier: seller can enter EcoCourier city/thana/area names/IDs in Seller
   settings. Mapping rows can fill them where seller settings are empty.
4. Pathao: add verified `cityId` + `zoneId` (+ `areaId`) rows for the
   districts and thanas the platform serves. Without them Pathao refuses with
   `COURIER_LOCATION_NOT_MAPPED`.
5. CarryBee: add verified city + zone (+ thana/area) rows.
6. RedX: add verified area IDs; RedX quote and booking need the delivery area.

## Check after each batch

- Run one test booking for a district in the batch and one outside it.
- A missing mapping must show the typed location error, never a fake location.
- Adding a row for provider A must not change provider B's booking.
