"""ANAN Social Intelligence service (FastAPI).

Run locally:
    pip install -r requirements.txt
    uvicorn app.main:app --host 0.0.0.0 --port 8090

This service is advisory. Account, publishing, permissions and enforcement
stay in the NestJS Social API and the CMS workflow.
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

from . import engine

app = FastAPI(title="ANAN Social Intelligence", version="0.1.0")


class FeedItem(BaseModel):
    id: str
    creatorHandle: str | None = None
    createdAt: str | None = None
    likes: int = 0
    comments: int = 0
    saves: int = 0
    shares: int = 0
    views: int = 0
    mediaType: str | None = None
    hasProduct: bool = False
    seen: bool = False
    reported: bool = False
    hidden: bool = False


class Viewer(BaseModel):
    following: list[str] = Field(default_factory=list)
    interactedCreators: list[str] = Field(default_factory=list)
    mutedCreators: list[str] = Field(default_factory=list)
    shoppingIntent: bool = True


class RankRequest(BaseModel):
    items: list[FeedItem]
    viewer: Viewer = Field(default_factory=Viewer)
    limit: int = 30


class ModerationRequest(BaseModel):
    text: str = ""
    duplicateCount: int = 0
    reportCount: int = 0
    previousViolations: int = 0
    accountAgeDays: float | None = None


class CaptionRequest(BaseModel):
    topic: str
    tone: str = "friendly"
    language: str = "en"
    categories: list[str] = Field(default_factory=list)


class AnalyticsRequest(BaseModel):
    events: list[dict[str, Any]] = Field(default_factory=list)
    followersStart: int = 0
    followersEnd: int = 0


class RelevanceRequest(BaseModel):
    caption: str = ""
    products: list[dict[str, Any]] = Field(default_factory=list)


class MediaRequest(BaseModel):
    contentType: str
    width: int = 0
    height: int = 0
    durationSeconds: float = 0
    sizeBytes: int = 0


class AttributionRequest(BaseModel):
    clicks: int = 0
    productViews: int = 0
    addToCart: int = 0
    orders: int = 0
    revenuePaisa: int = 0


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "anan-social-ai"}


@app.post("/v1/rank/feed")
def rank_feed(payload: RankRequest) -> dict[str, Any]:
    items = [item.model_dump() for item in payload.items]
    return {"items": engine.rank(items, payload.viewer.model_dump(), payload.limit), "strategy": "explainable-v1"}


@app.post("/v1/rank/reels")
def rank_reels(payload: RankRequest) -> dict[str, Any]:
    items = [item.model_dump() for item in payload.items if item.mediaType == "VIDEO"]
    return {"items": engine.rank(items, payload.viewer.model_dump(), payload.limit), "strategy": "reels-v1"}


@app.post("/v1/moderation/score")
def moderation(payload: ModerationRequest) -> dict[str, Any]:
    return engine.moderation_score(payload.model_dump())


@app.post("/v1/assistant/caption")
def caption(payload: CaptionRequest) -> dict[str, Any]:
    return engine.caption_suggestions(payload.model_dump())


@app.post("/v1/analytics/creator")
def analytics(payload: AnalyticsRequest) -> dict[str, Any]:
    return engine.creator_analytics(payload.events, payload.followersStart, payload.followersEnd)


@app.post("/v1/commerce/relevance")
def relevance(payload: RelevanceRequest) -> dict[str, Any]:
    return engine.product_relevance(payload.model_dump())


@app.post("/v1/commerce/attribution")
def commerce_attribution(payload: AttributionRequest) -> dict[str, Any]:
    return engine.attribution(payload.model_dump())


@app.post("/v1/media/inspect")
def media(payload: MediaRequest) -> dict[str, Any]:
    return engine.media_plan(payload.model_dump())
