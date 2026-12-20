import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

async function forward(
  request: NextRequest,
  action: string[],
  method: "GET" | "POST",
): Promise<NextResponse> {
  if (method === "POST" && !isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return json({ message: "Please sign in to continue." }, 401);

  let upstreamPath: string;
  let body: unknown;
  const key = action.join("/");
  if (method === "GET" && key === "") {
    upstreamPath = "/auth/sessions";
  } else if (method === "POST" && key === "revoke-others") {
    upstreamPath = "/auth/sessions/revoke-others";
    body = {};
  } else if (method === "POST" && action.length === 2 && action[1] === "revoke" && /^[a-zA-Z0-9_-]{1,64}$/.test(action[0])) {
    upstreamPath = `/auth/sessions/${action[0]}/revoke`;
    body = {};
  } else {
    return json({ message: "Not found." }, 404);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBase()}${upstreamPath}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(method === "POST" ? { "content-type": "application/json" } : {}),
        ...(request.headers.get("user-agent") ? { "user-agent": request.headers.get("user-agent") as string } : {}),
        ...(request.headers.get("x-forwarded-for") ? { "x-forwarded-for": request.headers.get("x-forwarded-for") as string } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
  } catch {
    return json({ message: "The authentication service is temporarily unavailable." }, 503);
  } finally {
    clearTimeout(timeout);
  }
  if (upstream.status >= 300 && upstream.status < 400) return json({ message: "Upstream redirect not allowed." }, 502);
  const payload = await upstream.json().catch(() => ({}));
  return json(payload, upstream.status);
}

export async function GET(request: NextRequest, context: { params: Promise<{ action: string[] }> }) {
  const { action } = await context.params;
  return forward(request, action ?? [], "GET");
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string[] }> }) {
  const { action } = await context.params;
  return forward(request, action ?? [], "POST");
}
