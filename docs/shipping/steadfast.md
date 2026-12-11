# Steadfast (Packzy) for sellers

Steadfast is one of the six RouteXpress couriers ANAN supports. A seller
connects their own Steadfast merchant account and ANAN books parcels from
the seller's pickup address to customers anywhere in Bangladesh.

Base URL: `https://portal.packzy.com/api/v1`. Every call sends the
`Api-Key` and `Secret-Key` headers — there is no login step and no token
to refresh. Wrong keys answer 401; repeated bad keys lock the client out
(429), so never retry a 401 in a loop.

## How a seller enables it

1. Seller panel → **My Courier Partners** → **Steadfast**.
2. Fill in two fields:
   - **Api-Key (API key)** — from the Steadfast merchant panel, API keys
     section.
   - **Secret-Key (secret key)** — same panel. Anyone with both keys can
     book on the account, so treat the pair as a password.
3. **Connect account**, then **Test connection**. The test calls
   `GET /get_balance` (read-only, books nothing). Correct keys pass;
   wrong keys fail with Steadfast's own error.
4. Add a **pickup address** and mark a default. Optionally **Make
   default** so Steadfast is pre-selected for every order.

Keys belong to one business profile: a key issued for one business books
only onto that business and reads only its parcels and payouts. A seller
with several businesses needs a separate connection per business — ANAN
stores one encrypted account per seller per courier.

The platform can also provide shared keys through server env vars
(`STEADFAST_API_KEY`, `STEADFAST_API_SECRET`). Seller-owned accounts
always win.

## Booking

`POST /create_order` with `invoice` (ANAN's `ANAN-…` reference),
`recipient_name`, `recipient_phone`, `recipient_address`, `cod_amount`
(taka), `item_description` and `total_lot`. ANAN truncates name/address
to Steadfast's documented limits before sending (invoice 100 chars,
address 250 in the validator).

- **Duplicate invoice:** Steadfast refuses a second parcel on the same
  invoice. If a booking times out and is retried, ANAN looks the invoice
  up with `GET /status_by_invoice/{invoice}` and reuses that parcel
  instead of failing — a retry can never double-book.
- Tracking code is shown to seller and buyer with a
  `portal.packzy.com/track/…` link.

## Status

ANAN reads status by invoice first, then by consignment id
(`/status_by_cid`). Answers are cached 60 seconds by Steadfast; the
refresh button is the safe way to ask, and webhooks
(`/api/v1/delivery/webhooks/steadfast`) cover automatic updates.

Status words (from the API guide) map as follows:

| Steadfast word | ANAN meaning |
|---|---|
| `pending`, `in_review`, `hold` | LABEL_CREATED |
| `*_approval_pending` (delivered / partial / cancelled) | IN_TRANSIT — rider's word, not confirmed yet |
| `delivered`, `partial_delivered` | DELIVERED |
| `cancelled` | DELIVERY_FAILED |
| `*_return_received` | RETURNED |
| `exceptional`, unknown | UNKNOWN (never auto-delivered) |

Never settle books on an `*_approval_pending` word: ANAN waits for the
confirmed `delivered` / `partial_delivered` / `cancelled`.

## Cancel = return request

Steadfast has no cancel call. ANAN's cancel uses
`POST /create_return_request` with the consignment id, the invoice and
the reason, which brings the parcel back. The shipment is marked
cancelled locally only after Steadfast accepts the request.

## Limits

- A live booking needs real seller (or platform env) keys. Key samples in
  public docs must never be committed or pasted into code — a seller's
  keys stay encrypted per seller and are returned by no API.
- Rate limits (Steadfast side): 1,000 requests/minute, 6,000 bookings.
