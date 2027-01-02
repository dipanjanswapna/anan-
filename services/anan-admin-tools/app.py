"""ANAN Internal Admin Tools Service.

This service supports the NestJS backend with analysis and inspection helpers.
It never touches the database directly: NestJS sends product data via
authenticated internal requests and stores the returned analysis results.
AI output is advisory only and never auto-approves or rejects a product.
"""
import hashlib
import hmac
import io
import json
import os
import queue as _queue
import re
import threading
import time
import uuid
from collections import deque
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

try:
    import cv2 as _cv2
    HAS_CV2 = True
except Exception:  # pragma: no cover
    HAS_CV2 = False

try:
    from sklearn.ensemble import IsolationForest as _IsolationForest
    HAS_SKLEARN = True
except Exception:  # pragma: no cover
    HAS_SKLEARN = False

try:
    import redis as _redis
    HAS_REDIS = True
except Exception:  # pragma: no cover
    HAS_REDIS = False

from engines import (address_normalize, courier_selection, customer_segments,
    delivery_eta, fraud_risk, notification_timing, promotion_combo,
    reconciliation_anomaly, search_rank, shop_health)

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


class ImageJobQueue:
    """In-process background worker for image processing.

    Admin requests submit a job and poll the status, so image download,
    OpenCV and vision-model calls never block the review UI.
    """

    backend = "memory"

    def __init__(self, max_jobs: int = 500, max_failures: int = 20):
        self._jobs: dict[str, dict[str, Any]] = {}
        self._payloads: dict[str, tuple[str, str | None, str | None]] = {}
        self._order: deque[str] = deque()
        self._failures: deque[dict[str, Any]] = deque(maxlen=max_failures)
        self._queue: _queue.Queue[str | None] = _queue.Queue()
        self._lock = threading.Lock()
        self._max_jobs = max_jobs
        self._thread = threading.Thread(target=self._worker, name="image-job-worker", daemon=True)
        self._thread.start()

    def submit(self, task: str, image_url: str | None, image_base64: str | None) -> dict[str, Any]:
        job_id = uuid.uuid4().hex
        job = {
            "jobId": job_id,
            "task": task,
            "status": "queued",
            "createdAt": now_iso(),
            "startedAt": None,
            "finishedAt": None,
            "error": None,
        }
        with self._lock:
            self._jobs[job_id] = job
            self._payloads[job_id] = (task, image_url, image_base64)
            self._order.append(job_id)
            while len(self._order) > self._max_jobs:
                oldest = self._order[0]
                if self._jobs.get(oldest, {}).get("status") in ("done", "failed"):
                    self._order.popleft()
                    self._jobs.pop(oldest, None)
                    self._payloads.pop(oldest, None)
                else:
                    break
        self._queue.put(job_id)
        return dict(job)

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return dict(job) if job else None

    def stats(self) -> dict[str, Any]:
        with self._lock:
            counts = {"queued": 0, "running": 0, "done": 0, "failed": 0}
            for job in self._jobs.values():
                status = job.get("status")
                if status in counts:
                    counts[status] += 1
            failures = list(self._failures)
            total = len(self._jobs)
        return {
            "queueDepth": counts["queued"],
            "counts": counts,
            "totalTracked": total,
            "workerAlive": self._thread.is_alive(),
            "recentFailures": failures,
            "maxRetainedJobs": self._max_jobs,
            "checkedAt": now_iso(),
        }

    def _worker(self) -> None:
        while True:
            job_id = self._queue.get()
            if job_id is None:
                return
            with self._lock:
                job = self._jobs.get(job_id)
                payload = self._payloads.pop(job_id, None)
            if job is None or payload is None:
                continue
            task, image_url, image_base64 = payload
            job["status"] = "running"
            job["startedAt"] = now_iso()
            try:
                job["result"] = _execute_job_task(task, image_url, image_base64)
                job["status"] = "done"
            except Exception as exc:  # noqa: BLE001 - job errors are reported to the caller
                detail = getattr(exc, "detail", None) or str(exc) or exc.__class__.__name__
                job["error"] = str(detail)[:300]
                job["status"] = "failed"
                self._failures.append({
                    "jobId": job_id,
                    "task": task,
                    "error": job["error"],
                    "failedAt": now_iso(),
                })
            finally:
                job["finishedAt"] = now_iso()


class RedisJobQueue:
    """Redis-backed job queue shared by every service instance.

    Jobs are pushed to a Redis list with LPUSH and claimed atomically with
    BRPOP, so several uvicorn workers or instances can process the same queue.
    Job state is stored per job id with a 24-hour expiry.
    """

    backend = "redis"

    def __init__(
        self,
        url: str | None = None,
        client: Any = None,
        job_ttl_seconds: int = 86400,
        recent_limit: int = 200,
        max_failures: int = 20,
    ):
        self._redis = client if client is not None else _redis.Redis.from_url(url or "", socket_connect_timeout=3, socket_timeout=5)
        self._ttl = job_ttl_seconds
        self._recent_limit = recent_limit
        self._max_failures = max_failures
        self._queue_key = "anan:tools:jobs:queue"
        self._recent_key = "anan:tools:jobs:recent"
        self._failures_key = "anan:tools:jobs:failures"
        self._job_prefix = "anan:tools:jobs:job:"
        self.available = False
        self.init_error = ""
        try:
            self._redis.ping()
            self.available = True
        except Exception as exc:  # noqa: BLE001 - keep the service up with memory fallback
            self.init_error = str(exc)[:200]
        self._thread: threading.Thread | None = None
        if self.available:
            self._thread = threading.Thread(target=self._worker, name="redis-image-job-worker", daemon=True)
            self._thread.start()

    def _job_key(self, job_id: str) -> str:
        return f"{self._job_prefix}{job_id}"

    def _decode(self, value: Any) -> Any:
        return value.decode() if isinstance(value, bytes) else value

    def submit(self, task: str, image_url: str | None, image_base64: str | None) -> dict[str, Any]:
        job_id = uuid.uuid4().hex
        job = {
            "jobId": job_id,
            "task": task,
            "status": "queued",
            "createdAt": now_iso(),
            "startedAt": None,
            "finishedAt": None,
            "error": None,
        }
        stored = {**job, "_payload": {"task": task, "imageUrl": image_url, "imageBase64": image_base64}}
        pipe = self._redis.pipeline()
        pipe.set(self._job_key(job_id), json.dumps(stored), ex=self._ttl)
        pipe.lpush(self._recent_key, job_id)
        pipe.ltrim(self._recent_key, 0, self._recent_limit - 1)
        pipe.lpush(self._queue_key, job_id)
        pipe.execute()
        return job

    def get(self, job_id: str) -> dict[str, Any] | None:
        try:
            raw = self._redis.get(self._job_key(job_id))
        except Exception:  # noqa: BLE001 - report as missing when the store is down
            return None
        if not raw:
            return None
        stored = json.loads(self._decode(raw))
        stored.pop("_payload", None)
        return stored

    def stats(self) -> dict[str, Any]:
        base = {
            "backend": self.backend,
            "workerAlive": bool(self._thread and self._thread.is_alive()),
            "maxRetainedJobs": self._recent_limit,
            "checkedAt": now_iso(),
        }
        try:
            queue_depth = int(self._redis.llen(self._queue_key))
            recent_ids = [self._decode(value) for value in self._redis.lrange(self._recent_key, 0, self._recent_limit - 1)]
            counts = {"queued": 0, "running": 0, "done": 0, "failed": 0}
            if recent_ids:
                pipe = self._redis.pipeline()
                for job_id in recent_ids:
                    pipe.get(self._job_key(job_id))
                for raw in pipe.execute():
                    if not raw:
                        continue
                    status = json.loads(self._decode(raw)).get("status")
                    if status in counts:
                        counts[status] += 1
            failures = []
            for raw in self._redis.lrange(self._failures_key, 0, self._max_failures - 1):
                try:
                    failures.append(json.loads(self._decode(raw)))
                except Exception:  # noqa: BLE001 - skip a corrupt failure entry
                    continue
        except Exception as exc:  # noqa: BLE001 - surface store trouble in health
            return {**base, "available": False, "error": str(exc)[:200]}
        return {
            **base,
            "available": True,
            "queueDepth": queue_depth,
            "counts": counts,
            "totalTracked": len(recent_ids),
            "recentFailures": failures,
        }

    def _worker(self) -> None:
        while True:
            try:
                popped = self._redis.brpop(self._queue_key, timeout=5)
            except Exception:  # noqa: BLE001 - retry after a short pause
                time.sleep(1)
                continue
            if not popped:
                continue
            job_id = self._decode(popped[1])
            key = self._job_key(job_id)
            try:
                raw = self._redis.get(key)
            except Exception:  # noqa: BLE001 - store hiccup; try the next job
                continue
            if not raw:
                continue
            stored = json.loads(self._decode(raw))
            payload = stored.pop("_payload", None) or {}
            task = payload.get("task") or stored.get("task") or "inspect"
            stored["status"] = "running"
            stored["startedAt"] = now_iso()
            self._save(key, stored)
            try:
                stored["result"] = _execute_job_task(task, payload.get("imageUrl"), payload.get("imageBase64"))
                stored["status"] = "done"
            except Exception as exc:  # noqa: BLE001 - job errors go to the caller
                detail = getattr(exc, "detail", None) or str(exc) or exc.__class__.__name__
                stored["error"] = str(detail)[:300]
                stored["status"] = "failed"
                self._record_failure({"jobId": job_id, "task": task, "error": stored["error"], "failedAt": now_iso()})
            finally:
                stored["finishedAt"] = now_iso()
                self._save(key, stored)

    def _save(self, key: str, stored: dict[str, Any]) -> None:
        try:
            self._redis.set(key, json.dumps(stored), ex=self._ttl)
        except Exception:  # noqa: BLE001 - worker keeps running
            pass

    def _record_failure(self, entry: dict[str, Any]) -> None:
        try:
            self._redis.lpush(self._failures_key, json.dumps(entry))
            self._redis.ltrim(self._failures_key, 0, self._max_failures - 1)
        except Exception:  # noqa: BLE001
            pass


def _execute_job_task(task: str, image_url: str | None, image_base64: str | None) -> dict[str, Any]:
    if task == "inspect":
        return _inspect_bytes(_fetch_image_bytes(image_url, image_base64))
    return _moderate_image_result(image_url, image_base64)


def create_job_queue() -> Any:
    redis_url = os.environ.get("ANAN_REDIS_URL") or os.environ.get("REDIS_URL") or ""
    if redis_url and HAS_REDIS:
        queue = RedisJobQueue(redis_url)
        if queue.available:
            return queue
    return ImageJobQueue()


IMAGE_JOBS = create_job_queue()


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
    priceHistory: list[int] = Field(default_factory=list)


class SeoRequest(BaseModel):
    product: ProductIn


class BulkImportRequest(BaseModel):
    rows: list[dict[str, Any]]
    categories: list[dict[str, Any]] = Field(default_factory=list)


class ImageInspectRequest(BaseModel):
    imageUrl: str | None = None
    imageBase64: str | None = None


class ImageModerateRequest(BaseModel):
    imageUrl: str | None = None
    imageBase64: str | None = None


class InventoryRequest(BaseModel):
    product: ProductIn
    stockHistory: list[int] = Field(default_factory=list)


class SellerListingRequest(BaseModel):
    product: ProductIn
    sellerHistory: list[dict[str, Any]] = Field(default_factory=list)
    salesData: dict[str, Any] = Field(default_factory=dict)


class RecommendationRequest(BaseModel):
    product: ProductIn
    candidates: list[ProductIn] = Field(default_factory=list)


class ReviewIntelligenceRequest(BaseModel):
    products: list[dict[str, Any]] = Field(default_factory=list)


class ImageJobRequest(BaseModel):
    task: Literal["inspect", "moderate"] = "inspect"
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


def _image_phashes(product: ProductIn) -> set[str]:
    hashes = set()
    if not HAS_IMAGEHASH:
        return hashes
    for img in (product.images or []):
        url = img.get("url") or img.get("imageUrl")
        b64 = img.get("imageBase64")
        data = None
        if b64:
            import base64
            try:
                data = base64.b64decode(b64)
            except Exception:
                data = None
        elif url:
            try:
                resp = requests.get(url, timeout=10)
                if resp.ok:
                    data = resp.content
            except Exception:
                data = None
        if data:
            try:
                im = Image.open(io.BytesIO(data))
                hashes.add(str(_imagehash.phash(im)))
            except Exception:
                pass
    return hashes


def inventory_anomalies(product: ProductIn, stock_history: list[int] | None = None) -> dict[str, Any]:
    stock_history = stock_history or []
    findings = []
    # negative stock
    if product.stockOnHand < 0:
        findings.append({"code": "NEGATIVE_STOCK", "level": "high", "message": f"Parent stock is negative ({product.stockOnHand})"})
    for v in product.variants:
        if (v.get("stockOnHand") or 0) < 0:
            findings.append({"code": "NEGATIVE_VARIANT_STOCK", "level": "high", "message": f"Variant {v.get('sku') or v.get('size')} has negative stock"})
    # variant stock mismatch vs parent
    if product.variants:
        variant_total = sum((v.get("stockOnHand") or 0) for v in product.variants)
        if variant_total != product.stockOnHand:
            findings.append({"code": "VARIANT_STOCK_MISMATCH", "level": "medium", "message": f"Sum of variant stock ({variant_total}) differs from parent stock ({product.stockOnHand})"})
    # low stock prediction
    if 0 <= product.stockOnHand <= 5:
        findings.append({"code": "LOW_STOCK", "level": "low", "message": f"Stock is low ({product.stockOnHand} units)"})
    for v in product.variants:
        if 0 <= (v.get("stockOnHand") or 0) <= 2:
            findings.append({"code": "LOW_VARIANT_STOCK", "level": "low", "message": f"Variant {v.get('sku') or v.get('size')} is nearly out of stock"})
    # unusual stock changes from history
    if len(stock_history) >= 2:
        diffs = [stock_history[i] - stock_history[i-1] for i in range(1, len(stock_history))]
        if any(abs(d) > max(1, stock_history[-1] * 0.5) for d in diffs):
            findings.append({"code": "UNUSUAL_STOCK_CHANGE", "level": "medium", "message": "A recent stock change was unusually large"})
    # low stock prediction: if declining trend
    if len(stock_history) >= 3:
        if stock_history[-1] < stock_history[0] and stock_history[-1] <= 10:
            findings.append({"code": "LOW_STOCK_PREDICTION", "level": "low", "message": "Stock is trending down and may run out soon"})
    # reconciliation suggestion
    reconciliation = None
    if product.variants:
        reconciliation = {"parentStock": product.stockOnHand, "variantTotal": sum((v.get("stockOnHand") or 0) for v in product.variants)}
    return {"findings": findings, "reconciliation": reconciliation, "variantCount": len(product.variants)}


def seller_listing_analysis(product: ProductIn, history: list[dict[str, Any]], sales_data: dict[str, Any] | None = None) -> dict[str, Any]:
    sales_data = sales_data or {}
    q = completeness_score(product)
    risks = risk_flags(product)
    # repeated rejection patterns from history
    rejection_reasons = []
    for h in history:
        if (h.get("action") or "").upper() in ("REJECT", "REQUEST_CHANGES"):
            note = h.get("notes") or h.get("summary") or ""
            if note:
                rejection_reasons.append(note)
    # missing info trends
    missing = [i for i in q["issues"]]
    # policy compliance indicators
    compliance = []
    if not product.images or not any(i.get("isPrimary") for i in product.images):
        compliance.append("Missing default image")
    if not product.weightGrams or not (product.lengthMm and product.widthMm and product.heightMm):
        compliance.append("Incomplete shipping dimensions")
    if product.seoTitle and len(product.seoTitle) > 70:
        compliance.append("SEO title too long")
    # seller product performance (best-effort from salesData)
    performance = None
    if sales_data:
        views = sales_data.get("views")
        sales = sales_data.get("sales")
        if views and sales is not None:
            conv = (sales / views * 100) if views else 0
            performance = {"views": views, "sales": sales, "conversionRate": round(conv, 2)}
    result = {
        "qualityScore": q["score"],
        "riskCount": len(risks),
        "missingInformation": missing,
        "rejectionHistory": rejection_reasons,
        "repeatedRejectionCount": len(rejection_reasons),
        "policyComplianceIssues": compliance,
        "listingQuality": "good" if q["score"] >= 70 and not risks else ("needs_work" if q["score"] >= 40 else "poor"),
    }
    if performance:
        result["performance"] = performance
    return result


def recommendation_analysis(product: ProductIn, candidates: list[ProductIn]) -> dict[str, Any]:
    similar = []
    for c in candidates:
        if c.id == product.id:
            continue
        name_sim = name_similarity(product.nameEn, c.nameEn)
        desc_sim = name_similarity(product.descriptionEn or "", c.descriptionEn or "")
        combined = (name_sim * 0.6) + (desc_sim * 0.4)
        if combined >= 0.35:
            similar.append({
                "candidateId": c.id,
                "name": c.nameEn,
                "similarity": round(combined, 3),
                "nameSimilarity": round(name_sim, 3),
                "descriptionSimilarity": round(desc_sim, 3),
            })
    similar.sort(key=lambda x: x["similarity"], reverse=True)
    # tag suggestions: words from name not already in tags
    words = re.findall(r"[A-Za-z]{4,}", (product.nameEn or "") + " " + (product.descriptionEn or ""))
    existing = set(t.lower() for t in product.tags)
    suggested = []
    for w in words:
        lw = w.lower()
        if lw not in existing and lw not in suggested:
            suggested.append(lw)
        if len(suggested) >= 8:
            break
    # category-based: same category candidates
    same_cat = [c.id for c in candidates if c.category and product.category and c.category.get("id") == product.category.get("id") and c.id != product.id]
    return {
        "similarProducts": similar[:10],
        "suggestedTags": suggested,
        "sameCategoryCandidateIds": same_cat,
        "totalCandidates": len(candidates),
    }


def review_intelligence(products: list[dict[str, Any]]) -> dict[str, Any]:
    counts: dict[str, int] = {}
    reviewed_times = []
    rejection_reasons: dict[str, int] = {}
    reviewer_workload: dict[str, int] = {}
    reviewer_reviewed: dict[str, int] = {}
    for p in products:
        st = p.get("status") or "UNKNOWN"
        counts[st] = counts.get(st, 0) + 1
        if p.get("assignedReviewerId") and not p.get("reviewedAt"):
            reviewer_workload[p["assignedReviewerId"]] = reviewer_workload.get(p["assignedReviewerId"], 0) + 1
        if p.get("reviewedAt") and p.get("createdAt"):
            try:
                from datetime import datetime
                created = datetime.fromisoformat(p["createdAt"].replace("Z", "+00:00"))
                reviewed = datetime.fromisoformat(p["reviewedAt"].replace("Z", "+00:00"))
                ms = (reviewed - created).total_seconds() / 3600
                if ms >= 0:
                    reviewed_times.append(ms)
            except Exception:
                pass
            rid = p.get("reviewedByUserId")
            if rid:
                reviewer_reviewed[rid] = reviewer_reviewed.get(rid, 0) + 1
        notes = p.get("reviewNotes") or ""
        if notes and (p.get("status") in ("REJECTED", "CHANGES_REQUESTED")):
            rejection_reasons[notes[:80]] = rejection_reasons.get(notes[:80], 0) + 1
    avg_hours = (sum(reviewed_times) / len(reviewed_times)) if reviewed_times else None
    pending = counts.get("PENDING_APPROVAL", 0)
    alerts = []
    if pending > 10:
        alerts.append(f"{pending} products pending review")
    return {
        "byStatus": counts,
        "total": len(products),
        "pendingReviewCount": pending,
        "avgApprovalTimeHours": round(avg_hours, 2) if avg_hours is not None else None,
        "reviewerWorkload": [{"reviewerUserId": k, "pendingCount": v} for k, v in reviewer_workload.items()],
        "reviewerPerformance": [{"reviewerUserId": k, "reviewedCount": v} for k, v in reviewer_reviewed.items()],
        "commonRejectionReasons": [{"reason": k, "count": v} for k, v in sorted(rejection_reasons.items(), key=lambda x: -x[1])[:10]],
        "alerts": alerts,
    }


# ---------- Endpoints ----------

@app.get("/health/live")
def live():
    """Public liveness probe for the hosting platform. It carries no product data."""
    return {"status": "ok", "version": SERVICE_VERSION, "queueBackend": getattr(IMAGE_JOBS, "backend", "memory")}


@app.get("/health/ready")
def ready(x_admin_tools_token: str | None = Header(default=None)):
    if not TOKEN:
        raise HTTPException(status_code=503, detail="Tool service not configured")
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return {"status": "ready", "version": SERVICE_VERSION, "queueBackend": getattr(IMAGE_JOBS, "backend", "memory")}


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
    target_hashes = _image_phashes(target)
    matches = []
    for c in body.candidates:
        score = name_similarity(target.nameEn, c.nameEn)
        sku_overlap = bool(set(v.get("sku") for v in target.variants if v.get("sku")) & set(v.get("sku") for v in c.variants if v.get("sku")))
        barcode_overlap = bool(set(v.get("barcode") for v in target.variants if v.get("barcode")) & set(v.get("barcode") for v in c.variants if v.get("barcode")))
        desc_sim = name_similarity(target.descriptionEn or "", c.descriptionEn or "")
        c_hashes = _image_phashes(c)
        image_overlap = bool(target_hashes & c_hashes) if target_hashes and c_hashes else False
        image_similarity = None
        if target_hashes and c_hashes:
            # hamming distance between first hashes
            try:
                h1 = list(target_hashes)[0]
                h2 = list(c_hashes)[0]
                image_similarity = round(1 - (sum(ch1 != ch2 for ch1, ch2 in zip(h1, h2)) / max(len(h1), 1)), 3)
            except Exception:
                image_similarity = None
        combined = max(score, desc_sim)
        if combined >= 0.75 or sku_overlap or barcode_overlap or image_overlap:
            matches.append({
                "candidateId": c.id,
                "nameSimilarity": round(score, 3),
                "descriptionSimilarity": round(desc_sim, 3),
                "skuOverlap": sku_overlap,
                "barcodeOverlap": barcode_overlap,
                "imageOverlap": image_overlap,
                "imageSimilarity": image_similarity,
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
    # scikit-learn anomaly detection on variant prices
    if HAS_SKLEARN and len(variant_prices) >= 4:
        try:
            arr = np.array(variant_prices, dtype=float).reshape(-1, 1)
            model = _IsolationForest(contamination=0.25, random_state=42)
            preds = model.fit_predict(arr)
            outliers = [variant_prices[i] for i in range(len(variant_prices)) if preds[i] == -1]
            if outliers:
                findings.append({"code": "PRICE_OUTLIER", "level": "medium", "message": f"Anomalous variant price(s) detected: {outliers}"})
        except Exception:
            pass
    # cost above price
    if p.costPricePaisa is not None and p.costPricePaisa > p.pricePaisa:
        findings.append({"code": "COST_ABOVE_PRICE", "level": "high", "message": "Cost price exceeds selling price (negative margin)"})
    # zero price
    if p.pricePaisa <= 0:
        findings.append({"code": "ZERO_PRICE", "level": "high", "message": "Selling price must be positive"})
    # price change alerts from history
    history = body.priceHistory
    if len(history) >= 2:
        last = history[-1]
        prev = history[-2]
        if prev and last and abs(last - prev) / max(prev, 1) > 0.5:
            findings.append({"code": "PRICE_CHANGE_ALERT", "level": "medium", "message": f"Price changed by more than 50% (from {prev} to {last})"})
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
    # keyword analysis: extract candidate keywords from name/description/tags
    text = " ".join([p.nameEn or "", p.descriptionEn or "", " ".join(p.tags or [])])
    words = re.findall(r"[A-Za-z]{4,}", text.lower())
    freq: dict[str, int] = {}
    for w in words:
        freq[w] = freq.get(w, 0) + 1
    top_keywords = sorted(freq.items(), key=lambda x: -x[1])[:8]
    keyword_list = [k for k, _ in top_keywords]
    # check if top keywords appear in seo title/description
    missing_kw = []
    title_l = (p.seoTitle or "").lower()
    desc_l = (p.seoDescription or "").lower()
    for kw in keyword_list[:5]:
        if kw not in title_l and kw not in desc_l:
            missing_kw.append(kw)
    if missing_kw:
        findings.append({"field": "keywords", "issue": f"Top keywords not in SEO metadata: {', '.join(missing_kw)}"})
    return evidence({"findings": findings, "checkedFields": ["seoTitle", "seoDescription", "slug", "images.altText", "keywords"], "keywords": keyword_list})


@app.post("/analyze/inventory")
def analyze_inventory(body: InventoryRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return evidence({"inventory": inventory_anomalies(body.product, body.stockHistory)})


@app.post("/analyze/seller-listing")
def analyze_seller_listing(body: SellerListingRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return evidence({"sellerListing": seller_listing_analysis(body.product, body.sellerHistory, body.salesData)})


@app.post("/analyze/recommendations")
def analyze_recommendations(body: RecommendationRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return evidence({"recommendations": recommendation_analysis(body.product, body.candidates)})


@app.post("/analyze/review-intelligence")
def analyze_review_intelligence(body: ReviewIntelligenceRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return evidence({"reviewIntelligence": review_intelligence(body.products)})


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
    if HAS_CV2:
        g = np.asarray(gray, dtype=np.uint8)
        lap_arr = _cv2.Laplacian(g, _cv2.CV_64F)
        variance = float(lap_arr.var())
    else:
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
    return _inspect_bytes(_fetch_image_bytes(body.imageUrl, body.imageBase64))


@app.post("/inspect/image/upload")
async def inspect_image_upload(
    file: UploadFile = File(...),
    x_admin_tools_token: str | None = Header(default=None),
):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    image_bytes = await file.read()
    return _inspect_bytes(image_bytes)


CF_API_TOKEN = os.environ.get("ANAN_CLOUDFLARE_API_TOKEN", "")
CF_ACCOUNT_ID = os.environ.get("ANAN_CLOUDFLARE_ACCOUNT_ID", "")
VISION_PROVIDER = (os.environ.get("ANAN_VISION_PROVIDER") or ("cloudflare" if CF_API_TOKEN and CF_ACCOUNT_ID else "openai")).lower()
VISION_API_URL = os.environ.get("ANAN_VISION_API_URL", "https://api.openai.com/v1/chat/completions")
VISION_API_KEY = os.environ.get("ANAN_VISION_API_KEY") or os.environ.get("OPENAI_API_KEY") or ""
VISION_MODEL = os.environ.get("ANAN_VISION_MODEL") or (
    "@cf/qwen/qwen3.8-27b" if VISION_PROVIDER == "cloudflare" else "gpt-4o-mini"
)


def vision_configured() -> bool:
    if VISION_PROVIDER == "cloudflare":
        return bool(CF_ACCOUNT_ID and CF_API_TOKEN)
    return bool(VISION_API_KEY)


@app.post("/moderate/image")
def moderate_image(body: ImageModerateRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return _moderate_image_result(body.imageUrl, body.imageBase64)


@app.post("/jobs/image", status_code=202)
def submit_image_job(body: ImageJobRequest, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    if not body.imageUrl and not body.imageBase64:
        raise HTTPException(status_code=400, detail="No image provided")
    if body.task == "moderate" and not vision_configured():
        raise HTTPException(status_code=503, detail="Vision model not configured")
    job = IMAGE_JOBS.submit(body.task, body.imageUrl, body.imageBase64)
    return {
        "jobId": job["jobId"],
        "task": job["task"],
        "status": job["status"],
        "createdAt": job["createdAt"],
        "serviceVersion": SERVICE_VERSION,
        "modelVersion": MODEL_VERSION,
    }


@app.get("/jobs/stats")
def image_job_stats(x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    return evidence({"jobs": IMAGE_JOBS.stats()})


@app.get("/jobs/{job_id}")
def image_job_status(job_id: str, x_admin_tools_token: str | None = Header(default=None)):
    if not authorized(x_admin_tools_token):
        raise HTTPException(status_code=401, detail="Unauthorized")
    job = IMAGE_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return evidence({"job": job})


def _fetch_image_bytes(image_url: str | None, image_base64: str | None) -> bytes:
    if image_base64:
        import base64
        try:
            return base64.b64decode(image_base64)
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Invalid base64 image: {exc}")
    if image_url:
        try:
            resp = requests.get(image_url, timeout=15)
            resp.raise_for_status()
            return resp.content
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Could not fetch image: {exc}")
    raise HTTPException(status_code=400, detail="No image provided")


MODERATION_PROMPT = (
    "You are an image moderation assistant for an e-commerce catalogue. "
    "Inspect this product image for policy violations (nudity, violence, hate, spam, misleading). "
    "Reply with JSON only: {\"safe\": true or false, \"issues\": [short strings], \"confidence\": 0-1}. "
    "Advisory only; never decide approval."
)


def _parse_moderation_text(text: str) -> dict[str, Any]:
    parsed = {"safe": True, "issues": [], "confidence": None, "raw": text}
    try:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1:
            obj = json.loads(text[start : end + 1])
            parsed["safe"] = bool(obj.get("safe", True))
            parsed["issues"] = obj.get("issues") or []
            parsed["confidence"] = obj.get("confidence")
    except Exception:
        pass
    return parsed


def _image_data_url(image_url: str | None, image_b64: str | None) -> str:
    if image_b64:
        return f"data:image/jpeg;base64,{image_b64}"
    if not image_url:
        raise HTTPException(status_code=400, detail="No image provided")
    import base64
    try:
        resp = requests.get(image_url, timeout=15)
        resp.raise_for_status()
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not fetch image: {exc}")
    content_type = (resp.headers.get("content-type") or "image/jpeg").split(";")[0]
    return f"data:{content_type};base64,{base64.b64encode(resp.content).decode()}"


def _cloudflare_vision_text(image_url: str | None, image_b64: str | None) -> str:
    data_url = _image_data_url(image_url, image_b64)
    url = f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/run/{VISION_MODEL}"
    payload: dict[str, Any] = {
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": MODERATION_PROMPT},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            }
        ],
        "max_tokens": 300,
    }
    if VISION_MODEL.startswith("@cf/qwen/"):
        payload["chat_template_kwargs"] = {"enable_thinking": False}
    try:
        resp = requests.post(url, headers={"Authorization": f"Bearer {CF_API_TOKEN}", "Content-Type": "application/json"}, json=payload, timeout=60)
        resp.raise_for_status()
        data = resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Vision model call failed: {exc}")
    result = data.get("result") or {}
    if isinstance(result, dict):
        if isinstance(result.get("response"), str):
            return result["response"]
        choices = result.get("choices")
        if isinstance(choices, list) and choices:
            message = choices[0].get("message") or {}
            if isinstance(message.get("content"), str):
                return message["content"]
    raise HTTPException(status_code=502, detail="Vision model returned an unexpected response")


def _openai_vision_text(image_url: str | None, image_b64: str | None) -> str:
    if not image_url and not image_b64:
        raise HTTPException(status_code=400, detail="No image provided")
    if image_b64:
        content_image = {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}}
    else:
        content_image = {"type": "image_url", "image_url": {"url": image_url}}
    payload = {
        "model": VISION_MODEL,
        "messages": [
            {"role": "system", "content": MODERATION_PROMPT},
            {"role": "user", "content": [{"type": "text", "text": "Inspect this product image."}, content_image]},
        ],
        "max_tokens": 200,
    }
    try:
        resp = requests.post(VISION_API_URL, headers={"Authorization": f"Bearer {VISION_API_KEY}", "Content-Type": "application/json"}, json=payload, timeout=30)
        resp.raise_for_status()
        data = resp.json()
        return data["choices"][0]["message"]["content"]
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Vision model call failed: {exc}")


def _moderate_image_result(image_url: str | None, image_b64: str | None) -> dict[str, Any]:
    if not vision_configured():
        raise HTTPException(status_code=503, detail="Vision model not configured")
    if not image_url and not image_b64:
        raise HTTPException(status_code=400, detail="No image provided")
    if VISION_PROVIDER == "cloudflare":
        text = _cloudflare_vision_text(image_url, image_b64)
    else:
        text = _openai_vision_text(image_url, image_b64)
    return evidence({"moderation": _parse_moderation_text(text), "provider": VISION_PROVIDER, "visionModel": VISION_MODEL})


# --- Rule-based engines (labelled rule-based, advisory, explainable) ---
class EngineRequest(BaseModel):
    payload: dict[str, Any] = {}
    config: dict[str, Any] | None = None

def _engine(name: str, fn, req: EngineRequest, x_anan_token: str | None):
    if not authorized(x_anan_token):
        raise HTTPException(status_code=401, detail="unauthorized")
    if os.environ.get(f"ENGINE_{name.upper()}_ENABLED", "true") == "false":
        return evidence({"engine": name, "enabled": False, "label": "rule-based"})
    return evidence({"engine": name, "enabled": True, "label": "rule-based",
                     "result": fn(req.payload, req.config)})

@app.get("/engines/status")
def engines_status(x_anan_token: str | None = Header(default=None)):
    if not authorized(x_anan_token):
        raise HTTPException(status_code=401, detail="unauthorized")
    names = ["search-rank","fraud-risk","delivery-eta","courier-selection","address-normalize",
             "promotion-combo","shop-health","reconciliation-anomaly","customer-segments","notification-timing"]
    return evidence({"engines": [{"name": n, "label": "rule-based",
        "enabled": os.environ.get(f"ENGINE_{n.upper().replace('-','_')}_ENABLED", "true") != "false"} for n in names]})

@app.post("/engines/search-rank")
def e_search(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("search-rank", lambda p, c: search_rank(p.get("query",""), p.get("items",[]), c), req, x_anan_token)
@app.post("/engines/fraud-risk")
def e_fraud(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("fraud-risk", lambda p, c: fraud_risk(p, c), req, x_anan_token)
@app.post("/engines/delivery-eta")
def e_eta(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("delivery-eta", lambda p, c: delivery_eta(p.get("historyDays",[]), p.get("zone","")), req, x_anan_token)
@app.post("/engines/courier-selection")
def e_courier(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("courier-selection", lambda p, c: courier_selection(p.get("parcel",{}), p.get("couriers",[]), c), req, x_anan_token)
@app.post("/engines/address-normalize")
def e_addr(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("address-normalize", lambda p, c: address_normalize(p), req, x_anan_token)
@app.post("/engines/promotion-combo")
def e_promo(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("promotion-combo", lambda p, c: promotion_combo(p.get("cartPaisa",0), p.get("options",[]), p.get("sellerBudgetPaisa",0)), req, x_anan_token)
@app.post("/engines/shop-health")
def e_health(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("shop-health", lambda p, c: shop_health(p), req, x_anan_token)
@app.post("/engines/reconciliation-anomaly")
def e_recon(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("reconciliation-anomaly", lambda p, c: reconciliation_anomaly(p), req, x_anan_token)
@app.post("/engines/customer-segments")
def e_seg(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("customer-segments", lambda p, c: customer_segments(p.get("customers",[])), req, x_anan_token)
@app.post("/engines/notification-timing")
def e_notif(req: EngineRequest, x_anan_token: str | None = Header(default=None)):
    return _engine("notification-timing", lambda p, c: notification_timing(p.get("user",{}), p.get("nowHour",12)), req, x_anan_token)
