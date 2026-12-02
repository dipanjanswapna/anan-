"""ANAN Auto Product Promotion Engine.

Lightweight, deterministic recommendation engine for Story, Post and Reel
promotions. It never invents prices or claims a specific brand/model is shown:
it only scores how well ANAN Catalog products match the content and the creator's
settings, and leaves enforcement and final display decisions with the NestJS
Social API and the creator's Studio controls.

This phase ships keyword/heruristic image analysis plus caption and hashtag text
analysis. Real computer vision (YOLO, CLIP/vision embeddings, OCR) and vector
search are documented integration points for the next phase — they are not
shipped in this build.
"""

from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any, Iterable

SUPPORTED_CATEGORIES = {
    "smartphones": ["smartphone", "phone", "mobile", "android", "iphone", "samsung"],
    "accessories": ["charger", "cable", "earphones", "headphones", "case", "cover", "screen guard", "tempered glass"],
    "laptops": ["laptop", "notebook", "macbook", "dell", "hp"],
    "tablets": ["tablet", "ipad"],
    "fashion": ["shirt", "panjabi", "panjabi", "saree", "t-shirt", "shoes", "watch", "sneakers", "fashion"],
    "beauty": ["skincare", "makeup", "lotion", "cream", "beauty"],
    "home-kitchen": ["home", "kitchen", "decor", "plant", "cushion", "lamp"],
    "gaming": ["gaming", "controller", "console", "headset", "mouse"],
    "books": ["book", "novel", "reading"],
}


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


def _text_tokens(text: str) -> list[str]:
    return [word for word in re.findall(r"[a-z0-9\u0980-\u09FF]{3,}", text.lower()) if word]


def _category_from_keywords(keywords: list[str]) -> list[str]:
    matched = []
    for category, terms in SUPPORTED_CATEGORIES.items():
        if any(term in keywords for term in terms):
            matched.append(category)
    return sorted(set(matched))


def _extract_image_keywords(media: dict[str, Any] | None) -> list[str]:
    """Heuristic image analysis placeholder.

    In the next phase this becomes CLIP + YOLO + OCR. Here it only uses the
    caption, hashtags and any tags the client already attached to the media
    upload (for example, an already-uploaded product tag), so the API stays
    functional without model weights.
    """
    return _text_tokens((media or {}).get("clientTags") or "")


def recognize_content(payload: dict[str, Any]) -> dict[str, Any]:
    caption = str(payload.get("caption") or "").strip()
    hashtags = [str(tag) for tag in (payload.get("hashtags") or []) if isinstance(tag, str)]
    media = payload.get("media") or {}
    media_type = str(media.get("contentType") or "").lower()

    caption_keywords = _text_tokens(caption)
    hashtag_keywords = _text_tokens(" ".join(hashtags))
    media_keywords = _extract_image_keywords(media)
    all_keywords = caption_keywords + hashtag_keywords + media_keywords

    categories = _category_from_keywords(all_keywords)
    brand = _extract_brand_if_confident(all_keywords)
    scene_change_hints = _scene_change_hints(media_type, media)

    score = _overall_significance(caption, categories, all_keywords)
    return {
        "contentType": "IMAGE" if media_type.startswith("image/") else "VIDEO" if media_type.startswith("video/") else "UNKNOWN",
        "categories": categories,
        "observedKeywords": sorted(set(all_keywords))[:30],
        "possibleBrand": brand,
        "confidenceLevel": "LOW" if score < 0.35 else "MEDIUM" if score < 0.6 else "STRONG",
        "significanceScore": round(score, 3),
        "notes": [
            "No vision model is used in this phase.",
            "Add CLIP vision embeddings and YOLO object detection to recognise the photographed object, plus OCR for visible brand/model text.",
        ],
        "sceneTraces": scene_change_hints,
    }


def _extract_brand_if_confident(keywords: list[str]) -> str | None:
    brands = {
        "apple", "iphone", "samsung", "oneplus", "oppo", "vivo", "realme",
        "nokia", "sony", "dell", "hp", "lenovo", "macbook", "google",
        "nike", "adidas", "puma", "li-ning", "patagonia", "levi's",
    }
    present = [word for word in keywords if word in brands]
    # A standalone "a Samsung" is ambiguous; require a nearby device/model cue.
    if "samsung" in present:
        samsung_index = keywords.index("samsung")
        following = keywords[samsung_index + 1:samsung_index + 3]
        samsung_cues = {"galaxy", "phone", "smartphone", "mobile", "tablet", "note", "fold", "flip"}
        if not any(token in samsung_cues or re.fullmatch(r"s\d{1,2}", token) for token in following):
            present.remove("samsung")
    return sorted(set(present))[0] if len(set(present)) == 1 else None


def _scene_change_hints(content_type: str, media: dict[str, Any] | None) -> list[dict[str, Any]]:
    if content_type.startswith("video/") and media:
        frames = media.get("frames", [])
        if isinstance(frames, list) and frames:
            return [{"segmentSeconds": [0, round(frames[0].get("durationSeconds", 10) or 10)], "candidateFrames": [0]}]
    return []


def _overall_significance(caption: str, categories: list[str], keywords: list[str]) -> float:
    if not caption and not keywords:
        return 0.0
    score = 0.0
    score += min(1.0, len(caption) / 120) * 0.3
    score += min(1.0, len(categories) / 3) * 0.3
    score += min(1.0, len(keywords) / 12) * 0.4
    return score


def match_products(payload: dict[str, Any]) -> dict[str, Any]:
    """Score catalog products against the recognized content.

    Exact match = same product id or a tag already attached to the content.
    Related match = category + keyword overlap, ranked by confidence.
    """
    recognized = payload.get("recognized") or {}
    products = payload.get("products") or []
    categories = recognized.get("categories", [])
    observed = set(recognized.get("observedKeywords", [])) | {" " + tag + " " for tag in recognized.get("hashtags", [])}
    possible_brand = recognized.get("possibleBrand")

    exact: list[dict[str, Any]] = []
    for product in products:
        if product.get("id") == recognized.get("attachedProductId"):
            exact.append({
                "productId": product["id"],
                "matchType": "exact",
                "confidenceScore": 0.98,
                "reason": "product tag already attached to the content",
            })

    related: list[dict[str, Any]] = []
    broad_terms = set()
    for category in categories:
        broad_terms.update(SUPPORTED_CATEGORIES.get(category, []))
    for product in products:
        if exact and any(p["productId"] == product["id"] for p in exact):
            continue
        name = _text_tokens(str(product.get("name") or ""))
        product_keywords = set(name) | set(_text_tokens(str(product.get("category") or "")))
        shared = observed & product_keywords
        keyword_overlap = min(1.0, len(shared) / max(1, len(product_keywords)))
        category_match = 1.0 if any(cat in product.get("category", "").lower() for cat in categories) else 0.3
        brand_bonus = 0.15 if possible_brand and possible_brand in name else 0.0
        confidence = round(min(0.95, 0.35 + 0.3 * keyword_overlap + 0.2 * category_match + brand_bonus), 3)
        if confidence >= 0.3:
            related.append({
                "productId": product["id"],
                "matchType": "related",
                "confidenceScore": confidence,
                "reason": f"category {category_match:.2f}, keyword overlap {keyword_overlap:.2f}, brand match {brand_bonus:.2f}",
                "matchedTerms": sorted(shared)[:6],
            })

    related.sort(key=lambda item: -item["confidenceScore"])
    return {
        "exactMatches": exact[:1],
        "relatedMatches": related[:12],
        "thresholdForExact": 0.85,
        "thresholdForRelated": 0.4,
        "note": "Exact matches only show when the product is already tagged or strongly identified. Otherwise only confident related recommendations are shown.",
    }


def eligibility(payload: dict[str, Any]) -> dict[str, Any]:
    details: dict[str, Any] | None = payload.get("productDetails")
    if not details:
        return {"eligible": False, "reason": "product details missing", "action": "drop"}
    if details.get("status", "").upper() not in {"ACTIVE", "PUBLISHED"}:
        return {"eligible": False, "reason": f"product status is {details.get('status')}", "action": "drop"}
    if not bool(details.get("stockAvailable", False)):
        return {"eligible": False, "reason": "product is out of stock", "action": "drop"}
    if not bool(details.get("sellerActive", False)):
        return {"eligible": False, "reason": "seller is inactive or suspended", "action": "drop"}
    if not bool(details.get("approvedForPromotion", True)):
        return {"eligible": False, "reason": "product is not approved for promotion", "action": "drop"}
    price = int(details.get("pricePaisa", 0) or 0)
    discount = int(details.get("discountPaisa", 0) or 0)
    if price <= 0:
        return {"eligible": False, "reason": "product has no live price", "action": "drop"}
    return {
        "eligible": True,
        "reason": "product is active, in stock, priced and seller-active",
        "action": "show",
        "effectivePrice": price - discount if discount and discount < price else price,
        "note": "Prices and discounts come from the live catalog. The Python service never invents them.",
    }


def ranking(payload: dict[str, Any]) -> dict[str, Any]:
    scored = match_products(payload)
    candidates = scored["exactMatches"] + scored["relatedMatches"]
    creator = payload.get("creatorSettings", {})
    exact_only = creator.get("exactMatchOnly", False)
    max_exact = int(creator.get("maxExactMatches", 1))
    max_related = int(creator.get("maxRelatedMatches", 4))

    exact_candidates = [c for c in candidates if c["matchType"] == "exact"]
    related_candidates = [c for c in candidates if c["matchType"] == "related"]

    eligible_exact = []
    for c in exact_candidates[:max_exact]:
        elig = eligibility({**payload, "productDetails": payload.get("productDetails", {}).get(c["productId"], {})})
        if elig["eligible"]:
            c["eligible"] = True
            c["eligibilityReason"] = elig["reason"]
            eligible_exact.append(c)
        else:
            c["eligible"] = False
            c["eligibilityReason"] = elig["reason"]

    eligible_related = []
    for c in related_candidates[:max_related]:
        elig = eligibility({**payload, "productDetails": payload.get("productDetails", {}).get(c["productId"], {})})
        if elig["eligible"]:
            c["eligible"] = True
            c["eligibilityReason"] = elig["reason"]
            eligible_related.append(c)
        else:
            c["eligible"] = False
            c["eligibilityReason"] = elig["reason"]

    if exact_only:
        eligible_related = []

    return {
        "exact": eligible_exact,
        "related": eligible_related,
        "exactOnlyEnabled": exact_only,
        "note": "Creator settings can disable exact-only mode or limit the count of related matches shown.",
    }


def promotion_result(payload: dict[str, Any]) -> dict[str, Any]:
    """Compose the final promotion payload for the NestJS API and the Social UI.

    The client receives a stable id, a short label, price, discount, store and a
    view link. It never receives raw analysis internals unless it explicitly asks.
    """
    ranked = ranking(payload)
    products = payload.get("productDetails", {})
    results: list[dict[str, Any]] = []

    for match in ranked["exact"] + ranked["related"]:
        product = products.get(match["productId"], {})
        if not match.get("eligible"):
            continue
        results.append({
            "id": f"promo-{payload.get('contentId', '')}-{match['productId']}",
            "productId": match["productId"],
            "productImageUrl": product.get("imageUrl"),
            "nameEn": product.get("nameEn"),
            "nameBn": product.get("nameBn"),
            "storeName": product.get("storeName"),
            "storeSlug": product.get("storeSlug"),
            "pricePaisa": str(product.get("pricePaisa", "0")),
            "discountPaisa": product.get("discountPaisa"),
            "slug": product.get("slug"),
            "confidenceScore": match["confidenceScore"],
            "matchType": match["matchType"],
            "sponsored": bool(product.get("sponsored")),
            "approved": bool(product.get("studioApproved")),
            "eligibilityReason": match.get("eligibilityReason"),
        })

    return {
        "contentId": payload.get("contentId"),
        "spot": payload.get("spot"),
        "status": payload.get("status"),
        "promotions": results,
        "counts": {"exact": len(ranked["exact"]), "related": len(ranked["related"])},
        "creatorSettingsUsed": dict(payload.get("creatorSettings", {})),
        "note": "Promotion cards are assembled only from live catalog data. The AI service never fabricates a price, discount, stock or store name.",
    }


def impression_event(payload: dict[str, Any]) -> dict[str, Any]:
    """Record a promotion impression for later conversion analytics."""
    return {
        "id": f"impression-{payload.get('contentId', '')}-{payload.get('productId', '')}",
        "contentId": payload.get("contentId"),
        "productId": payload.get("productId"),
        "spot": payload.get("spot"),
        "viewerId": payload.get("viewerId"),
        "occurredAt": (payload.get("occurredAt") or utcnow()).isoformat(),
        "note": "Impression only. Attach click/order events to measure real conversion.",
    }


def click_event(payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": f"click-{payload.get('contentId', '')}-{payload.get('productId', '')}",
        "contentId": payload.get("contentId"),
        "productId": payload.get("productId"),
        "spot": payload.get("spot"),
        "viewerId": payload.get("viewerId"),
        "occurredAt": (payload.get("occurredAt") or utcnow()).isoformat(),
        "note": "Click event. Orders arrive from the commerce backend, not from click counters.",
    }


def conversion_report(payload: dict[str, Any]) -> dict[str, Any]:
    """Aggregate impressions, clicks and orders for a promotion or content item."""
    impressions = int(payload.get("impressions") or 0)
    clicks = int(payload.get("clicks") or 0)
    orders = int(payload.get("orders") or 0)
    return {
        "impressions": impressions,
        "clicks": clicks,
        "orders": orders,
        "clickThroughRate": round((clicks / impressions) * 100, 2) if impressions else 0.0,
        "conversionRate": round((orders / clicks) * 100, 2) if clicks else 0.0,
        "note": "Conversion uses orders from the commerce backend; clicks and impressions are separate.",
    }
