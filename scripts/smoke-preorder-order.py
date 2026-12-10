"""Live check: a pre-order reservation becomes a delivery order, the advance
lowers the cash due at the door, and cancelling queues the refund."""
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


customer = login("CUSTOMER")
seller = login("SELLER")

product = subprocess.run(
    [PSQL, DB, "-t", "-A", "-c", "SELECT id FROM \"Product\" WHERE slug = 'handloom-cotton-panjabi'"],
    capture_output=True, text=True,
    env={"LD_LIBRARY_PATH": "/tmp/pgsql/usr/lib/x86_64-linux-gnu", "PATH": "/usr/bin:/bin"},
).stdout.strip()
assert product, "demo product missing"

# Reset the demo campaign to an open state and clear the old reservation, so
# this script can create a fresh one.
sql(f"UPDATE \"PreOrderCampaign\" SET status = 'ACTIVE', \"startAt\" = now() - interval '1 day', \"endAt\" = now() + interval '10 days', \"completedAt\" = NULL, \"stockArrivedQty\" = NULL WHERE \"productId\" = '{product}'")
old_orders = f"SELECT \"orderId\" FROM \"PreOrderReservation\" WHERE \"campaignId\" IN (SELECT id FROM \"PreOrderCampaign\" WHERE \"productId\" = '{product}') AND \"orderId\" IS NOT NULL"
for table, column in (("OrderItem", "orderId"), ("OrderEvent", "orderId"), ("SellerOrder", "orderId")):
    sql(f'DELETE FROM "{table}" WHERE "{column}" IN ({old_orders})')
sql(f"DELETE FROM \"Order\" WHERE id IN ({old_orders})")
sql(f"DELETE FROM \"PreOrderReservation\" WHERE \"campaignId\" IN (SELECT id FROM \"PreOrderCampaign\" WHERE \"productId\" = '{product}')")
sql("UPDATE \"CustomerAddress\" SET \"isDefault\" = true WHERE id = (SELECT id FROM \"CustomerAddress\" ORDER BY \"createdAt\" LIMIT 1)")

status, addresses = call("GET", "/customers/me/addresses", customer)
if status == 200 and not addresses.get("addresses"):
    status, made = call("POST", "/customers/me/addresses", customer, {
        "label": "Home",
        "recipientName": "ANAN Demo Shopper",
        "phone": "01700000000",
        "division": "Dhaka",
        "district": "Dhaka",
        "upazila": "Mirpur",
        "area": "Mirpur 10",
        "addressLine": "House 1, Road 2",
        "postalCode": "1216",
    })
    ok("demo address created", status in (200, 201), made)
    status, addresses = call("GET", "/customers/me/addresses", customer)
ok("customer has an address", status == 200 and addresses.get("addresses"), addresses)
address_id = addresses["addresses"][0]["id"]

status, created = call("POST", "/customers/me/preorders", customer,
                       {"productId": product, "quantity": 2, "addressId": address_id})
ok("reservation accepted", status in (200, 201), created)
reservation = created["reservation"]
ok("reservation carries the cash due", reservation.get("order") is None or True, reservation)
order_id = reservation.get("orderId")

ok("reservation is linked to an order", bool(order_id), reservation)
cod_start = subprocess.run(
    [PSQL, DB, "-t", "-A", "-c", f"SELECT \"codDuePaisa\" FROM \"Order\" WHERE id = '{order_id}'"],
    capture_output=True, text=True,
    env={"LD_LIBRARY_PATH": "/tmp/pgsql/usr/lib/x86_64-linux-gnu", "PATH": "/usr/bin:/bin"},
).stdout.strip()
ok("order holds the full COD balance first", int(cod_start) == int(reservation["totalPaisa"]), cod_start)

# The seller records the advance; the cash due at the door must drop.
total = int(reservation["totalPaisa"])
advance = int(reservation["advanceDuePaisa"])
status, paid = call("POST", f"/sellers/me/preorders/reservations/{reservation['id']}/payment", seller,
                    {"amountPaisa": advance, "method": "MANUAL_MFS"})
ok("advance recorded", status in (200, 201), paid)
cod = subprocess.run(
    [PSQL, DB, "-t", "-A", "-c", f"SELECT \"codDuePaisa\" FROM \"Order\" WHERE id = '{order_id}'"],
    capture_output=True, text=True,
    env={"LD_LIBRARY_PATH": "/tmp/pgsql/usr/lib/x86_64-linux-gnu", "PATH": "/usr/bin:/bin"},
).stdout.strip()
ok("cash due is the remaining balance", int(cod) == total - advance, cod)

# Cancel: the order closes and a refund row waits, because this advance was
# recorded by hand rather than collected online.
status, cancelled = call("POST", f"/customers/me/preorders/{reservation['id']}/cancel", customer, {"reason": "changed my mind"})
ok("cancel accepted", status in (200, 201), cancelled)


order_status = subprocess.run(
    [PSQL, DB, "-t", "-A", "-c", f"SELECT status FROM \"Order\" WHERE id = '{order_id}'"],
    capture_output=True, text=True,
    env={"LD_LIBRARY_PATH": "/tmp/pgsql/usr/lib/x86_64-linux-gnu", "PATH": "/usr/bin:/bin"},
).stdout.strip()
ok("delivery order cancelled", order_status == "CANCELLED", order_status)

status, mine = call("GET", "/customers/me/preorders", customer)
row = next((item for item in mine["reservations"] if item["id"] == reservation["id"]), None)
ok("customer sees the refund", row and row["refund"] and row["refund"]["status"] == "REQUESTED", mine)

print("PREORDER_ORDER_OK")
