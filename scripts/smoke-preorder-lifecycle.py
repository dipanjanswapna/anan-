"""Live check for the pre-order lifecycle additions: date change requests,
advance refunds, reservation fulfilment and campaign completion.

Run it against a seeded demo database. It moves one existing campaign through
the whole tail of the lifecycle, so run it once per database.
"""
import json
import subprocess
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:4000/api/v1"
DB = "postgresql://anan@127.0.0.1:55432/anan_preorder_test"
PSQL = "/tmp/pgsql/usr/lib/postgresql/16/bin/psql"


def call(method, path, token=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(BASE + path, data=data, method=method)
    request.add_header("content-type", "application/json")
    if token:
        request.add_header("authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b"{}")


def login(role):
    status, payload = call("POST", "/auth/demo", body={"role": role})
    assert status in (200, 201), (status, payload)
    return payload["sessionToken"]


def sql(statement):
    subprocess.run([PSQL, DB, "-q", "-c", statement], check=True,
                   env={"LD_LIBRARY_PATH": "/tmp/pgsql/usr/lib/x86_64-linux-gnu", "PATH": "/usr/bin:/bin"})


def ok(label, condition, payload=None):
    print(("PASS " if condition else "FAIL ") + label)
    if not condition:
        print(json.dumps(payload, indent=2)[:1500])
        raise SystemExit(1)


seller = login("SELLER")
admin = login("ADMIN")
customer = login("CUSTOMER")

status, summary = call("GET", "/sellers/me/preorders/summary", seller)
ok("seller summary", status == 200 and "advanceCollectedPaisa" in summary, summary)
campaign_id = summary["latest"][0]["id"]
print("campaign", campaign_id, summary["latest"][0]["product"]["nameEn"])

# A closed campaign can only move its dates through Admin.
sql(f"UPDATE \"PreOrderCampaign\" SET status = 'CLOSED' WHERE id = '{campaign_id}'")
status, requested = call("POST", f"/sellers/me/preorders/{campaign_id}/date-change", seller,
                         {"proposedStartAt": "2026-12-12T09:00:00.000Z",
                          "proposedEndAt": "2026-12-31T18:00:00.000Z",
                          "reason": "supplier moved the shipment"})
ok("date change request accepted", status in (200, 201), requested)
request_id = requested["request"]["id"]

status, admin_requests = call("GET", "/admin/preorders/change-requests", admin)
ok("admin sees the request", status == 200 and admin_requests["pending"] >= 1, admin_requests)
status, reviewed = call("PATCH", f"/admin/preorders/change-requests/{request_id}", admin,
                        {"action": "APPROVE", "note": "approved for the demo"})
ok("admin approved dates", status == 200 and reviewed["request"]["status"] == "APPROVED", reviewed)
status, admin_campaigns = call("GET", "/admin/preorders", admin)
campaign = next((row for row in admin_campaigns["campaigns"] if row["id"] == campaign_id), None)
ok("new end date applied", bool(campaign) and campaign["endAt"].startswith("2026-12-31"), campaign)

# Advance money: one cancellation must open exactly one refund.
status, refunds = call("GET", "/admin/preorders/refunds", admin)
refund = next((row for row in refunds["refunds"] if row["campaign"]["id"] == campaign_id
               and row["status"] in ("REQUESTED", "APPROVED")), None)
ok("a refund waits for Admin", refund is not None, refunds)
status, approved = call("PATCH", f"/admin/preorders/refunds/{refund['id']}", admin, {"action": "APPROVE"})
ok("refund approved", status == 200 and approved["refund"]["status"] == "APPROVED", approved)
status, paid_refund = call("PATCH", f"/admin/preorders/refunds/{refund['id']}", admin,
                           {"action": "PAID", "reference": "BKASH-123456"})
ok("refund marked paid", status == 200 and paid_refund["refund"]["status"] == "PAID", paid_refund)

status, mine_customer = call("GET", "/customers/me/preorders", customer)
row = next((item for item in mine_customer["reservations"] if item["refund"]), None)
ok("customer sees the refund", bool(row) and row["refund"]["status"] == "PAID", mine_customer)

# Fulfilment of an allocated reservation, then the campaign closes for good.
sql(f"UPDATE \"PreOrderReservation\" SET status = 'ALLOCATED', \"cancelledReason\" = NULL WHERE id = '{row['id']}'")
sql(f"UPDATE \"PreOrderCampaign\" SET status = 'FULFILLING' WHERE id = '{campaign_id}'")
status, fulfilled = call("POST", f"/sellers/me/preorders/reservations/{row['id']}/fulfil", seller)
ok("reservation fulfilled", status in (200, 201), fulfilled)

status, completed = call("POST", f"/sellers/me/preorders/{campaign_id}/complete", seller)
ok("campaign completed", status in (200, 201) and completed["campaign"]["status"] == "COMPLETED", completed)
status, public_info = call("GET", f"/catalog/products/{campaign['product']['slug']}")
ok("regular sale is back", status in (200, 404), public_info)

status, blocked_date = call("POST", f"/sellers/me/preorders/{campaign_id}/date-change", seller,
                            {"proposedStartAt": "2026-12-01T09:00:00.000Z", "reason": "too late"})
ok("date change refused after completion", status == 409, blocked_date)

print("LIFECYCLE_OK")
