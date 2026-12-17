# Cart, checkout and delivery pricing

## Status

Complete for cash on delivery and the SSLCommerz hosted path. The browser never
calculates an amount: every cart, quote, order and payment total is priced on
the server from the live cart and the delivery rate table.

## Cart

- `CartItem` is keyed by `(userId, productId, variantId)`. A product with colour
  and size options must be added with a `variantId`; a product without options
  keeps one null-variant line. Two colours or sizes of the same product are two
  cart lines.
- `GET /customers/me/cart` returns the effective unit price for each line. A
  `ProductVariant.pricePaisa` overrides the product price when it is set; the
  checkout charges the same effective price.
- Add, update and remove all validate the variant against the product and check
  stock. Stock is revalidated at checkout.

## Delivery pricing

- `DeliveryRate` holds one row per destination division plus a `DEFAULT` row.
  Each row stores the cash-on-delivery fee, an optional free-delivery subtotal
  threshold and the delivery window. Ops can change a fee by updating the table;
  no code deploy is needed.
- The address division is normalised before lookup (case, punctuation, common
  English spellings and Bangla names). An unknown division uses `DEFAULT`; it
  never borrows another division's fee.
- Each seller in a multi-seller cart ships separately and is charged the rate
  once, against that seller's discounted subtotal. Free delivery applies per
  seller above its threshold.
- Each active `DeliveryRate` also has a per-500 g weight step
  (`weightFeePerStepPaisa`) and daily/active flags. The shipment fee before
  offers is zone fee + weight steps; the free-delivery engine then subtracts
  the single highest eligible benefit (minimum-order rule, product rule, coupon
  shipping discount or the legacy per-zone threshold). The fee never goes
  negative.
- `Order.deliveryFeePaisa` is the sum. Each `SellerOrder.deliveryFeePaisa` holds
  its own share; the quote also returns `grossFeePaisa` (before offers),
  `shippingDiscountPaisa` and `totalPaisa` (payable), so the cart and checkout
  rows add up exactly.
- Public estimates use the same engine. `GET /delivery/quote` and
  `GET /delivery/postcode` (also `GET /customers/delivery-check`) accept
  `division`, `subtotalPaisa`, optional `weightGrams` and optional
  `productId`/`variantId`/`categoryId`/`sellerId`, and run the active rate +
  active free rules through `quotePublicDelivery`. Coupon shipping needs a real
  cart and is resolved by the checkout quote.

## Quote before checkout

- `POST /customers/me/checkout/quote` with `{ addressId, promoCode? }` prices the
  cart, promotions and delivery for the selected address and returns:
  - `quote`: subtotal, discount, total (goods after discounts plus delivery),
    promo code, discount rows and rejected rows.
  - `delivery`: total fee, per-seller breakdown with fee and free-delivery flag,
    and the delivery window.
  - `itemCount`.
- The cart page (`/cart`) loads the customer's addresses, selects the default
  (or the shopper's choice) and calls this endpoint to show the live delivery
  charge, any free-delivery discount, per-seller rows, delivery days and the
  running total. Changing the address re-prices immediately; the chosen address
  is passed to `/checkout?address=<id>` so checkout starts with the same one.
- The checkout page calls this endpoint whenever the address or promo code
  changes. The order is created from the same `pricedCheckout` function, so the
  displayed and stored totals cannot drift. The summary shows delivery charge
  before offers, the free-delivery discount and the payable delivery fee as
  separate lines.
- The product-page postcode check sends the product id and weight (one item)
  and shows the same zone + weight + offer estimate, labelled as an estimate
  until the full cart is priced at checkout.

## Checkout

- `POST /customers/me/checkout` validates the address, availability, variant
  choice, stock, promotions and delivery, then creates the parent `Order`, one
  `SellerOrder` per seller with its delivery fee, the `OrderItem` rows with variant
  snapshots and the outbox event. Stock is decremented for the variant and the
  aggregate product. The cart is cleared.
- Cash on delivery sets the order and promo redemption committed. SSLCommerz
  keeps the redemption reserved until the gateway confirms payment.
- The response includes `payment.requiresOnlinePayment` so the browser only opens
  the gateway when the API can actually process it.
- Idempotency is by `(userId, idempotencyKey)`: a retry returns the existing
  order.
- Online payment is covered by the SSLCommerz hosted flow; bKash and Nagad
  direct integration is still absent.

## Variant price

- `ProductVariant.pricePaisa` overrides `Product.pricePaisa` in the cart, the
  checkout quote and the order line. The product page passes the selected
  variant's price to the purchase actions. When no override is set, the product
  price is used.

## Related

- [Pricing and promotion engine](pricing-promotion-engine.md)
- [Courier tracking](../shipping/courier-tracking-and-admin-monitoring.md)
