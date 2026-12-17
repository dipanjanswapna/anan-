# Customer account portal

`/account` is the shopper's own dashboard. It is a client component,
`components/account/account-portal.tsx`, wrapped by `app/account/page.tsx` with
the standard site header and footer. Every panel reads real data from the
customer API through the `/api/account/*` proxy; no order, coupon or wallet value
is mocked in the UI.

## Layout

- Container max width **1080px**; page header shows `Account` (18px bold
  `#282C3F`) with the customer name (13px `#535766`) and a 1px `#EAEAEC` rule.
- **≥1024px:** 240px sidebar with a 1px `#EAEAEC` right border and a
  `calc(100% - 240px)` content column (24–32px padding).
- **<1024px:** no sidebar. The overview shows a `#F5F5F6` profile card (72px
  avatar, name, email, phone, outline `EDIT PROFILE`) followed by stacked menu
  tiles grouped exactly like the sidebar. Opening a tile replaces the view and
  shows a `← Back` control.

Sidebar groups, each separated by a 1px divider:

| Group | Items |
|---|---|
| Overview | Overview |
| Orders & Returns | Orders & Returns |
| Credits & Rewards | Coupons, App Wallet, Loyalty Points |
| Account | Profile, Saved Cards / Payment Methods, Addresses, Delete Account |

The active item is `#FF3F6C`, bold 700, with a light pink background and a pink
dot marker.

## Sections

### Overview
`#F5F5F6` profile banner (72px avatar, name, email, phone) with an outline
`EDIT PROFILE` button (1px `#D4D5D9`, 12px bold), a 3-column grid of quick-action
cards (Orders, Collections & Wishlist, Wallet, Addresses, Coupons, Profile) with
the hover shadow `0 2px 12px rgba(0,0,0,0.06)`, the latest order summary, and a
full-width pink `LOGOUT` button. Statistics are derived from the loaded data —
no hard-coded counts.

### Orders & Returns
Search box (order id, store or item name) plus a `FILTER` panel with status
(On the way, Delivered, Cancelled, Returned) and time (Last 30 days, Last 6
months) filters. Filters, search, sort and paging are sent to
`GET /customers/me/orders`, which returns the page and the tab counts; nothing
is filtered only in the browser. The same server-side list powers the standalone
`/orders` page. Each card shows a status badge (Delivered `#03A685`, In transit
`#FF905A`), the order reference and date, an 80×60 `#F5F5F6` thumbnail (60×80
portrait), the seller store name, item title, quantity and line total, page
controls (20 per page), and a Track order link to `/orders/[id]`, where the
cancel, return and chat actions live.

Order detail shows a vertical stepper (completed steps `#03A685`, pending
`#D4D5D9`), the customer-safe `history` timeline (newest first, internal events
hidden), the per-seller items, courier shipment events when present, and a
`DOWNLOAD INVOICE` button. See
[Customer order history](../orders/order-history.md). The invoice is generated in the browser from the real
order payload (items, prices, address snapshot) and opened in a print window, so
no invoice record is invented or stored.

### Coupons
Tickets with the discount on the left (`#03A685` bold), terms and expiry on the
right, a dashed `#D4D5D9` divider, and the code with `COPY CODE`. Data comes from
`GET /api/v1/customers/me/coupons`, which lists active, unexpired `Coupon` rows.

Checkout redeems codes through the central pricing engine inside the order
transaction; the server prices the cart and never trusts a browser amount.

### App Wallet
Balance rendered large, then credited and debited totals and a transaction table
(credit green, debit pink). `GET /api/v1/customers/me/wallet` derives the balance
as `sum(CREDIT) − sum(DEBIT)` from the append-only `WalletTransaction` ledger, so
the headline can never drift from the rows below it. A new customer starts at
৳0 with an empty state; top-ups and wallet payments are not enabled and the UI
says so.

### Loyalty Points
The existing membership API: tier badge, points balance, lifetime spend, distance
to the next tier, points ledger and tier benefits. Points redeem at checkout
(100 points = ৳1 off, capped at the goods total after promo discounts); spent
points are returned when the shopper cancels before seller acceptance, and a
refunded return claws back the points that amount earned. Points expire 24
months after they are earned; the API returns `expiryRule` and
`pointsExpiryMonths`, and an expired earn row appears in the ledger as
`POINT_EXPIRY`. Support can correct a balance with an audited Admin adjustment
(`POST /admin/membership/customers/:userId/points`, visible as
`ADMIN_ADJUSTMENT`).

### Profile
Key/value table (name, email, mobile, member since) with a green ✓ on verified
values, and a full-width pink `EDIT` button that reveals the inline form for name
and email. The phone number stays read-only because changing it needs a fresh
OTP.

### Saved Cards / Payment Methods
Honest empty state: ANAN accepts cash on delivery only, no card has ever been
stored, and no card form is shown.

### Addresses
`+ ADD NEW ADDRESS` outline button in `#FF3F6C`, address cards with a `#F5F5F6`
HOME/OFFICE-style label pill and a 50/50 `EDIT | REMOVE` footer split by a
vertical divider. The editor is a 480px modal with floating-label fields,
Home/Work radio pills and a full-width `SAVE ADDRESS` button. It posts to
`POST /customers/me/addresses` or `PATCH /customers/me/addresses/:id`.

### Delete Account
Explains what closing does, requires typing `DELETE`, then calls
`DELETE /api/v1/customers/me`.

`Order.userId` is `onDelete: Restrict`, so the account is **closed, not erased**:
the service refuses while any seller order is `PENDING_ACCEPTANCE`, `ACCEPTED`,
`PROCESSING` or `SHIPPED`; otherwise, in one transaction, it revokes every
session, clears cart, wishlist and saved addresses, and anonymises the user
(`isActive: false`, name replaced, email and phone set to `null`). Order records
and their address snapshots remain for accounting.

## API surface used

| Web route | API route | Notes |
|---|---|---|
| `GET /api/account/me` | `GET /customers/me` | profile |
| `PATCH /api/account/me` | `PATCH /customers/me` | name and email |
| `DELETE /api/account/me` | `DELETE /customers/me` | close account |
| `GET /api/account/me/orders` | `GET /customers/me/orders` | server-side `page`, `limit`, `status`, `search`, `from`, `to`, `sort`; returns `orders`, `pagination` and `counts`; items include `storeName`, `productSlug`, `returnStatus` and a primary `image` |
| `GET /api/account/me/orders/:id` | `GET /customers/me/orders/:id` | adds `storeName`, `storeSlug` and the customer-safe `history` timeline (raw `events` removed) |
| `GET /api/account/me/coupons` | `GET /customers/me/coupons` | active, unexpired coupons |
| `GET /api/account/me/wallet` | `GET /customers/me/wallet` | derived balance and ledger |
| `GET /api/account/me/loyalty` | `GET /customers/me/loyalty` | unchanged |
| `GET/POST/PATCH/DELETE` addresses | `/customers/me/addresses…` | unchanged |

The proxy route `apps/web/src/app/api/account/[...path]/route.ts` only forwards
the allow-listed paths and methods above, and attaches the `anan_session` token
server-side.

## Data

Migration `prisma/migrations/20261129220000_customer_coupons_wallet` adds:

- `Coupon` (`CouponDiscountType`: `PERCENT` | `FLAT`, `discountValue`,
  `minSpendPaisa`, `maxDiscountPaisa`, `expiresAt`, `isActive`).
- `WalletTransaction` (`WalletTransactionType`: `CREDIT` | `DEBIT`,
  `amountPaisa`, `description`, unique optional `reference`).

`prisma/seed.ts` (`seedDemoCoupons`) creates two demo codes, `ANAN10` and
`WELCOME150`. They are development seed data, not live promotions.

## Limitations

- Coupon codes redeem at checkout via the central pricing engine; the
  personal `Coupon` collect/used list remains informational.
- Wallet top-ups and paying from the wallet are not implemented; the balance
  moves when a refund is credited (Admin return refund with method `WALLET`)
  or another credit is written to the ledger.
- No order rating or review widget. ANAN has no verified-purchase review system,
  so the portal does not show invented ratings or ask for a review it cannot
  store.
- The account portal is client-rendered after sign-in; there is no server-side
  session check on `/account` itself (the API returns 401 and the UI redirects to
  `/login?next=/account`).
- Invoices are generated in the browser and are not stored server-side.
