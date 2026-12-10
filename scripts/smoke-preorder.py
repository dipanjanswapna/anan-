"""Disposable smoke test for the pre-order flow. Not part of the build."""
import json
import urllib.request
import urllib.error
import datetime

BASE = "http://127.0.0.1:4100/api/v1"


def call(method, path, token=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("content-type", "application/json")
    if token:
        req.add_header("authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req) as response:
            return response.status, json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b"{}")


def check(name, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + name + (f" :: {extra}" if extra else ""))
    if not ok:
        raise SystemExit(1)


seller = call("POST", "/auth/demo", body={"role": "SELLER"})[1]["sessionToken"]
admin = call("POST", "/auth/demo", body={"role": "ADMIN"})[1]["sessionToken"]
customer = call("POST", "/auth/demo", body={"role": "CUSTOMER"})[1]["sessionToken"]

status, listing = call("GET", "/sellers/me/products?limit=3", seller)
check("seller lists products", status == 200 and len(listing["products"]) > 0)
product = listing["products"][0]
product_id = product["id"]
price = int(product["pricePaisa"])

start = datetime.datetime.utcnow()
end = start + datetime.timedelta(days=10)
settings = {
    "enabled": True,
    "startAt": start.isoformat() + "Z",
    "endAt": end.isoformat() + "Z",
    "expectedStockArrival": (start + datetime.timedelta(days=5)).isoformat() + "Z",
    "expectedDeliveryFrom": (start + datetime.timedelta(days=7)).isoformat() + "Z",
    "expectedDeliveryTo": (start + datetime.timedelta(days=12)).isoformat() + "Z",
    "minQuantity": 1,
    "maxQuantity": 3,
    "targetQuantity": 10,
    "advanceType": "PERCENT",
    "advancePercent": 50,
    "balanceDueTiming": "ON_STOCK_ARRIVAL",
    "description": "New arrival, stock is on the way.",
    "terms": "Pre-order closes when the stock arrives.",
    "allocationPolicy": "First come, first served.",
    "cancellationPolicy": "Cancel before stock arrives.",
}
status, saved = call("PUT", f"/sellers/me/preorders/products/{product_id}", seller, settings)
check("seller saves pre-order", status in (200, 201), json.dumps(saved)[:200])
campaign = saved.get("campaign") or {}
campaign_status = campaign.get("status")
check("campaign created", bool(campaign.get("id")), str(campaign_status))

if campaign_status == "PENDING_APPROVAL":
    status, reviewed = call("PATCH", f"/admin/preorders/{campaign['id']}/review", admin, {"action": "APPROVE"})
    check("admin approves unverified campaign", status == 200, json.dumps(reviewed)[:200])

status, catalog = call("GET", f"/catalog/products/{product['slug']}")
check("product page shows pre-order", status == 200 and catalog.get("preOrder") is not None)
check("campaign blocks regular sale", catalog["preOrder"].get("blocksRegularSale") is True)

status, reservation = call("POST", "/customers/me/preorders", customer, {"productId": product_id, "quantity": 2})
check("customer reserves", status in (200, 201), json.dumps(reservation)[:250])
due = int(reservation["reservation"]["advanceDuePaisa"])
expected = (price * 2 * 50 + 50) // 100
check("advance is half of the line total", due == expected, f"{due} vs {expected}")
check("payment state is pending, not faked", reservation["reservation"]["paymentStatus"] == "PENDING")

status, duplicate = call("POST", "/customers/me/preorders", customer, {"productId": product_id, "quantity": 1})
check("second reservation refused", status in (409, 400), json.dumps(duplicate)[:150])

status, cart = call("POST", f"/customers/me/cart/items/{product_id}", customer, {"quantity": 1})
check("normal cart is blocked", status == 400 and "pre-order" in json.dumps(cart).lower(), json.dumps(cart)[:180])

status, mine = call("GET", "/customers/me/preorders", customer)
check("customer sees own reservation", status == 200 and len(mine["reservations"]) >= 1)

reservation_id = reservation["reservation"]["id"]
status, paid = call("POST", f"/sellers/me/preorders/reservations/{reservation_id}/payment", seller, {"amountPaisa": due, "method": "MANUAL_MFS", "reference": "SMOKE-1"})
check("seller records the advance", status in (200, 201), json.dumps(paid)[:200])
status, mine = call("GET", "/customers/me/preorders", customer)
check("advance shows as paid", mine["reservations"][0]["paymentStatus"] == "PAID")

status, closed = call("POST", f"/sellers/me/preorders/{campaign['id']}/close", seller, {})
check("seller closes the campaign", status in (200, 201), json.dumps(closed)[:150])
status, stocked = call("POST", f"/sellers/me/preorders/{campaign['id']}/confirm-stock", seller, {"quantity": 5})
check("stock arrival confirmed", status in (200, 201), json.dumps(stocked)[:150])
status, allocated = call("POST", f"/sellers/me/preorders/{campaign['id']}/allocate", seller, {})
check("allocation runs", status in (200, 201), json.dumps(allocated)[:150])
status, fulfilling = call("POST", f"/sellers/me/preorders/{campaign['id']}/start-fulfillment", seller, {})
check("fulfillment starts", status in (200, 201), json.dumps(fulfilling)[:150])

status, seller_list = call("GET", "/sellers/me/preorders", seller)
row = next((c for c in seller_list["campaigns"] if c["id"] == campaign["id"]), None)
check("seller sees the allocated reservation", bool(row) and row["stats"]["reservedQuantity"] == 2, json.dumps(row["stats"])[:200] if row else "")

status, admin_list = call("GET", "/admin/preorders", admin)
check("admin sees campaigns", status == 200 and len(admin_list["campaigns"]) >= 1)
check("admin totals include advance", int(admin_list["totals"]["collectedPaisa"]) >= due)

status, suggestions = call("GET", "/catalog/search/suggestions?q=panjabi")
check("suggestions endpoint answers", status == 200 and "products" in suggestions, json.dumps(suggestions)[:120])

status, popular = call("GET", "/catalog/products?sort=popular&limit=5")
check("popularity sort answers", status == 200 and len(popular["items"]) > 0)
status, preorders_only = call("GET", "/catalog/products?availability=preorder&limit=5")
check("availability=preorder answers", status == 200, json.dumps(preorders_only.get("pagination"))[:120])
status, rated = call("GET", "/catalog/products?sellerRating=3&limit=5")
check("seller rating filter answers", status == 200)

print("SMOKE_OK")
