# ANAN Social — UI/UX guideline

Owner: Web + Social Studio. Last reviewed 2026-12-08.
Applies to `/social/**` in `apps/web`. The machine-readable styling lives in
`apps/web/src/app/globals.css` (`.social-*` classes) and
`apps/web/src/components/social/*`.

The product rule behind every screen: **Social is shoppable.** A post or reel
must carry at least one ANAN catalogue product so a viewer can go from the look
to checkout in one tap. Stories may skip the tag.

---

## 1. Layout by device

Three breakpoints, one shell (`SocialShell`). No page renders its own header.

| | Phone `< 768px` | Tablet `768–1023px` | Laptop/desktop `≥ 1024px` |
|---|---|---|---|
| Navigation | Top bar (logo, create, theme, notifications, profile) + fixed bottom tab bar: **Home · Explore · Create · Reels · Profile** | Fixed **icon rail** on the left (44px hit area, 48px rows) | Fixed **labelled sidebar**: Home, Explore, Reels, Create, Search, Notifications, Saved, Profile, Shop, Appearance, Account |
| Feed | Single column, full width, story tray on top | Centred column, icon rail only | Centred feed (`max-width: 1100px` grid) + right rail: account, trending creators, "Shop the feed" |
| Create | Full-width page, one step per screen | Same, centred | Two columns: media stage left, details right (`lg:grid-cols-[minmax(0,1fr)_360px]`) |
| Reels | Full-screen vertical snap, action column on the right | Same, centred | Centred 9:16 player with actions beside it |
| Comments | Bottom sheet | Bottom sheet | Bottom sheet / inline on post detail |
| Input | Touch, 44px minimum targets | Touch + keyboard | Mouse + keyboard |

Measured rules:

- Every interactive target is at least `44 × 44px` on touch widths.
- The phone tab bar respects `env(safe-area-inset-bottom)`; content adds
  `padding-bottom` equal to the bar height so nothing hides behind it.
- The shell never scrolls horizontally at 360px, 390px, 834px or 1440px.
- The rail is the only sticky element on tablet/desktop; page headers scroll.

### Keyboard (desktop)

`Tab` moves through cards, `Enter` opens a post, `Escape` closes the comment
sheet and appearance menu. Reels: `↑`/`↓` move between reels, `Space` toggles
play, `M` mutes. (J/K/L/C shortcuts are listed in the roadmap, not implemented.)

---

## 2. Design system

- **Type:** Inter with a Bengali fallback (Hind Siliguri / Noto Sans Bengali).
  Scale in use: 22/18 (titles), 13 (body), 11.5 (meta), 10 (labels).
- **Colour tokens:** `--social-bg`, `--social-card`, `--social-ink`,
  `--social-muted`, `--social-border`, `--social-brand-tint`. Brand:
  `#FF3F6C → #FF905A` gradient. Success `#059669`, warning tokens
  `--social-warning-*`.
- **Spacing:** 4px grid; gaps 4 / 8 / 12 / 16 / 24.
- **Radius:** cards 6–8px, chips 4px, avatars 9999px.
- **Icons:** Lucide outline; active nav state swaps to a heavier stroke and the
  brand tint instead of a filled duplicate.
- **Motion:** 180–220ms ease for hover/active; heart pop on like. No parallax.
- **Dark mode:** three-way **Light / Dark / System** menu in the header (phone)
  and rail footer (tablet/desktop). Choice persists in `localStorage`, syncs
  across tabs, follows `prefers-color-scheme` in System, and removes the
  `social-dark-body`/`data-social-theme` hints when you leave Social.

### Dark-mode rule for contributors

Social uses hard-coded hex utilities (`text-[#282C3F]`, `bg-white`) for
storefront parity. `globals.css` maps each of them to a token under
`.social-scope.dark`. When you add a new hex class, add its escaped override
too — the selectors must be escaped (`.text-\[\#282C3F\]`); an unescaped
`#` in a selector silently disables the whole rule, which is exactly the bug
that left charcoal text on dark cards.

---

## 3. Components

| Component | File | Notes |
|---|---|---|
| Shell, rail, phone tabs, appearance menu | `social-shell.tsx` | One shell for every Social route |
| Theme provider | `social-theme.tsx` | SSR-safe, no hook inside handlers |
| Story tray + viewer | `stories-row.tsx` | Gradient ring = new, neutral ring = seen |
| Post card | `post-card.tsx` | Header, media/carousel, actions, caption, product chips, comments |
| Reels | `reels-view.tsx` | Snap scroll, autoplay+loop, mute, action column, product rail |
| Explore / Saved / Search | `explore-view.tsx`, `saved`, `search` | 2/3/4/5-column grid by breakpoint |
| Public profile | `app/social/creators/[handle]` | Header, tabs (Posts, Reels, Tagged), highlights |
| My profile | `app/social/me` | Cover, avatar, stats, inline profile editor, Posts/Drafts/Archive grid, analytics, story archive, shop clicks |
| Composer | `app/social/create` | Post, Reel, Story with required product tag |
| Product tagger | `product-tagger.tsx` | Live catalogue search, 5 max, thumbnails + price |
| Buy chips | `social-ui.tsx` → `ProductChips` | Tap opens `/products/<slug>` and records a product click |
| Identity | API `creator-profile.ts` | Every account gets a unique handle on sign-up or first social action; `/social/creator` redirects to `/social/me` |
| Skeleton/empty/error | inline per view | Shimmer rows, dashed empty card, retry action |

---

## 4. Create flow (shoppable post, reel, story)

Entry points: phone tab bar **Create**, rail **Create**, top bar `+`, Studio.

1. **Mode** — Post (up to 10 photos *or* one video), Reel (one vertical video),
   Story (one photo/video, 24h).
2. **Media** — choose from device or camera, drag & drop on desktop, preview,
   reorder by selecting a thumbnail, remove, alt text per photo. Images are
   resized to 1600px in the browser; local video limit is 11 MB.
3. **Details** — caption (3000), audience (Everyone / Followers / Unlisted /
   Only me), language (English / বাংলা), location, **product tag**.
4. **Product tag (required for posts and reels)** — search approved catalogue
   products, up to 5, see thumbnail, store and price, and a "Buy this look"
   preview. Publishing is blocked until at least one product is attached.
   Stories show the tagger as optional.
5. **Share** — post/reel is created as a draft and immediately submitted for
   ANAN moderation; the success screen links to your profile. Stories go live
   for 24 hours straight away.

Validation summary:

| Rule | Where enforced |
|---|---|
| Post needs media | Composer + `composePost` |
| Reel needs one video | Composer |
| ≤ 10 images, one video per post | Composer + `composePost` |
| **≥ 1 tagged product for a post/reel** | Composer (disabled button) + `composePost` + `submitPost` |
| Only APPROVED products from APPROVED sellers in active categories | `approvedProductIds` + story `productId` check |
| Public visibility after moderation | `submitPost` → Admin review |

---

## 5. Reels

- **Watch:** full-height 9:16 video, autoplay loop, tap = pause/play, mute
  toggle, right-side actions (like, comment, share, save, more), left-bottom
  creator + follow + caption + audio, product chip and "Shop" pill.
- **Navigate:** phone/tablet swipe with CSS scroll-snap; desktop wheel/arrow
  buttons and `↑`/`↓`.
- **Comment:** bottom sheet with focus trap-ish scroll lock and Escape to close.
- **Create:** Reel mode in the composer (upload path); in-browser camera
  recording, filters, trimming and timelines remain roadmap.

---

## 6. Stories

- Segmented progress bar, tap right/left for next/previous, hold to pause,
  swipe down (or ✕) to close, reply input with reactions.
- Create: photo/video story now; text stories exist in the API
  (`storyType: TEXT`) and Studio. Polls, quizzes, countdowns, boomerang and
  stickers are roadmap.
- Audience: public today; Close Friends is roadmap.
- 24-hour expiry is enforced server-side; archive and highlights are available
  from the profile/Studio.

---

## 7. Profile

`/social/creators/[handle]` — avatar, name, verified badge, bio, location,
posts/followers/following, Follow/Message/Block, highlights row, tabs for
Posts / Reels / Tagged, 3-column grid (square thumbs, carousel and play
badges). `/social/me` is the signed-in creator's own profile: cover, avatar, stats,
inline profile editor, Posts/Drafts/Archive, analytics, shop clicks and the
story archive. There is no separate Creator Studio — every account already is
a creator, and the legacy `/social/creator` URL redirects here.

---

## 8. Content and commerce rules

- Posts, reels and stories are moderated before public visibility.
- Product chips always show live catalogue price; out-of-stock products are
  marked and the storefront shows availability.
- Product clicks are recorded (`POST /social/posts/:id/products/:productId/click`);
  order-level attribution and creator earnings are not implemented.
- No 18+ content until genuine age assurance exists.
- Report, block and appeal flows exist; staffing, SLAs and AI comment filtering
  remain operational work.

---

## 9. Implementation map

| Need | Where |
|---|---|
| Shell + breakpoints | `components/social/social-shell.tsx`, `globals.css` `.social-rail`, `.social-main`, `.social-bottom-*` |
| Theme | `components/social/social-theme.tsx`, `.social-scope.dark` |
| Composer | `app/social/create/page.tsx` |
| Product tagger | `components/social/product-tagger.tsx` |
| Media helpers | `components/social/media-utils.ts` |
| Feed API | `GET /api/v1/social/posts`, `/social/feed/following` |
| Compose API | `POST /api/v1/creators/me/posts/compose`, `POST /creators/me/posts/:id/submit` |
| Story API | `POST /api/v1/creators/me/stories` |
| Catalogue for tagging | `GET /api/v1/catalog/products` through `/api/social/products` |
| Tests | `apps/web/e2e/smoke.spec.ts` (`/social` render + no hydration error only; the old `social.spec.ts` was removed with the demo data) |

---

## 10. Known gaps (honest status)

- In-browser camera recording, filters/adjust sliders, timelines and scheduled
  posting are not built; media is uploaded, resized and moderated.
- No DMs, live video, audio library, voice notes, QR share sheet or embed.
- Close Friends, folders in Saved, screen-time limits and AI captions are
  roadmap items.
- Accessibility: labels, focus states and 44px targets are in place; a formal
  screen-reader and contrast audit has not been run.
- Social remains a local, production-build-verified frontend; it is not
  deployed.
