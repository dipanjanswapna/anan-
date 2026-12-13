"""ANAN Social Intelligence engine.

Pure-Python scoring and aggregation used by the FastAPI service. The NestJS
Social API remains the source of truth for accounts, permissions, publishing
and moderation decisions: this module only produces recommendations and risk
signals. Nothing here issues a ban, deletes content or writes to the database.
"""

from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any, Iterable

SPAM_TERMS_EN = {
    "free money", "click here", "dm me", "whatsapp me", "guaranteed income", "double your money",
    "crypto giveaway", "follow for follow", "f4f", "promo code", "telegram link",
}
SPAM_TERMS_BN = {"ফ্রি টাকা", "টাকা ইনকাম", "লটারি", "নগদ পেমেন্ট", "ইনবক্স করুন", "হোয়াটসঅ্যাপ"}
ABUSE_TERMS = {"idiot", "stupid", "hate you", "kill yourself", "বেকুব", "মূর্খ"}


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _parse_time(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    return None


def _engagement(item: dict[str, Any]) -> float:
    return (
        float(item.get("likes", 0)) * 2
        + float(item.get("comments", 0)) * 3
        + float(item.get("saves", 0)) * 4
        + float(item.get("shares", 0)) * 3
        + float(item.get("views", 0)) * 0.02
    )


def _normalised_engagement(item: dict[str, Any]) -> float:
    return min(1.0, math.log1p(_engagement(item)) / 9.0)


def score_feed_item(item: dict[str, Any], viewer: dict[str, Any] | None = None) -> float:
    """Score one post or reel for one viewer.

    Signals are intentionally explainable: recency, engagement, creator
    affinity, shopping intent and negative signals. There is no trained model
    in this phase, so every score can be reproduced and audited.
    """
    viewer = viewer or {}
    created = _parse_time(item.get("createdAt"))
    age_hours = 720.0
    if created:
        age_hours = max(0.0, (utcnow() - created).total_seconds() / 3600)
    recency = 1.0 / (1.0 + age_hours / 24.0)

    creator = str(item.get("creatorHandle") or item.get("creator") or "")
    following = {str(value) for value in viewer.get("following", [])}
    interacted = {str(value) for value in viewer.get("interactedCreators", [])}
    affinity = 1.0 if creator and creator in following else 0.45 if creator and creator in interacted else 0.15

    shopping = 0.15 if item.get("hasProduct") and viewer.get("shoppingIntent", True) else 0.0
    media_bonus = 0.05 if item.get("mediaType") == "VIDEO" else 0.0

    penalty = 0.0
    if item.get("seen"):
        penalty += 1.0
    if item.get("reported") or item.get("hidden"):
        penalty += 2.0
    if creator and creator in {str(value) for value in viewer.get("mutedCreators", [])}:
        penalty += 2.0

    raw = (
        0.38 * recency
        + 0.42 * _normalised_engagement(item)
        + 0.20 * affinity
        + shopping
        + media_bonus
        - penalty
    )
    return round(raw, 6)


def rank(items: Iterable[dict[str, Any]], viewer: dict[str, Any] | None = None, limit: int = 30) -> list[dict[str, Any]]:
    scored = [(score_feed_item(item, viewer), item) for item in items]
    scored.sort(key=lambda pair: (-pair[0], str(pair[1].get("id", ""))))
    result: list[dict[str, Any]] = []
    for score, item in scored[: max(1, min(100, int(limit)))]:
        enriched = dict(item)
        enriched["score"] = score
        result.append(enriched)
    return result


def moderation_score(payload: dict[str, Any]) -> dict[str, Any]:
    """Return a review recommendation. Never a ban."""
    text = str(payload.get("text") or "").strip()
    lowered = text.lower()
    labels: list[str] = []

    links = len(re.findall(r"https?://|www\.", lowered))
    mentions = len(re.findall(r"@[a-z0-9_]{3,30}", lowered))
    hashtags = len(re.findall(r"#[^\s#]+", lowered))
    letters = [character for character in text if character.isalpha()]
    caps_ratio = (sum(1 for character in letters if character.isupper()) / len(letters)) if letters else 0.0
    repeated = bool(re.search(r"(.)\1{7,}", text))
    spam_hits = sum(1 for term in SPAM_TERMS_EN | SPAM_TERMS_BN if term in lowered)
    abuse_hits = sum(1 for term in ABUSE_TERMS if term in lowered)

    risk = 0.0
    if spam_hits:
        labels.append("SPAM")
        risk += min(0.6, 0.25 * spam_hits)
    if abuse_hits:
        labels.append("HARASSMENT")
        risk += 0.45
    if caps_ratio > 0.65 and len(letters) >= 20:
        labels.append("SHOUTING")
        risk += 0.15
    if links >= 3:
        labels.append("LINK_HEAVY")
        risk += 0.2
    if mentions >= 6:
        labels.append("MENTION_SPAM")
        risk += 0.2
    if hashtags >= 20:
        labels.append("HASHTAG_SPAM")
        risk += 0.15
    if repeated:
        labels.append("REPEATED_TEXT")
        risk += 0.1

    duplicate = int(payload.get("duplicateCount") or 0)
    if duplicate >= 3:
        labels.append("DUPLICATE_CONTENT")
        risk += 0.2
    account_age_days = payload.get("accountAgeDays")
    if account_age_days is not None and float(account_age_days) < 1 and (spam_hits or links >= 2):
        labels.append("NEW_ACCOUNT_RISK")
        risk += 0.15
    if payload.get("reportCount"):
        labels.append("USER_REPORTS")
        risk += min(0.3, 0.05 * float(payload["reportCount"]))
    if payload.get("previousViolations"):
        labels.append("PRIOR_VIOLATIONS")
        risk += min(0.3, 0.1 * float(payload["previousViolations"]))

    risk = round(max(0.0, min(1.0, risk)), 3)
    action = "REVIEW" if risk >= 0.5 else "ALLOW"
    return {
        "risk": risk,
        "labels": sorted(set(labels)),
        "recommendedAction": action,
        "humanReviewRequired": action == "REVIEW",
        "note": "Risk signals only. Publishing and enforcement stay with the NestJS moderation workflow.",
    }


CAPTION_TEMPLATES = {
    "en": [
        "Just added: {topic}. Take a closer look and tell me what you think.",
        "{topic} — picked for everyday use, not just for the photo.",
        "A closer look at {topic}. Save this if you are comparing options.",
        "New in the studio: {topic}. Tap the product tag for the live price.",
    ],
    "bn": [
        "নতুন এসেছে: {topic}। বিস্তারিত দেখে নিন, কেমন লাগলো জানান।",
        "{topic} — প্রতিদিনের ব্যবহারের কথা ভেবেই বাছা।",
        "{topic} নিয়ে বিস্তারিত। তুলনা করলে সেভ করে রাখুন।",
        "স্টুডিওতে নতুন: {topic}। দাম জানতে প্রোডাক্ট ট্যাগেই ট্যাপ করুন।",
    ],
}

GENERIC_TAGS = ["anan", "shopping", "bangladesh", "newarrival"]
CATEGORY_TAGS = {
    "electronics": ["gadget", "tech"],
    "fashion": ["ootd", "style"],
    "beauty": ["skincare", "beauty"],
    "home-kitchen": ["home", "kitchen"],
    "grocery": ["grocery", "daily"],
    "books": ["books", "reading"],
}


def caption_suggestions(payload: dict[str, Any]) -> dict[str, Any]:
    topic = str(payload.get("topic") or "this find").strip()[:120] or "this find"
    language = "bn" if str(payload.get("language", "en")).lower().startswith("bn") else "en"
    tone = str(payload.get("tone") or "friendly").lower()
    templates = CAPTION_TEMPLATES[language]
    captions = [template.format(topic=topic) for template in templates]
    if tone == "short":
        # Split on the English full stop only, then strip any trailing
        # punctuation left behind. A Bangla sentence ends with "।", so the old
        # `split(".")[0] + "."` produced "।." instead of one clean sentence.
        captions = [caption.split(".")[0].rstrip(" ।,!?\u0964") + "." for caption in captions]

    words = [word for word in re.findall(r"[a-z0-9\u0980-\u09FF]{3,}", topic.lower()) if word not in {"this", "that", "with", "from"}]
    tags = []
    for word in words[:3]:
        tags.append(re.sub(r"[^\w\u0980-\u09FF]", "", word))
    for category in payload.get("categories", []) or []:
        tags.extend(CATEGORY_TAGS.get(str(category).lower(), []))
    tags.extend(GENERIC_TAGS)
    seen: list[str] = []
    for tag in tags:
        if tag and tag not in seen:
            seen.append(tag)
    return {"language": language, "captions": captions, "hashtags": [f"#{tag}" for tag in seen[:8]]}


def creator_analytics(events: Iterable[dict[str, Any]], followers_start: int = 0, followers_end: int = 0) -> dict[str, Any]:
    totals: dict[str, float] = {}
    watch_seconds = 0.0
    watch_completions = 0.0
    for event in events:
        name = str(event.get("type") or "").upper()
        value = float(event.get("value") or 1)
        totals[name] = totals.get(name, 0.0) + value
        if name == "WATCH_SECONDS":
            watch_seconds += value
        if name == "WATCH_COMPLETE":
            watch_completions += value

    views = totals.get("VIEW", 0.0)
    engagement = totals.get("LIKE", 0.0) + totals.get("COMMENT", 0.0) + totals.get("SAVE", 0.0) + totals.get("SHARE", 0.0)
    engagement_rate = round((engagement / views) * 100, 2) if views else 0.0
    avg_watch = round(watch_seconds / max(1.0, totals.get("VIDEO_VIEW", 0.0)), 2)
    completion_rate = round((watch_completions / max(1.0, totals.get("VIDEO_VIEW", 0.0))) * 100, 2)
    product_clicks = totals.get("PRODUCT_CLICK", 0.0)
    orders = totals.get("ORDER", 0.0)
    return {
        "views": int(views),
        "reactions": {key.lower(): int(value) for key, value in totals.items() if key in {"LIKE", "COMMENT", "SAVE", "SHARE"}},
        "engagementRate": engagement_rate,
        "averageWatchSeconds": avg_watch,
        "completionRate": completion_rate,
        "productClicks": int(product_clicks),
        "productClickRate": round((product_clicks / views) * 100, 2) if views else 0.0,
        "orders": int(orders),
        "conversionRate": round((orders / product_clicks) * 100, 2) if product_clicks else 0.0,
        "followerGrowth": int(followers_end) - int(followers_start),
        "note": "Clicks are not sales. Orders are counted only when the commerce backend records them.",
    }


def _tokens(text: str) -> set[str]:
    return {word for word in re.findall(r"[a-z0-9\u0980-\u09FF]{3,}", text.lower()) if word not in {"the", "and", "for", "with", "this", "that"}}


def product_relevance(payload: dict[str, Any]) -> dict[str, Any]:
    caption = str(payload.get("caption") or "")
    content_tokens = _tokens(caption)
    matches = []
    for product in payload.get("products", []) or []:
        name = str(product.get("name") or "")
        category = str(product.get("category") or "")
        product_tokens = _tokens(name + " " + category)
        shared = content_tokens & product_tokens
        score = min(1.0, 0.35 * len(shared) + (0.2 if category and category.lower() in caption.lower() else 0.0))
        if score > 0:
            matches.append({"productId": product.get("id"), "score": round(score, 3), "matchedTerms": sorted(shared)[:6]})
    matches.sort(key=lambda item: -item["score"])
    return {"matches": matches[:10], "note": "Suggestions only; the creator still chooses the approved product tag."}


def media_plan(payload: dict[str, Any]) -> dict[str, Any]:
    content_type = str(payload.get("contentType") or "").lower()
    width = int(payload.get("width") or 0)
    height = int(payload.get("height") or 0)
    duration = float(payload.get("durationSeconds") or 0)
    size = int(payload.get("sizeBytes") or 0)
    problems: list[str] = []
    plan: dict[str, Any] = {"contentType": content_type, "steps": []}

    if content_type.startswith("image/"):
        if content_type not in {"image/jpeg", "image/png", "image/webp"}:
            problems.append("Use JPEG, PNG or WebP for social images.")
        if width and height and max(width, height) < 640:
            problems.append("Images should be at least 640px on the long edge.")
        if width and height and abs((width / height) - (9 / 16)) > 0.25:
            plan["steps"].append("center-crop to a 9:16 story frame")
        plan["steps"].extend(["strip EXIF metadata", "convert to WebP quality 82", "generate a 400px thumbnail"])
    elif content_type.startswith("video/"):
        if content_type not in {"video/mp4", "video/webm"}:
            problems.append("Use MP4 or WebM for social video.")
        if width and height and height > width:
            plan["vertical"] = True
        else:
            plan["vertical"] = False
            plan["steps"].append("crop to 9:16 for reels")
        if duration and duration > 90:
            problems.append("Reels longer than 90 seconds need an explicit editorial exception.")
        plan["thumbnailAtSeconds"] = round(min(2.0, max(0.5, duration * 0.1)), 2) if duration else 1.0
        plan["steps"].extend(["transcode to H.264/AAC 720p", "generate poster frame", "extract duration and resolution"])
    else:
        problems.append("Only image and video media are supported by the social pipeline.")

    if size > 100 * 1024 * 1024:
        problems.append("Files over 100 MB must be uploaded through multipart storage.")
    plan["valid"] = not problems
    plan["problems"] = problems
    plan["note"] = "This service returns the processing plan; the media worker performs the actual transcode."
    return plan


def attribution(payload: dict[str, Any]) -> dict[str, Any]:
    clicks = int(payload.get("clicks") or 0)
    productViews = int(payload.get("productViews") or 0)
    addToCart = int(payload.get("addToCart") or 0)
    orders = int(payload.get("orders") or 0)
    revenue = int(payload.get("revenuePaisa") or 0)
    return {
        "clickThroughRate": round((clicks / productViews) * 100, 2) if productViews else 0.0,
        "addToCartRate": round((addToCart / clicks) * 100, 2) if clicks else 0.0,
        "orderConversionRate": round((orders / addToCart) * 100, 2) if addToCart else 0.0,
        "revenuePaisa": revenue,
        "note": "Only completed orders count as sales. Clicks and add-to-cart are separate events.",
    }
