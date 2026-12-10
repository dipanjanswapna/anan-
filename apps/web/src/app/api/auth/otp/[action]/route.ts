import { NextRequest, NextResponse } from "next/server";
import { cookieSecure, isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";
import { revokeSession } from "@/lib/session-revoke";

const allowedActions = new Set(["request", "verify", "logout"]);

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ action: string }> },
) {
  const { action } = await context.params;
  if (!allowedActions.has(action)) {
    return json({ message: "Not found." }, 404);
  }
  if (!isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }

  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

  if (action === "logout") {
    const sessionToken = request.cookies.get("anan_session")?.value;
    if (!sessionToken) {
      const res = json({ authenticated: false, revoked: true, message: "No active session." }, 200);
      res.cookies.delete("anan_session");
      return res;
    }
    const result = await revokeSession(apiBase, sessionToken);
    if (!result.ok) {
      const status = result.reason === "timeout" ? 504 : result.reason === "network" ? 503 : 502;
      // Do not clear the cookie or claim success when revocation is unconfirmed.
      return json(
        {
          authenticated: true,
          revoked: false,
          retryable: true,
          message:
            result.reason === "timeout"
              ? "Sign-out timed out. Please retry."
              : result.reason === "network"
                ? "Sign-out could not reach the server. Please retry."
                : "Sign-out could not be confirmed. Please retry.",
        },
        status,
      );
    }
    const res = json(
      { authenticated: false, revoked: true, alreadyInvalid: result.alreadyInvalid, message: "You have been signed out." },
      200,
    );
    res.cookies.delete("anan_session");
    return res;
  }

  try {
    const sessionToken = request.cookies.get("anan_session")?.value;
    let body: unknown = {};
    if (action !== "logout") {
      const raw = await request.text();
      if (raw.length > 1_000_000) {
        return json({ message: "Request body too large." }, 413);
      }
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return json({ message: "Invalid JSON body." }, 400);
      }
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    let upstream: Response;
    try {
      upstream = await fetch(`${apiBase}/auth/${action === "logout" ? "logout" : `otp/${action}`}`, {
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
    } finally {
      clearTimeout(timeout);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      return json({ message: "Upstream redirect not allowed." }, 502);
    }
    const payload = await upstream.json().catch(() => ({ message: "Unable to process the request." }));
    if (!upstream.ok || action !== "verify" || typeof payload.sessionToken !== "string") {
      const response = json(payload, upstream.status);
      if (action === "logout" && sessionToken) response.cookies.delete("anan_session");
      return response;
    }
    const { sessionToken: issuedToken, ...safePayload } = payload;
    const response = json(safePayload, upstream.status);
    const expiresAt = new Date(String(payload.expiresAt));
    response.cookies.set("anan_session", issuedToken, {
      httpOnly: true,
      secure: cookieSecure(request),
      sameSite: "lax",
      path: "/",
      ...(Number.isNaN(expiresAt.getTime()) ? {} : { expires: expiresAt }),
    });
    return response;
  } catch {
    return json({ message: "The authentication service is temporarily unavailable." }, 503);
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ action: string }> },
) {
  const { action } = await context.params;
  if (action !== "session") return json({ message: "Not found." }, 404);
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return json({ authenticated: false }, 401);
  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    let upstream: Response;
    try {
      // Forward the real device and network so the session row records them,
      // not the Next server's loopback address.
      const userAgent = request.headers.get("user-agent");
      const forwardedFor = request.headers.get("x-forwarded-for");
      upstream = await fetch(`${apiBase}/auth/session`, {
        headers: {
          authorization: `Bearer ${token}`,
          ...(userAgent ? { "user-agent": userAgent } : {}),
          ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
        },
        cache: "no-store",
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      return json({ message: "Upstream redirect not allowed." }, 502);
    }
    const payload = await upstream.json().catch(() => ({ authenticated: false }));
    const response = json(payload, upstream.status);
    if (!upstream.ok) response.cookies.delete("anan_session");
    return response;
  } catch {
    return json({ message: "The authentication service is temporarily unavailable." }, 503);
  }
}
