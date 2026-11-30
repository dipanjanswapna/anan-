# Admin console and Seller Centre shells

The Admin console (`/admin`) and Seller Centre (`/seller`) are two separate
product surfaces inside the web app. Both use the storefront brand system
(v2 pink on white) but carry their own navigation, identity and chrome, so each
reads as its own application rather than another storefront page.

## Identity

| | Admin console | Seller Centre |
|---|---|---|
| Audience | ANAN staff | Approved sellers |
| Accent use | Charcoal sidebar, pink active bar and CTA | White sidebar, pink tint active state |
| Canvas | `#F5F5F6` | `#FFFFFF` |
| Sign-in | `/admin/login` (`StaffAuthLayout`, app `admin`) | `/seller/login` (`StaffAuthLayout`, app `seller`) |
| Home | `/admin` | `/seller/dashboard` |

Both console shells share one component,
`apps/web/src/components/workspace/workspace-shell.tsx`, with two nav groups in
`navigation[app]`. A console page is never a standalone `<main>` with its own
top navigation; the layout owns the sidebar, topbar, mobile drawer and footer.

## Structure

```
apps/web/src/app/admin/(console)/layout.tsx   -> <WorkspaceShell app="admin">
apps/web/src/app/admin/(console)/page.tsx     -> operations overview
apps/web/src/app/admin/(console)/{products,product-images,orders,returns,
  seller-applications,membership,notifications,social}/page.tsx
apps/web/src/app/admin/login/page.tsx         -> outside the shell

apps/web/src/app/seller/(console)/layout.tsx  -> <WorkspaceShell app="seller">
apps/web/src/app/seller/(console)/dashboard/page.tsx
apps/web/src/app/seller/(console)/products/page.tsx
apps/web/src/app/seller/(console)/products/new/page.tsx
apps/web/src/app/seller/(console)/products/[productId]/page.tsx
apps/web/src/app/seller/(console)/products/[productId]/images/page.tsx
apps/web/src/app/seller/(console)/returns/page.tsx
apps/web/src/app/seller/login/page.tsx        -> outside the shell
```

The `(console)` route groups keep sign-in pages free of sidebar navigation while
leaving every public URL unchanged (`/admin/orders`, `/seller/products`, …).

## Navigation

Admin groups: Overview; Marketplace (product review, image moderation, orders,
returns & disputes); People & partners (seller applications, membership,
notifications); Community (social moderation).

Seller groups: Workspace (overview); Catalogue (products, add a product);
After-sales (return requests).

Items are matched with `usePathname`; entries marked `exact` (for example
`/seller/products`) do not stay active on their child routes. A new screen must
be added to `navigation` in the shell, not to a page-level link row.

## Layout rules

- ≥1024px: 252px fixed sidebar, sticky topbar, content column capped at 1240px
  with 24–32px padding.
- <1024px: sidebar is replaced by a header menu button and a full-height drawer
  with the same groups, storefront link and sign-out. Escape closes it; the
  drawer closes on navigation.
- Page components render content only: no `min-h-screen` wrappers, no
  `container-shell` and no duplicated section links. Their own page heading
  (eyebrow 9px pink uppercase, title 26/30px extrabold `#282C3F`, description
  12.5px `#535766`) follows the brand type scale.
- Cards use `1px #EAEAEC`, 4px radius, white surface, hover
  `0 2px 16px 4px rgba(40,44,63,.07)`. Pink is reserved for actions, active nav
  and eyebrow labels.

## Auth and data

The shell is presentational; it does not gate routes. Each screen still calls
its API through the existing web proxies (`/api/admin/*`, `/api/seller/*`), and
the API enforces role, ownership and state transitions. Sign-out calls
`POST /api/auth/otp/logout` and redirects to the matching login page. Never rely
on the shell for authorization.

## Remaining work

- The console has not been click-through tested in a browser in this change;
  the build and typecheck pass, and the screens keep their existing API calls.
- There is still no Admin category CRUD or seller variant editor.
- The sidebar does not show live queue counts because no aggregate endpoint is
  exposed for that purpose yet; adding one should not use invented numbers.
