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
- `Order.deliveryFeePaisa` is the sum. Each `SellerOrder.deliveryFeePaisa` holds
  its own share.

## Quote before checkout

- `POST /customers/me/checkout/quote` with `{ addressId, promoCode? }` prices the
  cart, promotions and delivery for the selected address and returns:
  - `quote`: subtotal, discount, total (goods after discounts plus delivery),
    promo code, discount rows and rejected rows.
  - `delivery`: total fee, per-seller breakdown with fee and free-delivery flag,
    and the delivery window.
  - `itemCount`.
- The checkout page calls this endpoint whenever the address or promo code
  changes. The order is created from the same `pricedCheckout` function, so the
  displayed and stored totals cannot drift.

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
