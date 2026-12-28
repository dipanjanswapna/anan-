# ANAN Social Media Safety Worker

This isolated service processes creator uploads before moderation/public delivery. It downloads only creator quarantine keys, runs ClamAV, fully decodes and re-encodes images (orientation normalized and EXIF discarded), validates video stream/duration/dimensions with ffprobe, transcodes video to H.264/AAC MP4 with FFmpeg, then writes a new object under `social/approved/` and verifies its metadata.

## Required configuration
- `SOCIAL_MEDIA_WORKER_TOKEN`: high-entropy shared secret; never commit it.
- `AWS_REGION`, `AWS_S3_BUCKET`: public bucket; approved media is promoted here. Use the AWS SDK default credential chain (ECS task role/IRSA in production; local profile/credentials only for development).
- `PRIVATE_S3_BUCKET`: private quarantine bucket (KI-091 split). Unset falls back to `AWS_S3_BUCKET` (pre-split behaviour). Never attach a public domain to it.
- `S3_ENDPOINT_URL` (Cloudflare R2: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` with `AWS_REGION=auto`) enables endpoint + path-style addressing; optional `PRIVATE_S3_ENDPOINT_URL` overrides it for the private bucket. Unset keeps AWS S3 virtual-hosted addressing.
- Worker has no public bucket URL and no public object ACL. Keep S3 Block Public Access enabled.

## Fail-closed behavior
The worker rejects missing configuration, scanner/tool failures, invalid signatures/codecs, unsupported durations/dimensions, mismatched byte counts, and failed output verification. A successful response is not itself publication approval: the API must persist the approved key and an admin must still approve the post. Configure a current ClamAV signature database in the deployment image/build pipeline before enabling the worker; if the scanner has no usable database it must fail closed.

## Limits
Images: 10 MiB, 40 MP, max 4096px edge, JPEG output. Videos: 100 MiB input, max 120 seconds, max 40 MP, H.264/AAC MP4 output. This worker does not implement human moderation, age assurance, rights review, or abuse appeals.
