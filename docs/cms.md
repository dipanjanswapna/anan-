# CMS — what is in it and how it works

Decided content set (2026-12-12). The API (`apps/api/src/modules/cms`) was
already complete; this pass connected the storefront and finished the admin
screen. Verified live against a disposable PostgreSQL 16 + built API + built
web app.

## Content types

| Type | What it is | Where it shows |
| --- | --- | --- |
| Hero slides | Homepage top banner images | Homepage hero carousel (falls back to built-in slides when none published) |
| Banners | Promo images by placement (`HOMEPAGE_PROMO`, `FESTIVAL`, …) | Homepage promo slots, `BANNER` sections |
| Announcements | Top bar (`BAR`), popup, maintenance, cookie, shipping | Site-wide announcement bar (client, dismiss per frequency; space is reserved with a fixed minimum height so the page below does not shift when the bar arrives) |
| Sections | Homepage/page blocks: `TOP_CATEGORIES`, `PRODUCT_GRID`, `PRODUCT_RAIL`, `FLASH_SALE`, `FEATURED_STORES`, `SOCIAL_HIGHLIGHTS`, `BLOG_HIGHLIGHTS`, `BANNER`, `CAMPAIGN`, `RICH_TEXT`, `NEWSLETTER`, `CUSTOM` | Homepage and CMS pages; empty sections render nothing |
| Pages | About, terms, help, landing pages by slug | `/p/[slug]` (SEO title/description, canonical, robots, OG image) |
| Blog | Posts with category, tags, excerpt, author | `/blog`, `/blog/[slug]`, `BLOG_HIGHLIGHTS` sections |
| Navigation | Header, footer, footer-legal, mobile links | Site header (extra links after the fixed set) and site footer groups |
| Campaigns | Named campaigns with landing link and featured items | `CAMPAIGN` sections on homepage/pages |

## Editor operations

- Media library: upload (image/video/PDF with signature check), folders,
  alt text, archive when unused. Public URL: `/api/cms/public/media/:id`.
- Media approval: uploads and replacements start `PENDING` and are served
  publicly only after an Admin approves (`POST /cms/admin/media/:id/approve`,
  `.../reject`); `REJECTED` stays hidden, replacing the file resubmits it as
  PENDING. Decisions write `CMS_MEDIA_APPROVE`/`CMS_MEDIA_REJECT` audit rows
  and the library shows the pending count. Media uploaded before this
  workflow is PENDING (the migration default) and needs a one-time approval
  pass to become public again.
- Content analytics: every public delivery records impressions — hero,
  banner, section and announcement on the homepage, page + its sections on
  page reads, blog post on article reads — plus CLICK via
  `POST /cms/public/events`. Writes are no longer swallowed: the public
  endpoint surfaces failures and fire-and-forget delivery logs them
  (`recordEventSafe`). Section view/click counters are maintained, and the
  analytics snapshot returns top lists for every entity type.
- Categories content: image, banner, SEO fields edited from the CMS API
  (`/cms/admin/categories`).
- Site settings: `site.header`, `site.footer`, `site.seo` JSON.
- Workflow per item: draft → submit (REVIEW) → approve → publish, or
  schedule (start date), unpublish/archive, delete drafts. Every create
  (revision 1), edit, transition, archive and restore writes a revision in
  the same SERIALIZABLE transaction as the change, so two concurrent editors
  cannot lose a snapshot; restore returns the item to draft. Audit log
  records every action.
- Permissions: ADMIN full; STAFF needs `CMS_MANAGE`, `CMS_REVIEW` or
  `CMS_PUBLISH` (`AdminPermission`). Publishing needs `CMS_PUBLISH`.

## Admin screen

`/admin/cms` (`admin-cms-workspace.tsx`): per-type counters from
`GET /cms/admin/overview` (`counts[].statuses`), searchable/filterable list,
create/edit form per type, submit/approve/publish/schedule/unpublish/delete
buttons, media library preview, recent audit activity. All calls go through
the web proxy `/api/cms/admin/*` with the HttpOnly admin session cookie.

## Known limits

- Scheduling is operational, not lazy-only: the 60 s `CmsScheduleWorker`
  (`CMS_SCHEDULE_WORKER=false` disables, `CMS_SCHEDULE_INTERVAL_MS` clamps
  10 s–15 min) sweeps `flushSchedules()` and logs failed entities for retry,
  and every public read still flushes first, so a scheduled item goes live
  at its start time even between sweeps. The Admin UI schedules with a real
  `<input type="datetime-local">` (no browser prompt) and shows a
  "goes live automatically" note on SCHEDULED rows.
- Section `TOP_CATEGORIES` is resolved by the API but the homepage already
  renders its own category showcase, so CMS top-category sections are
  skipped on the homepage to avoid duplicates. They still render on CMS
  pages if used there — actually skipped there too by the shared block;
  use the built-in showcase for categories.
- CMS tables have no index on the renamed `approvedById` columns (noted in
  `known_issues.md`); fine at current content volume.
- Media upload from the admin screen is API-based (data URL JSON); the
  workspace previews the library but upload starts from the API or an
  external image URL field.
