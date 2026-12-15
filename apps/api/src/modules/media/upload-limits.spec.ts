import * as express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import {
  DEFAULT_GLOBAL_BODY_LIMIT,
  installRequestBodyLimits,
  UPLOAD_ROUTES,
  uploadRouteFor,
  UploadConcurrencyGate,
  type UploadRouteRule,
} from "./upload-limits";

const MB = 1024 * 1024;

async function startApp(
  options: Parameters<typeof installRequestBodyLimits>[1] = {},
  routes: (app: express.Express, gate: UploadConcurrencyGate) => void = () => undefined,
) {
  const app = express();
  const gate = installRequestBodyLimits(app, options);
  app.post("/api/v1/items", (req, res) => res.json({ ok: true, length: JSON.stringify(req.body ?? {}).length }));
  routes(app, gate);
  const server: Server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    url: (path: string) => `http://127.0.0.1:${port}${path}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

function postJson(url: string, body: unknown) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const SMALL_RULES: UploadRouteRule[] = [
  { name: "upload-custom", method: "POST", pattern: /^\/api\/v1\/chat\/attachments\/?$/, limitBytes: 512, limitLabel: "512b" },
];

describe("upload route rules (KI-076)", () => {
  it("keeps the ordinary body limit small", () => {
    expect(DEFAULT_GLOBAL_BODY_LIMIT).toBe("1mb");
  });

  it("matches each upload route with its own limit", () => {
    expect(uploadRouteFor("POST", "/api/v1/sellers/me/products/p1/images/direct")).toBeNull();
    expect(uploadRouteFor("POST", "/api/v1/admin/products/p1/images/direct")).toBeNull();
    expect(uploadRouteFor("POST", "/api/v1/sellers/me/store/media")?.limitBytes).toBe(10 * MB);
    expect(uploadRouteFor("POST", "/api/v1/chat/attachments")?.limitBytes).toBe(18 * MB);
    expect(uploadRouteFor("POST", "/api/v1/cms/admin/media")?.name).toBe("cms-media-upload");
    expect(uploadRouteFor("POST", "/api/v1/cms/admin/media/m1/replace")?.name).toBe("cms-media-replace");
    expect(uploadRouteFor("POST", "/api/v1/creators/me/posts/compose")?.name).toBe("social-compose");
    expect(uploadRouteFor("POST", "/api/v1/creators/me/stories")?.name).toBe("social-story");
    expect(uploadRouteFor("POST", "/api/v1/sellers/me/products/p1/images/direct/stream")?.name).toBe("product-image-direct-stream");
    expect(uploadRouteFor("POST", "/api/v1/admin/products/p1/images/direct/stream")?.limitBytes).toBe(14 * MB);
    expect(uploadRouteFor("POST", "/api/v1/sellers/me/products/p1/images/direct/stream/extra")?.name).toBeUndefined();
  });

  it("does not treat ordinary API routes or other methods as uploads", () => {
    expect(uploadRouteFor("POST", "/api/v1/products")).toBeNull();
    expect(uploadRouteFor("POST", "/api/v1/sellers/me/products/p1")).toBeNull();
    expect(uploadRouteFor("GET", "/api/v1/chat/attachments")).toBeNull();
    expect(uploadRouteFor("PATCH", "/api/v1/cms/admin/media/m1")).toBeNull();
    expect(uploadRouteFor("POST", "/api/v1/cms/admin/media/m1/archive")).toBeNull();
    expect(UPLOAD_ROUTES.every((rule) => rule.limitBytes < 20 * MB)).toBe(true);
  });

  it("refuses an invalid concurrency value", () => {
    expect(() => new UploadConcurrencyGate(0)).toThrow();
    expect(() => new UploadConcurrencyGate(1.5)).toThrow();
  });
});

describe("request body limits middleware (KI-076)", () => {
  it("rejects an ordinary body over the 1 MB default with JSON 413", async () => {
    const app = await startApp();
    try {
      const tooBig = await postJson(app.url("/api/v1/items"), { value: "x".repeat(1024 * 1024 + 100) });
      expect(tooBig.status).toBe(413);
      expect(await tooBig.json()).toEqual({ message: "Request body is too large." });

      const ok = await postJson(app.url("/api/v1/items"), { value: "x".repeat(1000) });
      expect(ok.status).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("gives an upload route its own larger limit", async () => {
    const rules: UploadRouteRule[] = [
      { name: "upload-custom", method: "POST", pattern: /^\/api\/v1\/chat\/attachments\/?$/, limitBytes: 4096, limitLabel: "4kb" },
    ];
    const app = await startApp({ uploadRules: rules, globalLimit: "1kb" }, (expressApp) => {
      expressApp.post("/api/v1/chat/attachments", (req, res) => res.json({ ok: true, size: String(req.body?.data ?? "").length }));
    });
    try {
      const body = { data: "x".repeat(3000) };
      const upload = await postJson(app.url("/api/v1/chat/attachments"), body);
      expect(upload.status).toBe(200);
      expect((await upload.json()).size).toBe(3000);

      const ordinary = await postJson(app.url("/api/v1/items"), body);
      expect(ordinary.status).toBe(413);

      const tooBigUpload = await postJson(app.url("/api/v1/chat/attachments"), { data: "x".repeat(5000) });
      expect(tooBigUpload.status).toBe(413);
      expect(await tooBigUpload.json()).toEqual({ message: "Request body is too large." });
    } finally {
      await app.close();
    }
  });

  it("returns a JSON 400 for malformed JSON on a normal and an upload route", async () => {
    const app = await startApp({ uploadRules: SMALL_RULES }, (expressApp) => {
      expressApp.post("/api/v1/chat/attachments", (_req, res) => res.json({ ok: true }));
    });
    try {
      for (const path of ["/api/v1/items", "/api/v1/chat/attachments"]) {
        const response = await fetch(app.url(path), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{not json",
        });
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ message: "Request body is not valid JSON." });
      }
    } finally {
      await app.close();
    }
  });

  it("rejects extra concurrent uploads with 503 before the body is read", async () => {
    let releaseFirst!: () => void;
    let entered!: () => void;
    let holdFirst = true;
    const firstEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const slow = await startApp({ uploadRules: SMALL_RULES, maxConcurrentUploads: 1 }, (expressApp, gate) => {
      expressApp.post("/api/v1/chat/attachments", async (_req, res) => {
        if (holdFirst) {
          holdFirst = false;
          entered();
          await new Promise<void>((done) => {
            releaseFirst = done;
          });
        }
        res.json({ ok: true, gateInFlight: gate.inFlight });
      });
      expressApp.post("/api/v1/items", (_req, res) => res.json({ ok: true }));
      expressApp.get("/api/v1/gate", (_req, res) => res.json({ inFlight: gate.inFlight }));
    });
    try {
      const firstRequest = postJson(slow.url("/api/v1/chat/attachments"), { data: "x" });
      await firstEntered;
      // This body is larger than the route limit: a 503 proves the gate runs
      // before body parsing.
      const blocked = await postJson(slow.url("/api/v1/chat/attachments"), { data: "x".repeat(5000) });
      expect(blocked.status).toBe(503);
      expect(blocked.headers.get("retry-after")).toBe("1");
      expect(await blocked.json()).toEqual({
        message: "Too many uploads in progress. Please try again shortly.",
        retryAfterSeconds: 1,
      });

      // Ordinary requests are not blocked by upload concurrency.
      const ordinary = await postJson(slow.url("/api/v1/items"), { value: "ok" });
      expect(ordinary.status).toBe(200);

      releaseFirst();
      const first = await firstRequest;
      expect(first.status).toBe(200);
      expect((await first.json()).gateInFlight).toBe(1);

      // The slot is released when the response finishes.
      let inFlight = 1;
      for (let attempt = 0; attempt < 20 && inFlight > 0; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        const state = await fetch(slow.url("/api/v1/gate"));
        inFlight = (await state.json()).inFlight;
      }
      expect(inFlight).toBe(0);

      const next = await postJson(slow.url("/api/v1/chat/attachments"), { data: "x" });
      expect(next.status).toBe(200);
    } finally {
      await slow.close();
    }
  });
});
