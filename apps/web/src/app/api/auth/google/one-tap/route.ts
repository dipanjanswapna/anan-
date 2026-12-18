import { NextRequest, NextResponse } from "next/server";
import { cookieSecure, isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

/**
 * Browser bridge for Google One Tap sign-in.
 *
 * The page sends only the Google ID token. The API verifies it, creates or
 * links the ANAN account and returns an opaque session token; this route keeps
 * that token in the httpOnly `anan_session` cookie.
 */
function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  const raw = await request.text();
  if (raw.length > 20_000) return json({ message: "Request body too large." }, 413);
  let body: unknown = {};
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ message: "Invalid JSON body." }, 400);
    }
  }

  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 75_000);
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBase}/auth/google/one-tap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
  } catch {
    return json({ message: "The authentication service is temporarily unavailable." }, 503);
  } finally {
    clearTimeout(timeout);
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    return json({ message: "Upstream redirect not allowed." }, 502);
  }
  const payload = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof payload.sessionToken !== "string") {
    return json(payload, upstream.status);
  }
  const { sessionToken: issued, ...safe } = payload;
  const response = json(safe, upstream.status);
  const expiresAt = new Date(String(payload.expiresAt));
  response.cookies.set("anan_session", issued, {
    httpOnly: true,
    secure: cookieSecure(request),
    sameSite: "lax",
    path: "/",
    ...(Number.isNaN(expiresAt.getTime()) ? {} : { expires: expiresAt }),
  });
  return response;
}
