import os
os.environ["ANAN_ADMIN_TOOLS_TOKEN"] = "test-token"

from fastapi.testclient import TestClient
from app import app

client = TestClient(app)
HEADERS = {"X-Admin-Tools-Token": "test-token"}


def test_health():
    r = client.get("/health/ready", headers=HEADERS)
    assert r.status_code == 200
    assert r.json()["status"] == "ready"


def test_health_unauthorized():
    r = client.get("/health/ready")
    assert r.status_code == 401


def test_quality():
    payload = {"product": {"nameEn": "Cotton T-Shirt", "descriptionEn": "A nice cotton t-shirt for daily wear", "pricePaisa": 50000, "images": [{"isPrimary": True, "altText": "img"}], "variants": [{"sku": "SKU1", "stockOnHand": 5}]}}
    r = client.post("/analyze/quality", json=payload, headers=HEADERS)
    assert r.status_code == 200
    data = r.json()["result"]
    assert "quality" in data
    assert data["quality"]["score"] > 0


def test_price_anomaly():
    payload = {"product": {"nameEn": "X", "pricePaisa": 1000, "compareAtPricePaisa": 900}}
    r = client.post("/analyze/price", json=payload, headers=HEADERS)
    assert r.status_code == 200
    findings = r.json()["result"]["findings"]
    assert any(f["code"] == "COMPARE_AT_NOT_HIGHER" for f in findings)


def test_seo():
    payload = {"product": {"nameEn": "X", "seoTitle": "a" * 80}}
    r = client.post("/analyze/seo", json=payload, headers=HEADERS)
    assert r.status_code == 200
    findings = r.json()["result"]["findings"]
    assert any("seoTitle" == f["field"] for f in findings)


def test_bulk_import():
    payload = {"rows": [{"nameEn": "A", "categoryId": "c1", "pricePaisa": 50}, {"nameEn": "A", "categoryId": "c9", "pricePaisa": 200}], "categories": [{"id": "c1"}]}
    r = client.post("/validate/bulk-import", json=payload, headers=HEADERS)
    assert r.status_code == 200
    data = r.json()["result"]
    assert data["errorCount"] > 0


def test_image_inspect_base64():
    import base64
    from PIL import Image
    import io
    img = Image.new("RGB", (100, 100), color="red")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode()
    r = client.post("/inspect/image", json={"imageBase64": b64}, headers=HEADERS)
    assert r.status_code == 200
    data = r.json()["result"]
    assert data["width"] == 100