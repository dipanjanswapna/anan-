import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

/**
 * Browser bridge for two-step sign-in (TOTP) management.
 *
 * The session cookie stays the only credential; this route forwards it as a
 * bearer token to the API and returns the API answer untouched. Only the
 * listed actions exist, so the route cannot be used as an open proxy.
 */
const ACTIONS: Record<string, { method: "GET" | "POST"; path: string }> = {
  status: { method: "GET", path: "/auth/admin/totp/status" },
  begin: { method: "POST", path: "/auth/admin/totp/begin" },
  confirm: { method: "POST", path: "/auth/admin/totp/confirm" },
  disable: { method: "POST", path: "/auth/admin/totp/disable" },
  "recovery-codes/regenerate": { method: "POST", path: "/auth/admin/totp/recovery-codes/regenerate" },
};

async function forward(request: NextRequest, action: string) {
  const spec = ACTIONS[action];
  if (!spec) return json({ message: "Not found." }, 404);
  if (request.method !== spec.method) return json({ message: "Method not allowed." }, 405);
  if (spec.method === "POST" && !isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return json({ message: "Administrator sign-in required." }, 401);

  let body: unknown = undefined;
  if (spec.method === "POST") {
    const raw = await request.text();
    if (raw.length > 20_000) return json({ message: "Request body too large." }, 413);
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ message: "Invalid JSON body." }, 400);
      }
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 75_000);
  try {
    const forwarded = request.headers.get("x-forwarded-for");
    const upstream = await fetch(`${apiBase()}${spec.path}`, {
      method: spec.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(forwarded ? { "x-forwarded-for": forwarded } : {}),
        ...(spec.method === "POST" ? { "content-type": "application/json" } : {}),
      },
      ...(spec.method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return json({ message: "Upstream redirect not allowed." }, 502);
    }
    const payload = await upstream.json().catch(() => ({}));
    const response = json(payload, upstream.status);
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return json({ message: "The authentication service is temporarily unavailable." }, 503);
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ action: string[] }> }) {
  const { action } = await context.params;
  return forward(request, (action ?? []).join("/"));
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string[] }> }) {
  const { action } = await context.params;
  return forward(request, (action ?? []).join("/"));
}
