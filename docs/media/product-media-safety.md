# Product media safety

Product uploads are checked in three places:

1. Body size and concurrency: `apps/api/src/modules/media/upload-limits.ts`
   limits ordinary requests to 1 MB and upload routes to their own larger limit.
2. Decoded content: `apps/api/src/modules/media/media-safety.ts` checks the
   bytes of a decoded upload against the declared content type before storage.
   A renamed non-image cannot pass as a product photo.
3. Storage access: `apps/api/src/modules/media/media-access.ts` serves public
   keys only from `/media/*`; private keys return 404.

## Storage

- S3 mode: set `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` and
  `AWS_SECRET_ACCESS_KEY`. The IAM principal needs `s3:PutObject`,
  `s3:GetObject`, `s3:DeleteObject` and `s3:ListBucket` on the media prefix.
- Local mode: set `MEDIA_LOCAL_DIR`; bytes stay on the API host.
- Run `node scripts/media-safety-check.mjs` before a launch.

## Scanner

- Set `MEDIA_SCAN_ENABLED=true` and `MEDIA_SCANNER_URL` to an HTTPS scanner
  endpoint. The endpoint must return a clean/infected verdict.
- Without a scanner, only decoded-content verification is available.

## CDN

- Set `MEDIA_PUBLIC_BASE_URL` to the CDN origin.
- Public keys are immutable and can be cached for one year.
- Private keys use `private, no-store`.
