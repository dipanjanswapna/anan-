# ANAN Auto Product Promotion Engine

Advisory Python service for ANAN Social promotions. It never sets prices,
discounts, stock or seller status, and it never publishes a promotion. The
NestJS Social API owns publishing, moderation, promotions and catalog data.

## What it does

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/autopromotion/recognize` | Lightweight image/caption/hashtag recognition (no vision model in this phase) |
| `POST /v1/autopromotion/match` | Score catalog products against recognized content |
| `POST /v1/autopromotion/eligibility` | Check product active, stock, seller and approval |
| `POST /v1/autopromotion/result` | Compose final promotion payloads for Story/Post/Reel cards |
| `POST /v1/autopromotion/events/impression` | Promotion impression event |
| `POST /v1/autopromotion/events/click` | Promotion click event |
| `POST /v1/autopromotion/report` | Impressions → clicks → orders conversion report |

## How it fits

```
ANAN Social Upload
       |
       v
NestJS Social API
       |
       v
Media Storage
       |
       v
Python AI Worker (this service)
       +-- recognize_content (caption, hashtags, attached tags)
       +-- match_products (catalog scoring)
       +-- eligibility (active/stock/seller/approval)
       +-- ranking + promotion_result
       |
       v
Promotion Result API
       |
       v
Social Feed / Story / Post / Reel
```

Processing is asynchronous. The NestJS API queues a job when content is published,
returns `status: QUEUED`, and the Python worker polls the job queue (next phase),
produces a result, and the API exposes it to viewers and creator controls. In this
phase the service exposes the logic; the async job queue and model integration are
documented below.

## Creator and viewer controls

- Creator Studio: enable auto promotion, show related products, exact-match-only,
  story/post/reel promotion toggles, hide promotion, review before display.
- Viewers: hide and report buttons on each promotion card.
- Paid ads are labelled **Sponsored**; organic AI recommendations are never shown
  as ads.

## Live data only

All promotion cards draw product image, name, price, discount, store and status
from the live ANAN Catalog. The Python service never fabricates a price, discount,
stock or store name. Out-of-stock, inactive or suspended-selller products are
dropped from promotion results.

## Roadmap and integration gaps

- Phase 1: Image Product Recognition — recognize and catalog-match visible objects.
- Phase 2: Automatic Product Cards — Story, Post, Reel cards with live prices.
- Phase 3: Reel Video Recognition — frame analysis and multiple product matches
  with optional timestamps (Context-Aware Video Shopping).
- Phase 4: Creator Approval & Controls — approve/reject/hide and Studio settings.
- Phase 5: Smart Ranking & Personalization — viewer interest and content context.
- Phase 6: Conversion Analytics — impression → click → cart → purchase tracking.

## Integration gaps not shipped in this phase

- No operational CV model: CLIP / YOLO / vision embeddings, OCR and vector search
  are documented integration points only. Theen `recognize_content` endpoint uses
  caption, hashtags and any tags already attached during upload.
- No FFmpeg frame extraction: video frame hints are placeholders until the media
  worker provides frame metadata.
- No real image similarity search across the catalog: category + keyword scoring is
  the local stand-in until vector embeddings and an index are available.
- No automatic webhook on media storage events: the NestJS API must still start the
  analysis job explicitly.
- No async job queue: the Python service exposes the logic; the queue and worker
  loop are the next engineering step.

## Run and test

```bash
cd services/autopromotion-engine
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python -m unittest discover -s tests -v
uvicorn app.main:app --host 0.0.0.0 --port 8091
```
