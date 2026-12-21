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

## Security
- Shared secret via `ANAN_ADMIN_TOOLS_TOKEN` (header `X-Admin-Tools-Token`).
- No database access; NestJS is the only caller.
- AI output is advisory only and never auto-approves or rejects a product.

## Configuration
- `ANAN_ADMIN_TOOLS_TOKEN`: high-entropy shared secret.