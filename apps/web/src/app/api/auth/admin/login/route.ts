import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

/**
 * Email + password sign-in for administrators and staff.
 *
 * The API decides who is allowed in. This proxy only forwards the credentials
 * over the private network and turns the returned session token into the
 * HttpOnly `anan_session` cookie, so no token is ever readable by page
 * JavaScript.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  let body: { email?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ message: "Invalid JSON body." }, 400);
  }
  if (typeof body.email !== "string" || typeof body.password !== "string") {
    return json({ message: "Email and password are required." }, 400);
  }

  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBase}/auth/admin/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: body.email, password: body.password }),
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
  const payload = await upstream.json().catch(() => ({ message: "Unable to process the request." }));
  if (!upstream.ok || typeof payload.sessionToken !== "string") {
    return json(payload, upstream.status);
  }
  const { sessionToken, ...safePayload } = payload;
  const response = json(safePayload, upstream.status);
  const expiresAt = new Date(String(payload.expiresAt));
  response.cookies.set("anan_session", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    ...(Number.isNaN(expiresAt.getTime()) ? {} : { expires: expiresAt }),
  });
  return response;
}
