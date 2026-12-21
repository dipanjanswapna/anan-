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


def test_health_live_is_public():
    r = client.get("/health/live")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["queueBackend"] in ("memory", "redis")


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


def test_image_job_runs_in_background():
    import base64
    import io
    import time
    from PIL import Image
    img = Image.new("RGB", (120, 120), color="blue")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode()
    r = client.post("/jobs/image", json={"task": "inspect", "imageBase64": b64}, headers=HEADERS)
    assert r.status_code == 202
    job_id = r.json()["jobId"]
    job = None
    deadline = time.time() + 5
    while time.time() < deadline:
        res = client.get(f"/jobs/{job_id}", headers=HEADERS)
        assert res.status_code == 200
        job = res.json()["result"]["job"]
        if job["status"] in ("done", "failed"):
            break
        time.sleep(0.05)
    assert job["status"] == "done"
    assert job["result"]["result"]["width"] == 120
    assert job["startedAt"] and job["finishedAt"]


def test_image_job_failure_is_recorded_in_stats():
    import base64
    import time
    payload = base64.b64encode(b"not an image").decode()
    r = client.post("/jobs/image", json={"task": "inspect", "imageBase64": payload}, headers=HEADERS)
    assert r.status_code == 202
    job_id = r.json()["jobId"]
    job = None
    deadline = time.time() + 5
    while time.time() < deadline:
        job = client.get(f"/jobs/{job_id}", headers=HEADERS).json()["result"]["job"]
        if job["status"] in ("done", "failed"):
            break
        time.sleep(0.05)
    assert job["status"] == "failed"
    assert "Invalid image" in job["error"]
    stats = client.get("/jobs/stats", headers=HEADERS).json()["result"]["jobs"]
    assert stats["workerAlive"] is True
    assert any(f["jobId"] == job_id for f in stats["recentFailures"])


def test_image_job_unauthorized():
    assert client.post("/jobs/image", json={"task": "inspect", "imageBase64": "eA=="}).status_code == 401
    assert client.get("/jobs/stats").status_code == 401
    assert client.get("/jobs/0123456789abcdef0123456789abcdef").status_code == 401


def test_image_job_unknown_id():
    r = client.get("/jobs/0123456789abcdef0123456789abcdef", headers=HEADERS)
    assert r.status_code == 404


class FakeRedis:
    """Minimal Redis stand-in for the queue tests (no server needed)."""

    def __init__(self):
        self.store = {}
        self.lists = {}

    def ping(self):
        return True

    def set(self, key, value, ex=None):
        self.store[key] = value
        return True

    def get(self, key):
        return self.store.get(key)

    def lpush(self, key, value):
        self.lists.setdefault(key, []).insert(0, value)
        return len(self.lists[key])

    def ltrim(self, key, start, end):
        self.lists[key] = self.lists.get(key, [])[start : end + 1]
        return True

    def llen(self, key):
        return len(self.lists.get(key, []))

    def lrange(self, key, start, end):
        return self.lists.get(key, [])[start : end + 1]

    def brpop(self, key, timeout=0):
        items = self.lists.get(key, [])
        if not items:
            import time
            time.sleep(0.02)
            return None
        return (key, items.pop())

    class _Pipe:
        def __init__(self, parent):
            self.parent = parent
            self.ops = []

        def set(self, *args, **kwargs):
            self.ops.append(("set", args, kwargs))
            return self

        def lpush(self, *args):
            self.ops.append(("lpush", args, {}))
            return self

        def ltrim(self, *args):
            self.ops.append(("ltrim", args, {}))
            return self

        def get(self, *args):
            self.ops.append(("get", args, {}))
            return self

        def execute(self):
            results = [getattr(self.parent, name)(*args, **kwargs) for name, args, kwargs in self.ops]
            self.ops = []
            return results

    def pipeline(self):
        return FakeRedis._Pipe(self)


def test_redis_queue_processes_job():
    import base64
    import io
    import time
    from PIL import Image
    import app as app_module
    queue = app_module.RedisJobQueue(client=FakeRedis(), recent_limit=10)
    assert queue.available is True
    img = Image.new("RGB", (90, 90), color="green")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode()
    job = queue.submit("inspect", None, b64)
    state = None
    deadline = time.time() + 5
    while time.time() < deadline:
        state = queue.get(job["jobId"])
        if state and state["status"] in ("done", "failed"):
            break
        time.sleep(0.05)
    assert state["status"] == "done"
    assert state["result"]["result"]["width"] == 90
    stats = queue.stats()
    assert stats["backend"] == "redis"
    assert stats["available"] is True
    assert stats["counts"]["done"] >= 1


def test_redis_queue_records_failure():
    import base64
    import time
    import app as app_module
    queue = app_module.RedisJobQueue(client=FakeRedis())
    job = queue.submit("inspect", None, base64.b64encode(b"junk").decode())
    state = None
    deadline = time.time() + 5
    while time.time() < deadline:
        state = queue.get(job["jobId"])
        if state and state["status"] in ("done", "failed"):
            break
        time.sleep(0.05)
    assert state["status"] == "failed"
    stats = queue.stats()
    assert any(entry["jobId"] == job["jobId"] for entry in stats["recentFailures"])


def test_cloudflare_moderation_provider(monkeypatch):
    import app as app_module

    class FakeResponse:
        headers = {"content-type": "image/jpeg"}
        content = b"image-bytes"

        def raise_for_status(self):
            return None

        def json(self):
            return {"success": True, "result": {"response": '{"safe": false, "issues": ["weapon"], "confidence": 0.92}'}}

    called = {}

    def fake_post(url, headers=None, json=None, timeout=None):
        called["url"] = url
        called["headers"] = headers
        called["json"] = json
        return FakeResponse()

    monkeypatch.setattr(app_module, "VISION_PROVIDER", "cloudflare")
    monkeypatch.setattr(app_module, "CF_ACCOUNT_ID", "acct123")
    monkeypatch.setattr(app_module, "CF_API_TOKEN", "cf-token")
    monkeypatch.setattr(app_module, "VISION_MODEL", "@cf/meta/llama-3.2-11b-vision-instruct")
    monkeypatch.setattr(app_module.requests, "post", fake_post)
    r = client.post("/moderate/image", json={"imageBase64": "aGk="}, headers=HEADERS)
    assert r.status_code == 200
    body = r.json()["result"]
    assert body["moderation"]["safe"] is False
    assert body["moderation"]["issues"] == ["weapon"]
    assert body["provider"] == "cloudflare"
    assert "api.cloudflare.com/client/v4/accounts/acct123/ai/run/" in called["url"]
    assert called["headers"]["Authorization"] == "Bearer cf-token"
    image_part = called["json"]["messages"][0]["content"][1]
    assert image_part["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_moderation_unconfigured_returns_503(monkeypatch):
    import app as app_module
    monkeypatch.setattr(app_module, "VISION_PROVIDER", "openai")
    monkeypatch.setattr(app_module, "VISION_API_KEY", "")
    r = client.post("/moderate/image", json={"imageBase64": "aGk="}, headers=HEADERS)
    assert r.status_code == 503