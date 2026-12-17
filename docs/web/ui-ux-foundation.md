# Web UI/UX Foundation

> Scope: the Next.js storefront in `apps/web`. This document describes the shared design primitives, the public route map, and the UI states every page is expected to provide. It does not claim visual or browser QA — see "Verification status" at the end.

## Design direction

ANAN keeps a calm, mobile-first retail feel: generous white space, soft lavender surfaces, one strong purple brand colour and small, confident type. Bilingual content is shown as a primary English line with an optional Bangla line, never as a language toggle that does not exist yet.

| Token | Value | Use |
|---|---|---|
| Brand primary | `brand-600` `#7434df` | Primary actions, active filters, links |
| Brand surface | `brand-50` `#f5f0ff` | Selected chips, icon tiles, quiet panels |
| Ink | `#201936` / `#302344` | Headings and body copy |
| Muted text | `#8f849e` / `#a097ad` | Secondary copy and metadata |
| Page background | `#fcfbfe` | Public listing pages |
| Border | `#eeeaf3` | Cards and dividers |
| Radius | `rounded-2xl` / `rounded-3xl` | Cards and hero panels |
| Shadow | `shadow-soft` | Hover lift only, never static noise |

Typography uses Inter with Noto Sans Bengali as the fallback, both loaded through `next/font` in `src/app/layout.tsx`.

## Shared primitives

- `components/site-header.tsx` — sticky header, search, category nav, cart count from the signed-in cart, mobile menu that closes on navigation.
- `components/site-footer.tsx` — single footer used by all public pages; only links to routes that exist.
- `components/catalog-product-card.tsx` — real catalogue card: approved image or placeholder, discount badge from compare-at price, out-of-stock overlay, seller line.
- `components/product-card.tsx` — editorial marketing card used on the home page.
- `components/product-gallery.tsx` — accessible multi-image gallery with thumbnail buttons and `aria-current`.
- `components/seller-nav.tsx` — shared Seller Centre navigation with sign-out.
- `lib/format.ts` — `formatTaka`, `takaToPaisa`, `paisaToTakaInput`, `formatDate`, `formatDateTime`, `prettyStatus`, `discountPercent`.
- `globals.css` — focus-visible rings, skip link, `.field-label` / `.field-input` / `.badge` helpers and reduced-motion handling.

## Route map (storefront)

| Route | Purpose | Data source |
|---|---|---|
| `/` | Editorial home, category entry points, featured marketing cards | Static marketing content |
| `/products` | Catalogue with search, category, price range, stock, sale and sort filters plus pagination | `GET /catalog/products` |
| `/products/[slug]` | Product detail with gallery, seller card, add to cart / wishlist | `GET /catalog/products/:slug` |
| `/categories` | Category directory with live product counts | `GET /catalog/categories` |
| `/categories/[slug]` | Category landing with product grid | `GET /catalog/products?category=` |
| `/deals` | Products with a seller-set compare-at price | `GET /catalog/products?onSale=true` |
| `/stores` | Approved-seller directory | `GET /catalog/stores` |
| `/stores/[storeSlug]` | Storefront with approved products | `GET /catalog/stores/:storeSlug` |
| `/help` | Help centre: shopping, delivery, payment, returns, privacy, contact | Static, aligned with current capability |
| `/cart`, `/wishlist`, `/checkout`, `/orders`, `/orders/[id]`, `/account`, `/login` | Customer commerce (pre-existing) | Customer API proxies |
| `/sell` | Seller application landing (pre-existing) | `POST /seller-applications` |

Seller Centre: `/seller/dashboard`, `/seller/products`, `/seller/products/new`, `/seller/products/[productId]`, `/seller/products/[productId]/images`.
Admin console: `/admin/products`, `/admin/product-images`, `/admin/orders`, `/admin/returns`, `/admin/notifications`, `/admin/seller-applications`.

## Required states

Every data-backed surface must render four states:

1. **Loading** — a short, plain-language message; skeleton placeholders are acceptable but must not shift focus.
2. **Empty** — explains what is missing and offers the next useful action (for example "Clear filters" or "Add your first product").
3. **Error** — inline, actionable, and never a raw stack trace. API proxies return `503` with a safe message when the upstream is unavailable.
4. **Success** — only after the API confirms; optimistic success is not allowed for orders, reviews or money.

## Accessibility conventions

- A skip link targets `#content` around the app shell.
- Interactive elements use `aria-label`, `aria-expanded`, `aria-pressed` or `aria-current` where the visual state changes.
- Focus rings are always visible for keyboard users and suppressed only for pointer focus.
- Filters are real forms or links, so they work without JavaScript and can be bookmarked.
- Images carry seller-authored alt text; decorative glyphs are `aria-hidden`.
- Motion respects `prefers-reduced-motion`.

## Honest content rules

Copy must match implemented behaviour: cash on delivery only, no online payments, seller-entered courier tracking, manual refund records, product and image approval required. Do not describe planned features (2FA, coupons, payouts, live carrier feeds) as available.

## Verification status

- `pnpm --filter @anan/web typecheck` — passed.
- `pnpm --filter @anan/web build` — passed; all routes compiled.
- No browser click-through, screenshot review or assistive-technology pass was performed. Treat layout and interaction polish as **unverified visually** until reviewed on the preview environment.

## Premium storefront pass (this session)

- `components/hero-carousel.tsx` — three-slide data-driven hero: 6.5s autoplay, pause on hover/focus, play/pause, arrows, dots with counter, touch swipe, arrow keys, reduced-motion fallback, fixed slide heights and a mobile scrim.
- `components/catalog-product-card.tsx`, `product-rail.tsx`, `quick-view-dialog.tsx`, `lib/product-actions.ts` — one card system for grids and rails with wishlist, quick view, add-to-cart and a shared `anan:cart-updated` event.
- `components/product-gallery.tsx`, `product-purchase-actions.tsx`, `recently-viewed.tsx` — gallery with thumbnails/zoom/lightbox, quantity and buy-now actions, mobile sticky purchase bar.
- `components/auth-layout.tsx`, `customer-auth-form.tsx` — shared sign-in/sign-up/admin shell; `/signup`, `/admin/login` and `/admin` added.
- `site-header.tsx`, `customer-cart.tsx`, `customer-checkout.tsx`, `customer-account.tsx`, `customer-orders.tsx`, `customer-wishlist.tsx` — badge refresh, full mobile drawer, cart line controls, three-step checkout, account dashboard.
- Responsive result: 60 checks at 320/375/430/768/1024/1440/1920px across public and authenticated pages reported no horizontal overflow; the only flagged elements are intentionally clipped off-screen carousel slides.
- Copy policy: no invented ratings, reviews, brands, coupons or delivery fees; unsupported features show honest empty/disabled states.


## Brand and navigation refresh (November 2026)

- Canonical visual identity: `docs/brand/brand-guidelines.md`.
- Shared tokens now define the ANAN 950–50 purple scale, ink, muted text, line, canvas, card radius and elevation.
- Storefront shell has a tighter utility strip/header rhythm, a clearer rounded search field, a compact category navigation rail and a more deliberate mobile category/account drawer.
- Hero carousel height has been reduced to a compact editorial format: 340px mobile, 380px tablet, 420–450px desktop. Existing pause, swipe, keyboard and reduced-motion behaviour is retained.
- Seller Centre navigation receives a stronger active state, consistent mark, sticky translucent shell and larger touch targets.
- Shared CSS primitives are available for future Seller/Admin sidebars: `.anan-sidebar`, `.anan-nav-link`, `.anan-panel`, `.anan-button-primary`.
- This increment is a design-system and shell refresh, not a claim that every individual route has been visually audited. Browser screenshots, keyboard walkthrough and WCAG contrast checks remain required before production sign-off.

## Commerce flow UI refresh (December 2026)

Scope: `components/customer-cart.tsx`, `components/customer-checkout.tsx`,
`components/delivery-pincode-check.tsx`, `app/cart/page.tsx`,
`app/checkout/page.tsx` and the `.commerce-*` block in `app/globals.css`. No API,
money or schema logic changed.

- **Shared primitives:** `.commerce-page` (soft pink-to-white canvas),
  `.commerce-panel` (white 12px card, two-layer soft shadow), `.commerce-panel-soft`
  (tinted inner block), `.commerce-icon-tile`, `.commerce-chip`,
  `.commerce-btn-primary` (gradient brand CTA with hover lift),
  `.commerce-btn-quiet`, `.commerce-card-interactive`, `.commerce-card-selected`,
  `.commerce-live-dot`, `.commerce-skeleton`, `.commerce-rise` / `.commerce-fade`.
  All motion is disabled under `prefers-reduced-motion`.
- **Cart (`/cart`):** hero panel with eyebrow and item count; item cards with
  discount badge, `Save ৳…`, stock dot, pill quantity stepper; summary shows a
  live-estimate pill ("Live estimate" / "Updating estimate" / "Address needed"),
  styled address card and native select, grouped delivery breakdown, free-delivery
  savings note, delivery days and a tinted total block. Empty and loading states
  use the same panels and shimmer skeletons.
- **Checkout (`/checkout`):** hero header with back pill and secure badge;
  progress stepper with animated fill and labels on every size; selected option
  cards for addresses and payment methods; review step with soft item panel and
  edit links; sticky summary with item-count pill, guarded quote refresh
  ("Updating live total…"), tinted total block and trust rows. The collapsed
  mobile summary header shows the payable total. All existing button labels
  (`Continue to payment`, `Review order`, `Place COD order…`) are unchanged.
- **Product delivery check:** bordered card with a `Live rates` badge, pill
  postcode input, `Delivery charge` and `Delivery time` highlight cards,
  collapsible post office/area details, payment/courier/free-delivery notes and
  the one-item estimate note. Numeric input accepts digits only (max 4).
- **Responsive evidence (local dev, Playwright Chromium):** no horizontal overflow
  at desktop 1440x1000 (`/cart`, `/checkout` through review, product page with
  1207 result), tablet 820x1180 (`/cart`, `/checkout`) and mobile 390x844
  (`/cart`, `/checkout`, product delivery result + details toggle). Desktop
  interaction flow and mobile/tablet screenshots were reviewed. Mobile/tablet
  checkout steps 2–3 and the mobile summary expand click could not be completed
  because the headless browser crashed on missing-font fallback; register KI-085.
- **Figma:** the connected Figma account was checked, but no design file link was
  supplied in the session. This pass follows `docs/brand/brand-guidelines.md`;
  share a Figma file/team link to align to specific frames or tokens.

## Auth UI refresh (December 2026)

Scope: `components/auth-layout.tsx`, `components/customer-auth-form.tsx`,
`components/password-auth-form.tsx` and the `.auth-*` block in
`app/globals.css`. No auth, session, OTP or password logic changed.

- **Shared primitives:** `.auth-rise` / `.auth-fade` (entrance motion, reusing
  the commerce keyframes), `.auth-card` (hover lift), `.auth-kenburns` and
  `.auth-orb*` (subtle left-panel drift/floating accents), all disabled under
  `prefers-reduced-motion`.
- **Layout (`AuthLayout`):** split screen kept; left panel gains a slow
  ken-burns background, soft floating accent orbs and staggered entrance for
  the eyebrow, heading, body and benefit list; right panel form container fades
  in. Mobile/tablet show the compact header logo and full-width form (left panel
  hidden below `lg`).
- **Forms:** step indicator circles and connector now transition smoothly;
  cards keep the 4px brand radius with a gentle hover lift; loading spinners
  unchanged. All ids, labels, aria and submit flows are unchanged.
- **Responsive:** left panel hidden below `lg`; form container max width 440px;
  mobile single column with 16px side padding.
- **Figma:** no design file link supplied in the session; this pass follows
  `docs/brand/brand-guidelines.md`. Share a Figma file/team link to align to
  specific frames or tokens. Frame-level matching is **not verified**.
