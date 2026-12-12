import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

/**
 * Same-origin bridge to the API payment routes.
 *
 * The session token lives in an HttpOnly cookie, so the browser never calls the
 * API directly. Only the two customer-facing operations are exposed here:
 * availability, order payment status, and starting a hosted checkout session.
 * The provider callback is deliberately NOT proxied: the buyer returns to the
 * API callback route directly, which executes and verifies the payment before
 * bouncing the browser to the web result page.
 */

type Context = { params: Promise<{ path: string[] }> };

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;

function reply(payload: unknown, status: number): NextResponse {
  const response = NextResponse.json(payload, { status });
  for (const [name, value] of Object.entries(noStoreHeaders())) response.headers.set(name, value);
  response.headers.set("Vary", "Cookie");
  return response;
}

async function upstream(path: string, init: RequestInit): Promise<NextResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(`${apiBase()}${path}`, {
      ...init,
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      return reply({ message: "Upstream redirect not allowed." }, 502);
    }
    const payload = await response.json().catch(() => ({}));
    const result = reply(payload, response.status);
    if (response.status === 401) result.cookies.delete("anan_session");
    return result;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return reply({ message: "The payment service timed out." }, 504);
    }
    return reply({ message: "The payment service is temporarily unavailable." }, 503);
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: NextRequest, context: Context) {
  const { path } = await context.params;
  if (path.length === 1 && path[0] === "availability") {
    return upstream("/payments/bkash/availability", { method: "GET" });
  }
  if (path.length === 2 && path[0] === "orders" && idPattern.test(path[1])) {
    const token = request.cookies.get("anan_session")?.value;
    if (!token) return reply({ message: "Please sign in to continue." }, 401);
    return upstream(`/payments/bkash/orders/${path[1]}`, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
    });
  }
  return reply({ message: "Not found." }, 404);
}

export async function POST(request: NextRequest, context: Context) {
  if (!isSameOriginRequest(request)) return reply({ message: "Cross-site request rejected." }, 403);
  const { path } = await context.params;
  const regular = path.length === 1 && path[0] === "initiate";
  const preOrderAdvance = path.length === 3 && path[0] === "preorder" && idPattern.test(path[1] ?? "") && path[2] === "initiate";
  if (!regular && !preOrderAdvance) return reply({ message: "Not found." }, 404);

  const token = request.cookies.get("anan_session")?.value;
  if (!token) return reply({ message: "Please sign in to continue." }, 401);

  const raw = await request.text();
  if (raw.length > 1_000) return reply({ message: "Request body too large." }, 413);
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return reply({ message: "Invalid JSON body." }, 400);
  }
  const target = preOrderAdvance
    ? `/payments/bkash/preorder/${path[1]}/initiate`
    : "/payments/bkash/initiate";
  return upstream(target, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}
