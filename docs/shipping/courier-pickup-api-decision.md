# Courier pickup API — decision record (2026-12-26)

## Question
Can the seller pickup batch call a real courier pickup API?

## Evidence
- Pathao's published Merchant API endpoint list is: issue-token, stores,
  city-list, zone-list, area-list, merchant/price-plan, orders, orders/bulk,
  orders/{consignment_id}/info. No pickup-request endpoint is listed.
  Source: Pathao merchant developer API (login), summarised by
  <https://www.ecomdrivebd.com/blog/pathao-api-integration> and
  <https://merchant.pathao.com/courier/developer-api>.
- Steadfast's public pages and the supplier guide used for this repo list
  create order, bulk order, status and balance. A third-party npm SDK
  documents `POST /create_pickup_request` with `address_id`,
  `police_station_id`, `address`, `contact_number`, `note`, `estim_qty`
  (<https://www.npmjs.com/package/steadfast-merchant-sdk>). That is not the
  official supplier guide, and the two required ids come from the Steadfast
  panel, not from ANAN's data model.
- `SellerPickupAddress` stores ANAN geo ids and free text, not a Steadfast
  `address_id` or `police_station_id`. We cannot send a real request without
  inventing values.

## Decision
Do not call a pickup endpoint yet. A guessed endpoint or invented address id
would book a rider to the wrong place, or fail silently. The pickup batch keeps
recording the seller request and handover, which is still useful operationally.

## What is needed to finish
1. Official Steadfast pickup-request document (method, path, headers, body,
   duplicate rule) or confirmation that no such API exists.
2. Official Pathao answer: is pickup scheduled by store or by a separate call?
3. A stored mapping per seller pickup address: provider pickup address id and
   police-station id, captured from the provider panel.

## Next action
Get item 1 and 2 from the couriers. Then add `providerAddressId` and
`policeStationId` to the pickup address, a pure payload builder, a mocked HTTP
test, and one `requestPickup` call from the batch route. Keep the button
disabled with a clear message until that exists.

## Exact questions to send the couriers
1. Is there a pickup-request API separate from order creation and store
   creation? If yes, send method, path, headers, body, success and duplicate
   response.
2. If no, confirm how a merchant schedules a rider pickup (panel only, or
   automatic after order creation).
3. For Steadfast: where do `address_id` and `police_station_id` come from, and
   can they be read by API?
4. Rate limit and retry rule for a pickup request.

## Future wiring sketch (not implemented)
- Add `providerPickupIds Json?` on `SellerPickupAddress` (per provider address
  id, police-station id).
- Add `buildSteadfastPickupPayload` as a pure builder with a mocked test.
- Add `SteadfastHttp.createPickup(credentials, body)`.
- Batch route calls it once, stores provider reference and error on
  `PickupBatch`.
