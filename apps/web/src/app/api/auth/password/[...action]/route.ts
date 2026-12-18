import { NextRequest, NextResponse } from "next/server";
import { cookieSecure, isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

/**
 * Browser bridge for password sign-in, sign-up and identity changes.
 *
 * The API issues an opaque session token; this route keeps it in an httpOnly
 * cookie and never returns it to page JavaScript. Only the listed paths exist,
 * so the route cannot be used as an open proxy for the API.
 */
const ALLOWED: Record<string, string> = {
  "signup": "/auth/signup",
  "login": "/auth/login",
  "admin/login/mfa": "/auth/admin/login/mfa",
  "admin/totp/setup/begin": "/auth/admin/totp/setup/begin",
  "admin/totp/setup/confirm": "/auth/admin/totp/setup/confirm",
  "reset/request": "/auth/password/reset/request",
  "reset": "/auth/password/reset",
  "phone/request": "/auth/phone/request",
  "phone/verify": "/auth/phone/verify",
  "phone/change": "/auth/phone/change",
  "email/add": "/auth/email/add",
  "email/verify/request": "/auth/email/verify/request",
  "email/verify": "/auth/email/verify",
};

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string[] }> }) {
  if (!isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  const { action } = await context.params;
  const upstreamPath = ALLOWED[(action ?? []).join("/")];
  if (!upstreamPath) return json({ message: "Not found." }, 404);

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
  const sessionToken = request.cookies.get("anan_session")?.value;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 75_000);
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBase}${upstreamPath}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(sessionToken ? { authorization: `Bearer ${sessionToken}` } : {}),
      },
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

export async function GET(_request: NextRequest, context: { params: Promise<{ action: string[] }> }) {
  const { action } = await context.params;
  if ((action ?? []).join("/") !== "policy") return json({ message: "Not found." }, 404);
  return json({ verificationPolicy: process.env.OTP_VERIFICATION_POLICY === "ON_SIGNUP" ? "ON_SIGNUP" : "BEFORE_FIRST_PURCHASE" }, 200);
}
