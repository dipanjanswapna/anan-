# ANAN Social Intelligence service

Advisory FastAPI service for ANAN Social. The NestJS Social API remains the
source of truth for accounts, creator profiles, publishing, permissions,
moderation decisions and commerce data.

## What it does

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/rank/feed` | Explainable feed ranking from recency, engagement, creator affinity, shopping intent and negative signals |
| `POST /v1/rank/reels` | The same ranking restricted to vertical video |
| `POST /v1/moderation/score` | Spam, abuse and duplicate-risk signals with a human-review recommendation |
| `POST /v1/assistant/caption` | Bangla/English caption and hashtag suggestions |
| `POST /v1/analytics/creator` | Views, engagement rate, watch time, product clicks and completed orders |
| `POST /v1/commerce/relevance` | Suggested product tags for a caption |
| `POST /v1/commerce/attribution` | Click → add-to-cart → order funnel, with orders kept separate from clicks |
| `POST /v1/media/inspect` | Validation and processing plan for story/post/reel media |

## Run

```bash
cd services/social-ai
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8090
```

The pure scoring logic has no third-party dependencies and can be tested on its own:

```bash
cd services/social-ai
python -m unittest discover -s tests -v
```

## Safety rules

- The service never bans, hides or deletes content. It returns a risk score and
  `recommendedAction` (`ALLOW` / `REVIEW`), and a human moderation decision is
  still required in the admin console.
- Ranking signals are deterministic and inspectable. No trained model, weights
  or training pipeline is shipped in this phase.
- Clicks are never reported as sales. An order is counted only when the commerce
  backend supplies an order event.
- Media processing is a plan, not a transcode. A worker with FFmpeg/Pillow is
  still required for real thumbnails, transcoding and malware scanning.

## Integration (next step)

The NestJS feed currently reads PostgreSQL directly and applies its own ordering.
To use this service, set `SOCIAL_AI_URL` in the API environment and call
`POST /v1/rank/feed` with a page of candidate posts, falling back to the current
ordering if the service is unavailable. This is intentionally not wired yet:
ranking changes need an explicit rollout and an A/B comparison, and the service
must be deployed before the feed depends on it.

## Not included

Paid/sponsored placement, DM, live commerce, ad billing, model training and
automatic enforcement are outside the current organic-only Social scope.
