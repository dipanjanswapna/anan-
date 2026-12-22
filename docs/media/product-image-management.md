# Product image management

## Local media driver (no S3 configured)

When `AWS_S3_BUCKET` is missing, the API switches to a local driver instead of failing uploads:

- `POST /sellers/me/products/:productId/images/direct/stream` and `POST /admin/products/:productId/images/direct/stream` (KI-076) take the raw image bytes as the request body; the image content type comes from the `Content-Type` header, and `altText` / `colorName` are query parameters. The API streams the body to the storage key with a 10 MiB cap and a magic-byte check; a destroyed stream (client disconnect) is rejected. The web client reaches these routes through Next proxy routes at `/api/seller/products/:productId/images/direct/stream` and `/api/admin/products/:id/images/direct/stream`; the proxies forward the request body as a stream and never buffer the full image. The uploader sends raw bytes from a Blob (`prepareImageBlob`: JPEG up to 4 MB as-is, other images downscaled to a JPEG in the browser); no base64 is used. The older base64 direct routes (`.../images/direct`) were removed; the stream route replaces them.
- `GET /media/*` serves stored bytes with a path-traversal guard; the storefront proxies this at `/api/media/*` so preview hostnames do not need to expose the API port.
- `GET /media/*` serves **public keys only**: `products/`, `cms/`, `social/approved/`. A private key (`chat/`, `social/quarantine/`, `social/local/`, `attachments/`) gets 404 with `private, no-store`, so an old URL stops working. Private media is readable only through its authenticated route (for example `GET /api/chat/attachments/:id`), which checks the reader on every request and sends `private, no-store`. Rules live in `apps/api/src/modules/media/media-access.ts`.
- `POST .../images/upload` returns `{ mode: "direct" }` in this mode; `complete` is only used for the S3 flow. Uploads are `APPROVED` at once — Admin does not review product media. When the product has colours, `colorName` is required and must match a variant; the first picture on the product becomes the default picture everywhere.
- `apps/api/.media/` is git-ignored. Local files are not CDN-backed, not scanned for malware and do not survive a host rebuild.

## Workflow (S3 mode)

1. An authenticated, approved seller requests a short-lived (5-minute) S3 PUT URL for a product they own.
2. The API creates an unpredictable object key under `products/{sellerId}/{productId}/` and signs the URL with AWS Signature Version 4.
3. The browser uploads directly to S3; image bytes do not pass through the NestJS API.
4. The seller calls the completion endpoint. The API performs a signed S3 HEAD request and checks the stored content type and exact byte count against the upload request.
5. The image is stored as `APPROVED` and is visible in the catalogue, gallery and product JSON-LD at once.
6. The image marked `isPrimary` is the default picture used on listing cards, galleries and share previews. The first uploaded image becomes primary; a seller or Admin can make another picture the default. Catalogue queries sort by `isPrimary` first, then `sortOrder`.
7. Up to 8 image records per product; JPEG, PNG, WebP and AVIF; maximum 10 MiB per image; alt text required.

## API

- `POST /api/v1/sellers/me/products/:productId/images/upload` — body: `{ "contentType": "image/webp", "sizeBytes": 12345, "altText": "..." }`; returns a signed PUT URL, storage key and expiry.
- Browser sends `PUT` to the returned URL with the matching `Content-Type` header and file bytes.
- `POST /api/v1/sellers/me/products/:productId/images/complete` — body: `{ "storageKey": "...", "contentType": "...", "sizeBytes": 12345, "altText": "..." }`.
- `GET /api/v1/sellers/me/products/:productId/images` — seller's own image library.
- `PATCH /api/v1/sellers/me/products/:productId/images/:imageId` and `PATCH /api/v1/admin/products/:productId/images/:imageId` — body: `{ "action": "primary" }`; makes that picture the default picture (all other pictures become non-primary).
- `DELETE /api/v1/sellers/me/products/:productId/images/:imageId` and `DELETE /api/v1/admin/products/:productId/images/:imageId` — removes the picture from the product. A live (`APPROVED`) or submitted (`PENDING_APPROVAL`) listing keeps at least one picture. If the default picture is removed, the next picture becomes default. The stored file is removed later by the orphan media sweep once no database row points at it.
- The web proxy routes are `/api/seller/products/:productId/images/:imageId` and `/api/admin/products/:id/images/:imageId` (`PATCH` and `DELETE`).

The uploader and picture controls are inside the Add-a-product form, the seller product editor (`MediaStudio` inside `seller-product-form.tsx`) and the Admin product editor (`AdminProductEditor`). There is no separate images page and no Admin image queue.

## Required configuration

Set the following in the API runtime (never commit credentials):

- `AWS_REGION`
- `AWS_S3_BUCKET`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_SESSION_TOKEN` when using temporary credentials
- `MEDIA_PUBLIC_BASE_URL` — preferably the HTTPS CloudFront distribution URL. Leave empty only when the S3 object URL is intentionally public.

Use a dedicated least-privilege IAM role/principal restricted to `s3:PutObject` and `s3:GetObject` on the bucket prefix `products/*`. If temporary credentials are supplied, also set `AWS_SESSION_TOKEN`. Do not grant bucket-wide administration, delete, ACL, or public-policy permissions to the application role.

Configure S3 CORS to allow the exact storefront origin, method `PUT`, and header `Content-Type`. Do not use wildcard origins in production. Configure CloudFront OAC and a private bucket for public delivery; set `MEDIA_PUBLIC_BASE_URL` to the distribution origin.

## Production hardening still required

- The API verifies S3 object existence, MIME metadata and size, but does not decode pixels, enforce image dimensions, strip EXIF, scan malware, or re-encode images. Add an isolated image-processing pipeline (e.g. SQS + Lambda/container) before production launch.
- The orphan sweep in `apps/api/src/modules/media/` covers incomplete and unclaimed objects: it lists the bucket, compares every key with `ProductImage`, `SocialMedia`, `ChatAttachment` and `CmsMediaAsset`, and deletes only unreferenced objects older than `MEDIA_SWEEP_GRACE_HOURS` (default 24). `MediaSweepWorker` runs it on `MEDIA_SWEEP_INTERVAL_HOURS` (default 24) when `MEDIA_SWEEP_ENABLED=true`, and only deletes when `MEDIA_SWEEP_APPLY=true`; otherwise it logs a dry-run report. Turn it on only after one dry-run pass looks right.
- The sweep needs bucket-level `s3:ListBucket` and `s3:DeleteObject` on the media prefix. The upload-only role above does not have them; add them for the API principal, or run the sweep under its own least-privilege principal.
- Add rate limits and per-seller storage quotas.
- Grant STAFF the `PRODUCT_MEDIA_REVIEW` permission explicitly through the future RBAC administration UI.
- Drag-to-reorder pictures is not built: `sortOrder` is upload order. The default picture can be changed and pictures can be removed in the seller and Admin editors.
- Run the migration in a reviewed deployment before enabling uploads.
