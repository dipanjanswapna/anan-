"""ANAN Internal Admin Tools Service.

This service supports the NestJS backend with analysis and inspection helpers.
It never touches the database directly: NestJS sends product data via
authenticated internal requests and stores the returned analysis results.
AI output is advisory only and never auto-approves or rejects a product.
"""
import hashlib
import hmac
import io
import os
import re
import time
from datetime import datetime, timezone
from difflib import SequenceMatcher
from typing import Any, Literal

import numpy as np
import pandas as pd
import requests
from fastapi import FastAPI, Header, HTTPException, UploadFile, File
from PIL import Image, ImageFilter
from pydantic import BaseModel, Field

try:
    import imagehash as _imagehash
    HAS_IMAGEHASH = True
except Exception:  # pragma: no cover
    HAS_IMAGEHASH = False

app = FastAPI(title="ANAN Internal Admin Tools", docs_url=None, redoc_url=None)

TOKEN = os.environ.get("ANAN_ADMIN_TOOLS_TOKEN", "")
SERVICE_VERSION = "anan-admin-tools-v1"
MODEL_VERSION = "heuristic-v1"


def authorized(value: str | None) -> bool:
    return bool(TOKEN) and bool(value) and hmac.compare_digest(value, TOKEN)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def evidence(payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "serviceVersion": SERVICE_VERSION,
        "modelVersion": MODEL_VERSION,
        "analyzedAt": now_iso(),
        "result": payload,
    }


# ---------- Request/Response models ----------

class ProductIn(BaseModel):
    id: str | None = None
    nameEn: str = ""
    nameBn: str | None = None
    brand: str | None = None
    shortDescriptionEn: str | None = None
    descriptionEn: str | None = None
    tags: list[str] = Field(default_factory=list)
    searchKeywords: str | None = None
    pricePaisa: int = 0
    compareAtPricePaisa: int | None = None
    costPricePaisa: int | None = None
    stockOnHand: int = 0
    weightGrams: int | None = None
    lengthMm: int | None = None
    widthMm: int | None = None
    heightMm: int | None = None
    shippingClass: str | None = None
    manufacturer: str | None = None
    countryOfOrigin: str | None = None
    warrantyDays: int | None = None
    returnDays: int | None = None
    seoTitle: str | None = None
    seoDescription: str | None = None
    slug: str | None = None
    videoUrl: str | None = None
    attributes: Any = None
    attributeValues: list[dict[str, Any]] = Field(default_factory=list)
    variants: list[dict[str, Any]] = Field(default_factory=list)
    images: list[dict[str, Any]] = Field(default_factory=list)
    category: dict[str, Any] | None = None


class QualityRequest(BaseModel):
    product: ProductIn


class DuplicateRequest(BaseModel):
    product: ProductIn
    candidates: list[ProductIn] = Field(default_factory=list)


class PriceRequest(BaseModel):
    product: ProductIn


class SeoRequest(BaseModel):
    product: ProductIn


class BulkImportRequest(BaseModel):
    rows: list[dict[str, Any]]
    categories: list[dict[str, Any]] = Field(default_factory=list)


class ImageInspectRequest(BaseModel):
    imageUrl: str | None = None
    imageBase64: str | None = None


# ---------- Helpers ----------

def completeness_score(product: ProductIn) -> dict[str, Any]:
    sections = []
    issues = []

    # Basic info
    s, m = 0, 6
    iss = []
    if product.nameEn and len(product.nameEn) >= 3: s += 1
    if product.nameBn: s += 1
    if product.brand: s += 1
    if product.descriptionEn and len(product.descriptionEn) >= 20: s += 1
    else: iss.append("Description too short or missing")
    if product.tags: s += 1
    if product.searchKeywords: s += 1
    sections.append({"key": "basic", "label": "Basic information", "score": s, "max": m, "issues": iss})
    issues += [f"Basic: {i}" for i in iss]

    # Category & attributes
    s, m = 0, 3
    iss = []
    if product.category: s += 1
    attrs = product.attributes if isinstance(product.attributes, list) else []
    if attrs: s += 1
    else: iss.append("No specification rows")
    if product.attributeValues: s += 1
    sections.append({"key": "category", "label": "Category & attributes", "score": s, "max": m, "issues": iss})
    issues += [f"Category: {i}" for i in iss]

    # Variants
    s, m = 0, 4
    iss = []
    if product.variants: s += 1
    skus = [v.get("sku") for v in product.variants if v.get("sku")]
    if skus and len(set(skus)) == len(skus): s += 1
    else:
        if skus: iss.append("Duplicate SKU")
    combos = [f"{v.get('colorName')}|{v.get('size')}" for v in product.variants]
    if combos and len(set(combos)) == len(combos): s += 1
    else:
        if combos: iss.append("Duplicate variant combination")
    if all(v.get("stockOnHand", 0) >= 0 for v in product.variants) or not product.variants: s += 1
    sections.append({"key": "variants", "label": "Variants", "score": s, "max": m, "issues": iss})
    issues += [f"Variants: {i}" for i in iss]

    # Media
    s, m = 0, 5
    iss = []
    if product.images: s += 1
    if any(i.get("isPrimary") for i in product.images): s += 1
    else:
        if product.images: iss.append("No default image")
    if all(i.get("altText") for i in product.images) and product.images: s += 1
    else:
        if product.images: iss.append("Missing alt text")
    if len(product.images) >= 2: s += 1
    if product.videoUrl: s += 1
    sections.append({"key": "media", "label": "Media", "score": s, "max": m, "issues": iss})
    issues += [f"Media: {i}" for i in iss]

    # Pricing
    s, m = 0, 3
    iss = []
    if product.pricePaisa and product.pricePaisa > 0: s += 1
    if product.compareAtPricePaisa is None or product.compareAtPricePaisa > product.pricePaisa: s += 1
    else: iss.append("Compare-at price not higher")
    if all(v.get("pricePaisa") is None or (v.get("pricePaisa") or 0) >= 0 for v in product.variants): s += 1
    sections.append({"key": "pricing", "label": "Pricing", "score": s, "max": m, "issues": iss})
    issues += [f"Pricing: {i}" for i in iss]

    # Inventory
    s, m = 0, 2
    iss = []
    if product.stockOnHand >= 0: s += 1
    if all(v.get("stockOnHand", 0) >= 0 for v in product.variants) or not product.variants: s += 1
    sections.append({"key": "inventory", "label": "Inventory", "score": s, "max": m, "issues": iss})
    issues += [f"Inventory: {i}" for i in iss]

    # Shipping
    s, m = 0, 4
    iss = []
    if product.weightGrams: s += 1
    else: iss.append("Missing weight")
    if product.lengthMm and product.widthMm and product.heightMm: s += 1
    else: iss.append("Missing dimensions")
    if product.manufacturer or product.countryOfOrigin: s += 1
    if product.shippingClass: s += 1
    sections.append({"key": "shipping", "label": "Shipping & policies", "score": s, "max": m, "issues": iss})
    issues += [f"Shipping: {i}" for i in iss]

    # SEO
    s, m = 0, 3
    iss = []
    if product.seoTitle: s += 1
    if product.seoDescription: s += 1
    if product.seoTitle and len(product.seoTitle) <= 70: s += 1
    sections.append({"key": "seo", "label": "SEO", "score": s, "max": m, "issues": iss})
    issues += [f"SEO: {i}" for i in iss]

    total = sum(x["score"] for x in sections)
    mx = sum(x["max"] for x in sections)
    score = round((total / mx) * 100) if mx else 0
    return {"score": score, "total": total, "max": mx, "sections": sections, "issues": issues}


def risk_flags(product: ProductIn) -> list[dict[str, str]]:
    risks = []
    if not product.images:
        risks.append({"code": "NO_IMAGE", "level": "high", "message": "No product image uploaded"})
    if product.images and not any(i.get("isPrimary") for i in product.images):
        risks.append({"code": "NO_DEFAULT_IMAGE", "level": "high", "message": "No default image set"})
    skus = [v.get("sku") for v in product.variants if v.get("sku")]
    if len(set(skus)) != len(skus) and skus:
        risks.append({"code": "DUP_SKU", "level": "high", "message": "Duplicate SKU detected"})
    barcodes = [v.get("barcode") for v in product.variants if v.get("barcode")]
    if len(set(barcodes)) != len(barcodes) and barcodes:
        risks.append({"code": "DUP_BARCODE", "level": "high", "message": "Duplicate barcode detected"})
    if product.compareAtPricePaisa is not None and product.compareAtPricePaisa <= product.pricePaisa:
        risks.append({"code": "PRICE_ANOMALY", "level": "medium", "message": "Compare-at price not higher than selling price"})
    if not product.descriptionEn or len(product.descriptionEn) < 20:
        risks.append({"code": "THIN_DESCRIPTION", "level": "medium", "message": "Description too short"})
    if not product.variants:
        risks.append({"code": "NO_VARIANTS", "level": "low", "message": "No variants defined"})
    # abnormal price vs cost
    if product.costPricePaisa is not None and product.costPricePaisa > product.pricePaisa:
        risks.append({"code": "COST_ABOVE_PRICE", "level": "high", "message": "Cost price exceeds selling price"})
    return risks


def name_similarity(a: str, b: str) -> float:
    return SequenceMatcher(None, (a or "").lower(), (b or "").lower()).ratio()


# ---------- Endpoints ----------

@app.get("/health/ready")
def ready(x_admin_tools_token: str | None = Header(default=None)):
    if not TOKEN:
        raise HTTPException(status_code=503, detail="Tool service not configured")
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return {"status": "ready", "version": SERVICE_VERSION}


@app.post("/analyze/quality")
def analyze_quality(body: QualityRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    q = completeness_score(body.product)
    risks = risk_flags(body.product)
    return evidence({"quality": q, "risks": risks})


@app.post("/analyze/duplicate")
def analyze_duplicate(body: DuplicateRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    target = body.product
    matches = []
    for c in body.candidates:
        score = name_similarity(target.nameEn, c.nameEn)
        sku_overlap = bool(set(v.get("sku") for v in target.variants if v.get("sku")) & set(v.get("sku") for v in c.variants if v.get("sku")))
        barcode_overlap = bool(set(v.get("barcode") for v in target.variants if v.get("barcode")) & set(v.get("barcode") for v in c.variants if v.get("barcode")))
        desc_sim = name_similarity(target.descriptionEn or "", c.descriptionEn or "")
        combined = max(score, desc_sim)
        if combined >= 0.75 or sku_overlap or barcode_overlap:
            matches.append({
                "candidateId": c.id,
                "nameSimilarity": round(score, 3),
                "descriptionSimilarity": round(desc_sim, 3),
                "skuOverlap": sku_overlap,
                "barcodeOverlap": barcode_overlap,
                "flagged": True,
            })
    return evidence({"matches": matches, "totalCandidates": len(body.candidates)})


@app.post("/analyze/price")
def analyze_price(body: PriceRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    p = body.product
    findings = []
    # discount check
    if p.compareAtPricePaisa is not None:
        if p.compareAtPricePaisa <= p.pricePaisa:
            findings.append({"code": "COMPARE_AT_NOT_HIGHER", "level": "medium", "message": "Compare-at price is not higher than selling price"})
        else:
            discount = (p.compareAtPricePaisa - p.pricePaisa) / p.compareAtPricePaisa * 100
            if discount > 80:
                findings.append({"code": "EXTREME_DISCOUNT", "level": "high", "message": f"Discount is {discount:.0f}% which is unusually high"})
    # variant price consistency
    variant_prices = [v.get("pricePaisa") for v in p.variants if v.get("pricePaisa") is not None]
    if variant_prices:
        if any(vp is not None and vp < p.pricePaisa * 0.5 for vp in variant_prices):
            findings.append({"code": "VARIANT_PRICE_LOW", "level": "medium", "message": "A variant price is less than half the base price"})
        if any(vp is not None and vp > p.pricePaisa * 2 for vp in variant_prices):
            findings.append({"code": "VARIANT_PRICE_HIGH", "level": "medium", "message": "A variant price is more than double the base price"})
    # cost above price
    if p.costPricePaisa is not None and p.costPricePaisa > p.pricePaisa:
        findings.append({"code": "COST_ABOVE_PRICE", "level": "high", "message": "Cost price exceeds selling price (negative margin)"})
    # zero price
    if p.pricePaisa <= 0:
        findings.append({"code": "ZERO_PRICE", "level": "high", "message": "Selling price must be positive"})
    return evidence({"findings": findings, "variantPriceCount": len(variant_prices)})


@app.post("/analyze/seo")
def analyze_seo(body: SeoRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    p = body.product
    findings = []
    title = p.seoTitle or p.nameEn
    if not title:
        findings.append({"field": "seoTitle", "issue": "Missing SEO title"})
    elif len(title) > 70:
        findings.append({"field": "seoTitle", "issue": f"SEO title is {len(title)} chars (max 70)"})
    elif len(title) < 20:
        findings.append({"field": "seoTitle", "issue": "SEO title too short"})
    desc = p.seoDescription
    if not desc:
        findings.append({"field": "seoDescription", "issue": "Missing meta description"})
    elif len(desc) > 160:
        findings.append({"field": "seoDescription", "issue": f"Meta description is {len(desc)} chars (max 160)"})
    elif len(desc) < 50:
        findings.append({"field": "seoDescription", "issue": "Meta description too short"})
    slug = p.slug or ""
    if not slug:
        findings.append({"field": "slug", "issue": "Missing URL slug"})
    elif not re.fullmatch(r"[a-z0-9-]+", slug):
        findings.append({"field": "slug", "issue": "Slug should be lowercase letters, numbers and hyphens only"})
    # image alt text
    missing_alt = [i for i in p.images if not i.get("altText")]
    if missing_alt:
        findings.append({"field": "images.altText", "issue": f"{len(missing_alt)} image(s) missing alt text"})
    # duplicate metadata (title == description)
    if p.seoTitle and p.seoDescription and p.seoTitle.strip().lower() == p.seoDescription.strip().lower():
        findings.append({"field": "seo", "issue": "SEO title and meta description are identical"})
    return evidence({"findings": findings, "checkedFields": ["seoTitle", "seoDescription", "slug", "images.altText"]})


@app.post("/validate/bulk-import")
def validate_bulk_import(body: BulkImportRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    df = pd.DataFrame(body.rows)
    errors = []
    required = ["nameEn", "categoryId", "pricePaisa"]
    for idx, row in df.iterrows():
        for col in required:
            if col not in df.columns or pd.isna(row.get(col)) or str(row.get(col)).strip() == "":
                errors.append({"row": int(idx) + 1, "field": col, "issue": "Required field missing"})
        # price validation
        price = row.get("pricePaisa")
        if price is not None and not pd.isna(price):
            try:
                if int(price) < 100:
                    errors.append({"row": int(idx) + 1, "field": "pricePaisa", "issue": "Price must be at least 100 paisa"})
            except (ValueError, TypeError):
                errors.append({"row": int(idx) + 1, "field": "pricePaisa", "issue": "Price must be an integer"})
        # category mapping
        cat = row.get("categoryId")
        if cat is not None and not pd.isna(cat):
            valid_cats = {str(c.get("id")) for c in body.categories}
            if valid_cats and str(cat) not in valid_cats:
                errors.append({"row": int(idx) + 1, "field": "categoryId", "issue": f"Unknown category {cat}"})
    # duplicate names within file
    if "nameEn" in df.columns:
        seen = {}
        for idx, row in df.iterrows():
            name = str(row.get("nameEn", "")).strip().lower()
            if name in seen:
                errors.append({"row": int(idx) + 1, "field": "nameEn", "issue": f"Duplicate name within file (first at row {seen[name]})"})
            else:
                seen[name] = int(idx) + 1
    # duplicate SKUs within file
    if "sku" in df.columns:
        seen = {}
        for idx, row in df.iterrows():
            sku = str(row.get("sku", "")).strip()
            if sku and sku in seen:
                errors.append({"row": int(idx) + 1, "field": "sku", "issue": f"Duplicate SKU within file (first at row {seen[sku]})"})
            elif sku:
                seen[sku] = int(idx) + 1
    return evidence({"totalRows": len(df), "errorCount": len(errors), "errors": errors})


def _inspect_bytes(image_bytes: bytes):
    try:
        img = Image.open(io.BytesIO(image_bytes))
        img.load()
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid image: {exc}")
    width, height = img.size
    # blur detection via Laplacian variance
    gray = img.convert("L")
    lap = gray.filter(ImageFilter.FIND_EDGES)
    arr = np.asarray(lap, dtype=np.float64)
    variance = float(arr.var())
    blur_score = "sharp" if variance > 500 else ("soft" if variance > 100 else "blurry")
    # aspect ratio
    ratio = width / height if height else 0
    # dominant colors (simple quantize)
    q = img.convert("RGB").quantize(colors=5)
    palette = q.getpalette() or []
    colors = []
    for i in range(0, min(15, len(palette) - 2), 3):
        colors.append(f"#{palette[i]:02x}{palette[i+1]:02x}{palette[i+2]:02x}")
    phash = None
    if HAS_IMAGEHASH:
        try:
            phash = str(_imagehash.phash(img))
        except Exception:
            phash = None
    findings = []
    if width < 400 or height < 400:
        findings.append({"code": "LOW_RESOLUTION", "level": "medium", "message": f"Image is {width}x{height}; recommend at least 400x400"})
    if blur_score == "blurry":
        findings.append({"code": "BLURRY", "level": "medium", "message": "Image appears blurry"})
    if ratio > 3 or ratio < 0.33:
        findings.append({"code": "EXTREME_ASPECT", "level": "low", "message": f"Aspect ratio {ratio:.2f} is unusual"})
    return evidence({
        "width": width,
        "height": height,
        "aspectRatio": round(ratio, 3),
        "format": img.format,
        "mode": img.mode,
        "blurScore": blur_score,
        "laplacianVariance": round(variance, 2),
        "dominantColors": colors,
        "perceptualHash": phash,
        "findings": findings,
    })

@app.post("/inspect/image")
def inspect_image(
    body: ImageInspectRequest,
    x_admin_tools_token: str | None = Header(default=None),
):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    image_bytes = None
    if body.imageBase64:
        import base64
        image_bytes = base64.b64decode(body.imageBase64)
    elif body.imageUrl:
        try:
            resp = requests.get(body.imageUrl, timeout=15)
            resp.raise_for_status()
            image_bytes = resp.content
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Could not fetch image: {exc}")
    if not image_bytes:
        raise HTTPException(status_code=400, detail="No image provided")
    return _inspect_bytes(image_bytes)


@app.post("/inspect/image/upload")
async def inspect_image_upload(
    file: UploadFile = File(...),
    x_admin_tools_token: str | None = Header(default=None),
):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    image_bytes = await file.read()
    return _inspect_bytes(image_bytes)
