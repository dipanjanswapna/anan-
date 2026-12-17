# ANAN Brand Guidelines

Version 2.0 · November 2026  
Applies to: public storefront, Social Studio, customer account, Seller Centre, Admin console and future mobile apps.

> Version 1.0 used a purple `#7434DF` palette. That palette is retired. The single
> source of truth is now the pink/magenta system below, implemented as the
> Tailwind `brand` scale (`apps/web/tailwind.config.ts`), the `--color-*` tokens
> and `.cta-*` utilities (`apps/web/src/app/globals.css`), and the workspace
> `--anan-*` variables. Do not reintroduce purple hexes in new code.

## Brand idea

**Modern, youthful, clean — minimalist luxury with high-energy retail.** White
space carries the product, one vibrant accent drives the action.

Brand principles:
1. Trust before hype — explain what is verified and what is not.
2. Product first — 90% of the canvas is white/light grey so photography stays true.
3. One accent — pink/magenta is for actions, prices and active states only.
4. Bangladesh-first — BDT formatting, local delivery context, Bangla-ready type.
5. Consistency everywhere — storefront, Social Studio, Seller Centre and Admin
   share one token set; change tokens, not page-level hexes.

## Logo and lockup

- Lockup: icon mark (gradient rounded square) + uppercase **ANAN** wordmark.
- Light backgrounds: gradient mark `linear-gradient(135deg,#FF3F6C 0%,#FF905A 100%)`
  with charcoal wordmark; dark backgrounds: pure white monochrome lockup.
- Placement: desktop navbar far left; mobile immediately right of the hamburger.
- Size: desktop height 36–40px, mobile 28–32px. Clear space ≥ 12–16px.
- Never stretch, rotate, outline, glow or recolour the lockup arbitrarily.

## Colour system ("high-contrast clean canvas")

| Role | Token | Hex | Usage |
|---|---|---|---|
| Primary brand | `brand-600` / `--color-brand-primary` | `#FF3F6C` | Primary CTA, active tab, badge |
| Primary hover | `brand-700` / `--color-brand-hover` | `#E6325C` | Button hover |
| Brand tint | `brand-50` / `--color-brand-tint` | `#FFF0F4` | Selected/quiet emphasis |
| Secondary accent | `brand-500` | `#FF527B` | Gradients, highlights |
| Primary text | `--color-text-main` / `ink` | `#282C3F` | Headings, brand name, price |
| Secondary text | `--color-text-sub` | `#535766` | Titles, body copy |
| Muted text | `--color-text-muted` | `#94969F` | Placeholders, MRP strikethrough |
| Offer / discount | `--color-offer` | `#FF905A` | `(40% OFF)` |
| Success / in stock | `--color-success` | `#03A685` | Coupon applied, delivery, stock |
| Error / alert | `--color-error` | `#FF5722` | Out of stock, validation |
| Canvas | `--color-bg-page` | `#FFFFFF` | Pages, cards, modals |
| Subtle surface | `--color-bg-subtle` | `#F5F5F6` | Search bar, footer, filter shade |
| Border | `--color-border` | `#EAEAEC` | Card borders, dividers |
| Border dark | `--color-border-dark` | `#D4D5D9` | Secondary button outline |
| Promo gradient | — | `90deg, #FF3F6C → #FF905A` | Announcement strip, promo badges, NEW tag |

Radii: `4px` for buttons/cards/inputs (`--radius-sm`), `9999px` only for pills
and dot indicators. Shadows: nav `0 4px 12px rgba(0,0,0,.05)`, card hover
`0 2px 16px 4px rgba(40,44,63,.07)`.

**Commerce flow extension (December 2026).** Cart, checkout and the product
delivery check use the `.commerce-*` classes in `globals.css`: outer panels may
use `12px`, controls and high-emphasis buttons `8px`, and icon tiles `10px`.
These radii stay limited to the buying flow; the rest of the product keeps the
`4px` default. Totals use a soft `#FFF0F4 → #FFFFFF` wash with a `#FFE1E9`
border; no glassmorphism and no new brand hues.

## Typography

- Latin: Inter (Assistant-compatible vertical metrics). Bangla: Noto Sans Bengali.
- H1 32/24px bold, H2 24/18px bold with 0.5px tracking uppercase for section
  eyebrows, card brand 16/14px bold, product title 14/13px regular, price
  14px bold, nav items 14/12px bold uppercase, badge 10px bold uppercase.
- Sentence case for prose; uppercase is reserved for buttons, nav and micro-badges.

## Layout and grid

- Container max width 1366px, desktop gutters 40px, tablet 24px, mobile 12px.
- Desktop: 250px fixed filter sidebar + product area, 4–5 columns, 24–32px gaps.
- Tablet: 3 columns, 16px gaps, filters in a slide-over drawer.
- Mobile: 2 columns, 8–12px gaps, edge-to-edge product grids.
- 4px spacing rhythm; generous whitespace between sections; consistent card heights.

## Navigation

- Desktop navbar: 80px tall, white, `--shadow-nav`; logo left, mother categories
  next, search input (`#F5F5F6`, 4px radius, focus → white + `#EAEAEC` ring),
  then Sell / Wishlist / Profile / Bag with icon + label.
- Desktop mega menu: 1100px white card under the navbar, up to 5 columns with
  alternating `#FFFFFF` / `#FBFBFB`, column headers in `#FF3F6C` bold, links
  13px `#282C3F` that bold on hover.
- Mobile top bar: 56px — hamburger, logo, search, wishlist, bag. Hamburger opens
  an 80%-wide left drawer over `rgba(0,0,0,.5)` with a gradient profile banner,
  accordion mother → category → subcategory list and utility links.
- Category model: mother category → category → subcategory (Fashion → Men →
  Punjabi). See [category hierarchy](../catalog/category-hierarchy.md).

## Hero and campaign imagery

- Image-only 16:5 banner on every device; no text or CTA overlay baked into the
  slide unless the art itself carries the copy.
- Dots sit below the banner: 6px `#D4D5D9` inactive, 16×6 `#FF3F6C` active.
- Arrows appear on desktop hover only; autoplay 4.5s, pause on hover/focus,
  swipe on mobile, respect `prefers-reduced-motion`.

## Components

### Buttons (UPPERCASE, 700, 4px radius)

| Type | Background | Text | Border | Usage |
|---|---|---|---|---|
| Primary CTA | `#FF3F6C` | `#FFFFFF` | none | Add to Bag, Place Order, Apply |
| Secondary CTA | `#FFFFFF` | `#282C3F` | `1px #D4D5D9` (hover `#282C3F`) | Wishlist, View details, Cancel |
| Ghost | transparent | `#FF3F6C` | none | Remove, Clear all, Change (hover `#FFF0F4`) |
| Disabled | `#EAEAEC` | `#94969F` | none | Out of stock, invalid form |
| Size pill | `#FFFFFF` | `#282C3F` | `1px #BFC0C6` | Selected: border+text `#FF3F6C` |

Utilities: `.cta-primary`, `.cta-outline`, `.shake` (`globals.css`). Minimum
44px touch target on mobile.

### Product card

- Square (1:1) media so cards stay chunky and short in a 2-up mobile grid.
- Desktop hover panel slides up from the image with WISHLIST + QUICK VIEW;
  mobile keeps a heart button always visible.
- Three meta lines: seller/brand (`#282C3F` bold uppercase), truncated title
  (`#535766`), price + MRP strikethrough + `(n% OFF)` in `#FF905A`.
- Never invent ratings or review counts; a catalogue without ratings shows none.

### Product details page

- Desktop: left 2-column 3:4 image grid with hover zoom; mobile: swipe carousel
  with dot indicators and a full-screen lightbox.
- Right column: brand line, title, price + MRP + `(n% OFF)`, stock state,
  Add to Bag / Wishlist, delivery postcode checker, delivery/returns cards.
- Specs render as a 2-column key/value grid with light dividers.
- Ratings & reviews show an honest "not yet available" state until verified
  purchase reviews exist.

### Listing page

- Desktop sidebar: 250px, sticky, FILTERS + CLEAR ALL header, sections separated
  by `1px #EAEAEC` (categories with counts, price, availability, sort), custom
  checkboxes with `accent-color:#FF3F6C`.
- Mobile: 48px sticky SORT | FILTER bar opening bottom sheets.
- Category filters include descendants, so selecting a mother category matches
  products in its categories and subcategories.

### Footer

- Background `#FAFBFC`; desktop 4–5 columns: Online shopping, Customer policies,
  Keep in touch / app, and trust guarantees (100% original, easy returns, COD).
- Mobile: stacked accordions; white/pink logo lockup; BDT and bilingual note.

## Motion and micro-interactions

- Hover lift ≤ 3px, 150–300ms, `prefers-reduced-motion` honoured.
- Missing-required-selection nudge: shake the size selector and show a small
  red message. Never fake urgency, timers or scarcity.

## Responsive breakpoints

| Range | Guidance |
|---|---|
| 320–375 | Single-column forms, compact controls, no horizontal overflow |
| 376–767 | Two-column product grid, drawer navigation, sticky action bars |
| 768–1023 | Three-column grids, filter drawer, compact density |
| 1024–1439 | Full navigation, 250px filter sidebar |
| 1440+ | 1366px content max; keep readable widths |

## Accessibility and content

- WCAG 2.2 AA contrast, visible focus, skip link, semantic landmarks.
- Icon buttons always carry an accessible label; active states are not colour-only.
- Keep copy plain and honest: COD-only checkout, no invented delivery dates,
  ratings, stock or seller verification.

## Do / Don't

**Do:** white canvas, one pink accent, 4px radii, uppercase bold buttons,
product-first cards, honest states, strong mobile layouts.

**Don't:** reintroduce the purple v1 palette, rainbow gradients, glassmorphism,
fake rating pills, invented delivery dates, oversized rounded cards, or tiny
grey text for essential information.

## Governance

New colours, radii or shadows go into `globals.css`/`tailwind.config.ts` and are
documented here first. The Tailwind `brand` scale drives Seller Centre and Admin
too — a future palette change must be made there, never in individual pages.
