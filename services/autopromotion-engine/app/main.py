"""ANAN Auto Product Promotion Engine (FastAPI).

Run locally:
    python -m venv .venv && . .venv/bin/activate
    pip install -r requirements.txt
    uvicorn app.main:app --host 0.0.0.0 --port 8091

This service is advisory. It never publishes promotions or changes product data.
The NestJS Social API owns publishing, moderation and catalog data.
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

from . import engine

app = FastAPI(title="ANAN Auto Product Promotion Engine", version="0.1.0")


class RecognitionRequest(BaseModel):
    contentId: str
    contentType: str
    caption: str = ""
    hashtags: list[str] = Field(default_factory=list)
    media: dict[str, Any] = Field(default_factory=dict)


class MatchRequest(BaseModel):
    contentId: str
    recognized: dict[str, Any]
    products: list[dict[str, Any]] = Field(default_factory=list)


class PromotionRequest(BaseModel):
    contentId: str
    spot: str = "post"
    status: str = "published"
    recognized: dict[str, Any]
    products: list[dict[str, Any]] = Field(default_factory=list)
    productDetails: dict[str, Any] = Field(default_factory=dict)
    creatorSettings: dict[str, Any] = Field(
        default_factory=lambda: {
            "enableAutoPromotion": True,
            "showRelatedProducts": True,
            "exactMatchOnly": False,
            "maxExactMatches": 1,
            "maxRelatedMatches": 4,
            "storyPromotion": True,
            "postPromotion": True,
            "reelPromotion": True,
        },
    )


class EligibilityRequest(BaseModel):
    contentId: str
    productId: str
    productDetails: dict[str, Any]


class AnalyticsRequest(BaseModel):
    impressions: int = 0
    clicks: int = 0
    orders: int = 0


class PromotionEventRequest(BaseModel):
    contentId: str
    productId: str
    spot: str
    viewerId: str | None = None
    occurredAt: str | None = None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "anan-autopromotion-engine"}


@app.post("/v1/autopromotion/recognize")
def recognize(payload: RecognitionRequest) -> dict[str, Any]:
    return engine.recognize_content(payload.model_dump())


@app.post("/v1/autopromotion/match")
def match(payload: MatchRequest) -> dict[str, Any]:
    return engine.match_products(payload.model_dump())


@app.post("/v1/autopromotion/eligibility")
def eligibility(payload: EligibilityRequest) -> dict[str, Any]:
    return engine.eligibility({
        "contentId": payload.contentId,
        "productId": payload.productId,
        "productDetails": payload.productDetails,
    })


@app.post("/v1/autopromotion/result")
def result(payload: PromotionRequest) -> dict[str, Any]:
    return engine.promotion_result(payload.model_dump())


@app.post("/v1/autopromotion/events/impression")
def impression(payload: PromotionEventRequest) -> dict[str, Any]:
    return engine.impression_event(payload.model_dump())


@app.post("/v1/autopromotion/events/click")
def click(payload: PromotionEventRequest) -> dict[str, Any]:
    return engine.click_event(payload.model_dump())


@app.post("/v1/autopromotion/report")
def report(payload: AnalyticsRequest) -> dict[str, Any]:
    return engine.conversion_report(payload.model_dump())
