# Product colour, size, SKU and QR code

The product detail page (`/products/[slug]`) shows the physical identity of the
item, not only a price. Each sellable colour × size combination is a
`ProductVariant` with a unique **SKU**, a unique internal **barcode** reference,
and its own **QR code** that reopens that exact variant.

## Data model

`apps/api/prisma/schema.prisma`

```prisma
model ProductVariant {
  id          String   @id @default(cuid())
  productId   String
  colorName   String
  colorHex    String
  size        String
  sku         String   @unique
  barcode     String   @unique
  stockOnHand Int      @default(0)
  sortOrder   Int      @default(0)
  ...
  @@unique([productId, colorName, size])
}

model ProductImage {
  ...
  colorName String?   // which colourway this photo shows
}
```

Migration: `prisma/migrations/20261129213000_product_variants` (append-only).

`barcode` stays in the database and in the API contract (the product builder has
an editable barcode field per row, 8–14 digits, auto-generated when blank): it is
the seller/ops identifier used for stock and label printing. The customer-facing PDP no longer
draws a barcode-style pattern, because that pattern was decorative and could be
mistaken for a scannable EAN/UPC symbol. The QR code is a real, scannable code.

## QR code

The QR is generated **on the server** in `app/products/[slug]/page.tsx` with the
`qrcode` package, one SVG per variant, and passed to
`components/product-variant-shop.tsx` as `qrSvg`. Nothing is generated in the
browser, so the code is present in the first HTML response and works without
JavaScript.

Payload — a deep link to the same product with the variant preselected:

```
{NEXT_PUBLIC_SITE_URL}/products/{slug}?colour={colorName}&size={size}
```

Options: `type: "svg"`, `margin: 0`, `width: 240`, `errorCorrectionLevel: "M"`,
dark `#282C3F`, light `#FFFFFF`. The PDP is a server component that receives
`searchParams`, resolves `colour` and `size` case-insensitively against the
variant list, and passes them as `initialColour` / `initialSize`. Both the colour
swatch and the size pill are therefore already selected when the scanned link
opens; invalid values fall back to the first in-stock colour and size.

The identity card renders the QR at 88 px inside a white bordered tile with a
pink "SCAN ME" caption, the instruction line and the product URL. `NEXT_PUBLIC_SITE_URL`
must be set to the public origin in any deployed environment, otherwise the
default `https://anan.com` is encoded into the code.

## API contract

`GET /api/v1/catalog/products/:slug` now also returns:

```json
{
  "images": [{ "url": "...", "altText": "...", "isPrimary": true, "colorName": "Maroon" }],
  "variants": [
    { "id": "...", "colorName": "Maroon", "colorHex": "#7B1E3B", "size": "M",
      "sku": "ANAN-KHADIPANJA-MAR-M", "barcode": "89XXXXXXXXX0", "stockOnHand": 4 }
  ]
}
```

Variants are ordered by `sortOrder`, then size. `qrSvg` is added by the web page,
not by the API.

## Storefront behaviour

`components/product-variant-shop.tsx` owns the selection:

1. **Colour** swatches (real `colorHex`, out-of-stock colours struck through).
2. The gallery filters to that colourway's photos; when a product has several
   colours, each photo carries a colour label (`components/product-gallery.tsx`).
3. **Size** pills come from the selected colour only; sold-out sizes are
   disabled and struck through.
4. A **Product identity** card shows the selected SKU with a copy button and the
   variant's scannable **QR code**, plus per-variant stock.
5. Products with no variants fall back to the plain gallery and the seller
   details; nothing is invented.

## Demo data

`prisma/seed.ts` (`seedDemoVariants`) adds three colours × four sizes to products
that have no variants, tags existing photos with those colours in rotation, and
derives deterministic SKUs and barcodes from the product slug. Demo barcodes are
`89` + a 9-digit hash + a trailing `0` (12 digits); they are unique internal
placeholders, **not** retail GTIN/EAN-13 codes, and are no longer shown to
shoppers. Replace them with supplier barcodes before any real labelling. This is
seed data for development only.

## Explicit limitations

- Cart and checkout are still keyed by product, not by variant. Selecting a
  colour and size shows the true SKU/QR but the bag stores the product; adding
  `variantId` to `CartItem` and `OrderItem` is the next increment.
- Sellers and admins now edit variants in the product builder (`product-builder.tsx`):
  colour, hex, size, SKU, barcode, price and stock per row, plus the colour ×
  size grid generator. Saving upserts by `(productId, colorName, size)` and does
  not delete and recreate variants, so existing stock and order links stay valid.
  A variant that appears in an order cannot be removed; the API answers `409`.
- Variant stock is informational on this page; it does not reserve inventory.
- The QR encodes a website URL, so a scan needs a working storefront host; there
  is no offline/GS1 payload.
