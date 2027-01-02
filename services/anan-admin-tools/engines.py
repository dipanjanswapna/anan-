"""ANAN rule-based engines (honestly labelled: rule-based, not ML/AI).

Pure functions over real data supplied by NestJS; explainable scores with
reasons; admin-tunable weights via `config`; cold-start fallbacks stated.
No database access, no auto-ban/auto-approve: outputs are advisory queues.
"""
from __future__ import annotations
import math, re, statistics
from difflib import SequenceMatcher

SYNONYMS = {
    "জুতা": ["shoe", "shoes", "sneaker"], "shoe": ["জুতা", "sneaker"],
    "জামা": ["shirt", "dress", "kurti"], "shirt": ["জামা"],
    "মোবাইল": ["mobile", "phone"], "phone": ["মোবাইল", "mobile"],
    "ব্যাগ": ["bag"], "bag": ["ব্যাগ"], "ঘড়ি": ["watch"], "watch": ["ঘড়ি"],
    "চাল": ["rice"], "rice": ["চাল"], "তেল": ["oil"], "oil": ["তেল"],
}

def _tokens(text: str) -> list[str]:
    return re.findall(r"[\w\u0980-\u09FF]+", (text or "").lower())

def search_rank(query: str, items: list[dict], config: dict | None = None) -> list[dict]:
    """BN/EN synonym + typo-tolerant relevance, blended with shop signals."""
    cfg = {"relevance": 0.7, "rating": 0.15, "active": 0.15, **(config or {})}
    q = _tokens(query)
    expanded = set(q)
    for t in q: expanded.update(SYNONYMS.get(t, []))
    out = []
    for it in items:
        title_tokens = _tokens(f"{it.get('title','')} {it.get('titleBn','')} {it.get('category','')}")
        score, reasons = 0.0, []
        for t in expanded:
            if t in title_tokens: score += 1.0; reasons.append(f"exact:{t}")
            else:
                best = max((SequenceMatcher(None, t, x).ratio() for x in title_tokens), default=0)
                if best >= 0.8: score += best * 0.7; reasons.append(f"typo-match:{t}~{best:.2f}")
        relevance = score / max(1, len(q))
        rating = min(1.0, (it.get("rating") or 0) / 5)
        active = 1.0 if it.get("shopActive") else 0.0
        total = cfg["relevance"] * relevance + cfg["rating"] * rating + cfg["active"] * active
        out.append({"id": it.get("id"), "score": round(total, 4), "reasons": reasons,
                    "coldStart": rating == 0 and not it.get("shopActive")})
    return sorted(out, key=lambda r: -r["score"])

def fraud_risk(signals: dict, config: dict | None = None) -> dict:
    """COD/fake-order/coupon abuse risk. Advisory only — never auto-ban."""
    cfg = {"threshold": 60, **(config or {})}
    weights = {"codRefusals": 15, "cancelledOrders": 8, "sharedPhoneAccounts": 12,
               "sharedDeviceAccounts": 10, "couponRedemptions24h": 6,
               "reviewSpamFlags": 10, "addressIncomplete": 10, "newAccountHighValueCod": 20}
    score, reasons = 0, []
    for k, w in weights.items():
        v = signals.get(k, 0)
        if isinstance(v, bool): v = int(v)
        if v: score += min(40, w * v); reasons.append(f"{k}={v} (+{min(40, w*v)})")
    return {"score": min(100, score), "flagged": score >= cfg["threshold"],
            "reasons": reasons, "action": "admin-review-queue" if score >= cfg["threshold"] else "none",
            "label": "rule-based"}

def delivery_eta(history_days: list[float], zone: str = "") -> dict:
    """Historical courier zone times; cold-start fallback stated."""
    if len(history_days) >= 5:
        return {"etaDays": round(statistics.median(history_days), 1),
                "p90Days": round(sorted(history_days)[int(0.9 * (len(history_days) - 1))], 1),
                "basis": f"{len(history_days)} historical deliveries in {zone or 'zone'}", "coldStart": False}
    return {"etaDays": 3.0, "p90Days": 5.0, "basis": "cold-start default (insufficient history)", "coldStart": True}

def courier_selection(parcel: dict, couriers: list[dict], config: dict | None = None) -> dict:
    cfg = {"success": 0.4, "cost": 0.25, "eta": 0.2, "codRemit": 0.15, **(config or {})}
    scored = []
    for c in couriers:
        if not c.get("enabled", True) or c.get("killSwitch"):
            scored.append({"courier": c.get("name"), "excluded": "disabled/kill-switch"}); continue
        if parcel.get("zone") not in (c.get("zones") or [parcel.get("zone")]):
            scored.append({"courier": c.get("name"), "excluded": "zone not served"}); continue
        cost_score = 1 / (1 + (c.get("costPaisa") or 0) / 10000)
        eta_score = 1 / (1 + (c.get("etaDays") or 3))
        score = (cfg["success"] * (c.get("successRate") or 0.5) + cfg["cost"] * cost_score
                 + cfg["eta"] * eta_score + cfg["codRemit"] * (c.get("codRemitRate") or 0.5))
        if c.get("sellerPreferred"): score += 0.05
        scored.append({"courier": c.get("name"), "score": round(score, 4),
                       "reasons": [f"success={c.get('successRate')}", f"costPaisa={c.get('costPaisa')}", f"etaDays={c.get('etaDays')}"]})
    ranked = sorted([s for s in scored if "score" in s], key=lambda s: -s["score"])
    return {"selected": ranked[0]["courier"] if ranked else None, "ranked": scored,
            "fallback": None if ranked else "manual booking queue (no eligible courier)"}

POSTCODE_ZONES = {"12": "Dhaka", "13": "Dhaka", "10": "Dhaka", "40": "Chattogram",
                  "41": "Chattogram", "90": "Khulna", "60": "Rajshahi", "31": "Sylhet",
                  "22": "Barishal", "35": "Cumilla", "54": "Rangpur", "22": "Barishal"}
def address_normalize(address: dict) -> dict:
    postcode = str(address.get("postcode") or "").strip()
    issues = []
    if not re.fullmatch(r"\d{4}", postcode): issues.append("postcode must be 4 digits")
    for f in ("division", "district", "upazila", "line"):
        if not str(address.get(f) or "").strip(): issues.append(f"missing {f}")
    phone = re.sub(r"\D", "", str(address.get("phone") or ""))
    if phone and not re.fullmatch(r"(?:880)?01[3-9]\d{8}", phone): issues.append("phone not a valid BD mobile")
    return {"zone": POSTCODE_ZONES.get(postcode[:2], "outside-Dhaka" if postcode else None),
            "complete": not issues, "issues": issues}

def promotion_combo(cart_paisa: int, options: list[dict], seller_budget_paisa: int) -> dict:
    """Best seller-funded combo within budget (coupon/points/free-delivery)."""
    best, best_save = [], 0
    n = len(options)
    for mask in range(1 << min(n, 16)):
        chosen = [options[i] for i in range(min(n, 16)) if mask & (1 << i)]
        kinds = [c["kind"] for c in chosen]
        if len(kinds) != len(set(kinds)): continue  # one per kind, no stacking same kind
        save = sum(c["savingPaisa"] for c in chosen)
        if save <= seller_budget_paisa and save <= cart_paisa and save > best_save:
            best, best_save = chosen, save
    return {"chosen": best, "totalSavingPaisa": best_save,
            "note": "seller-borne within budget; admin commission only"}

def shop_health(metrics: dict) -> dict:
    parts = {
        "dispatch": max(0.0, 1 - (metrics.get("avgDispatchHours") or 24) / 72),
        "cancel": 1 - min(1.0, metrics.get("cancelRate") or 0),
        "return": 1 - min(1.0, metrics.get("returnRate") or 0),
        "rating": min(1.0, (metrics.get("rating") or 0) / 5),
        "response": max(0.0, 1 - (metrics.get("avgResponseHours") or 24) / 48),
        "activity": 1.0 if metrics.get("activeLast7d") else 0.3,
    }
    score = round(100 * statistics.mean(parts.values()))
    tips = [f"improve {k}" for k, v in parts.items() if v < 0.6]
    badges = (["top-rated"] if parts["rating"] >= 0.9 and (metrics.get("reviewCount") or 0) >= 20 else []) + \
             (["fast-dispatch"] if parts["dispatch"] >= 0.9 else [])
    return {"score": score, "parts": {k: round(v, 3) for k, v in parts.items()}, "tips": tips, "badges": badges}

def reconciliation_anomaly(mismatch: dict) -> dict:
    kind, amount = mismatch.get("kind", ""), mismatch.get("amountPaisa", 0)
    causes = {"OVERCHARGE": "duplicate charge or stale quote applied",
              "UNDERCHARGE": "coupon/points applied after quote or fee change mid-checkout",
              "COD_MISMATCH": "courier remitted partial COD or COD collected not recorded",
              "LEDGER_DRIFT": "missing reversal entry or double posting",
              "POINTS_DRIFT": "earn/redeem posted without ledger row",
              "COUPON_DRIFT": "usage counted without order or order without usage"}
    return {"kind": kind, "amountPaisa": amount,
            "likelyCause": causes.get(kind, "unknown — manual review"),
            "action": "adjustment entry with reason + admin approval; never edit history"}

def customer_segments(customers: list[dict]) -> list[dict]:
    out = []
    for c in customers:
        orders, days = c.get("orders") or 0, c.get("daysSinceLastOrder") or 999
        if orders >= 5 and days <= 30: seg = "loyal"
        elif orders >= 2 and days > 90: seg = "churn-risk"
        elif orders == 1 and days > 60: seg = "win-back"
        elif orders == 0: seg = "new"
        else: seg = "active"
        out.append({"id": c.get("id"), "segment": seg,
                    "note": "win-back coupon must be seller-funded + opt-in" if seg in ("churn-risk", "win-back") else ""})
    return out

def notification_timing(user: dict, now_hour: int) -> dict:
    quiet = user.get("quietHours") or [23, 7]
    in_quiet = now_hour >= quiet[0] or now_hour < quiet[1]
    return {"sendNow": not in_quiet and bool(user.get("optIn", True)),
            "reason": "quiet hours" if in_quiet else ("opted out" if not user.get("optIn", True) else "ok"),
            "batch": True}
