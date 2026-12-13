#!/usr/bin/env python3
"""Fake-order risk scorer.

Reads a JSON array of orders from a file or stdin and prints a risk score for
each order. The score is a simple, explainable sum of signals; tune the
thresholds to your market.

Usage:
  python3 detector.py orders.json
  cat orders.json | python3 detector.py
"""
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta


def parse_time(value):
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def load_orders():
    if len(sys.argv) > 1:
        with open(sys.argv[1], "r", encoding="utf-8") as handle:
            return json.load(handle)
    return json.load(sys.stdin)


def score_orders(orders):
    now = datetime.now().astimezone()
    by_phone = defaultdict(list)
    by_ip = defaultdict(list)
    by_device = defaultdict(list)
    by_user = defaultdict(list)
    for order in orders:
        by_phone[order.get("phone")].append(order)
        if order.get("ip"):
            by_ip[order.get("ip")].append(order)
        if order.get("deviceFingerprint"):
            by_device[order.get("deviceFingerprint")].append(order)
        by_user[order.get("userId")].append(order)

    results = []
    for order in orders:
        score = 0
        reasons = []
        phone = order.get("phone")
        ip = order.get("ip")
        device = order.get("deviceFingerprint")
        user_id = order.get("userId")
        created = parse_time(order.get("createdAt")) or now
        amount = int(order.get("amountPaisa") or 0)

        # Velocity: too many orders from one phone in 24h.
        recent_phone = [o for o in by_phone.get(phone, [])
                        if (parse_time(o.get("createdAt")) or now) >= created - timedelta(hours=24)]
        if len(recent_phone) >= 4:
            score += 30
            reasons.append("phone_velocity")

        # Velocity: too many orders from one IP in 24h.
        recent_ip = [o for o in by_ip.get(ip, [])
                     if (parse_time(o.get("createdAt")) or now) >= created - timedelta(hours=24)]
        if ip and len(recent_ip) >= 5:
            score += 25
            reasons.append("ip_velocity")

        # One device used by many accounts.
        if device and len({o.get("userId") for o in by_device.get(device, [])}) >= 3:
            score += 35
            reasons.append("shared_device")

        # High-value cash on delivery from a new account with no history.
        user_orders = by_user.get(user_id, [])
        if (order.get("paymentMethod") == "COD"
                and len(user_orders) <= 1
                and amount >= 500000):  # 5000 taka
            score += 20
            reasons.append("new_account_high_cod")

        # User cancellation rate.
        cancelled = sum(1 for o in user_orders if o.get("status") == "CANCELLED")
        if len(user_orders) >= 3 and cancelled / len(user_orders) >= 0.6:
            score += 25
            reasons.append("high_cancel_rate")

        # Missing phone.
        if not phone or len(str(phone).replace("+", "").replace("-", "")) < 10:
            score += 15
            reasons.append("missing_phone")

        # Very large quantity in one order.
        if int(order.get("itemCount") or 0) >= 20:
            score += 10
            reasons.append("bulk_quantity")

        score = min(score, 100)
        results.append({
            "orderId": order.get("id"),
            "userId": user_id,
            "phone": phone,
            "riskScore": score,
            "flagged": score >= 60,
            "reasons": reasons,
        })
    return results


def main():
    orders = load_orders()
    results = score_orders(orders)
    flagged = [r for r in results if r["flagged"]]
    print(json.dumps({"total": len(results), "flagged": len(flagged), "results": results}, indent=2))
    if flagged:
        print("\nFlagged order ids:", file=sys.stderr)
        for row in flagged:
            print(f"  {row['orderId']} score={row['riskScore']} reasons={','.join(row['reasons'])}", file=sys.stderr)


if __name__ == "__main__":
    main()