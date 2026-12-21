# ANAN Internal Admin Tools

A Python/FastAPI helper service for the ANAN Admin Console. It supports the NestJS
backend with analysis and inspection helpers. It never touches the database
directly: NestJS sends product data via authenticated internal requests and stores
the returned analysis results.

## Endpoints
- `GET /health/ready`
- `POST /analyze/quality` — completeness score + risk flags
- `POST /analyze/duplicate` — name/description/SKU/barcode similarity
- `POST /analyze/price` — price and discount anomaly checks
- `POST /analyze/seo` — SEO title/meta/slug/alt checks
- `POST /validate/bulk-import` — CSV/row validation + duplicate detection
- `POST /inspect/image` — dimensions, blur, aspect ratio, dominant colors, phash
- `POST /analyze/inventory` — inventory anomaly detection
- `POST /analyze/seller-listing` — seller listing quality analysis
- `POST /analyze/recommendations` — similar product matching + tag suggestions
- `POST /analyze/review-intelligence` — review queue analytics + rejection reasons
- `POST /moderate/image` — advisory AI image moderation (needs a vision API key)
- `POST /inspect/image/upload` — multipart image inspection
- `POST /jobs/image` — queue an image inspect or moderate job on the background worker (returns 202 + `jobId`)
- `GET /jobs/{jobId}` — job status, timestamps, result or error
- `GET /jobs/stats` — queue depth, counts, worker state and recent failures

## Background worker
Image download, OpenCV/ImageHash inspection and vision-model calls run on a
worker thread, so the Admin UI never waits for image work.

- **Redis queue (production):** set `REDIS_URL` (or `ANAN_REDIS_URL`). Jobs go
to a Redis list and every service instance or uvicorn worker claims them with
`BRPOP`. Job state is kept per job id for 24 hours; the last 200 jobs and last
20 failures are tracked for `/jobs/stats`.
- **Memory queue (fallback):** when `REDIS_URL` is not set or Redis is
unreachable, the service uses an in-process thread queue (last 500 jobs in
memory). Queued jobs are lost on restart and the queue serves one process.

`GET /health/live` is a public liveness probe with no product data and reports
`queueBackend` (`redis` or `memory`).

## Security
- Shared secret via `ANAN_ADMIN_TOOLS_TOKEN` (header `X-Admin-Tools-Token`).
- No database access; NestJS is the only caller.
- AI output is advisory only and never auto-approves or rejects a product.

## Configuration
- `ANAN_ADMIN_TOOLS_TOKEN`: high-entropy shared secret.
- `REDIS_URL` or `ANAN_REDIS_URL`: optional Redis URL for the shared job queue.
- `ANAN_VISION_PROVIDER`: `cloudflare` or `openai`. Default is `cloudflare` when
  the Cloudflare values below are set, else `openai`.
- Cloudflare Workers AI: `ANAN_CLOUDFLARE_ACCOUNT_ID`, `ANAN_CLOUDFLARE_API_TOKEN`
  (Workers AI Read) and optional `ANAN_VISION_MODEL`
  (default `@cf/qwen/qwen3.8-27b`; Meta Llama vision models need a one-time
  license agreement before first use). Image URLs are downloaded and sent as a
  data URL, because Workers AI does not fetch remote URLs.
- OpenAI-compatible: `ANAN_VISION_API_KEY` (or `OPENAI_API_KEY`),
  `ANAN_VISION_API_URL`, `ANAN_VISION_MODEL` (default `gpt-4o-mini`).
- Moderation is advisory only. It never approves or rejects a product.