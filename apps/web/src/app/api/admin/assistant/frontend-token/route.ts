import { NextRequest, NextResponse } from "next/server";
import { adminRateLimiter, currentAdmin, jsonError, openUIServerError } from "@/lib/openui-admin";
import { getOpenUIClient, OpenUINotConfiguredError } from "@/lib/openui-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const rateLimiter = adminRateLimiter(20, 60_000);

/**
 * Mints a short-lived frontend token for the signed-in Admin so the browser can
 * list and read that Admin's own OpenUI Cloud conversation threads.
 */
export async function POST(request: NextRequest) {
  const session = await currentAdmin(request);
  if (!session.ok) return session.response;

  if (!rateLimiter.allow(session.userId)) {
    return jsonError(429, "rate_limited", "Too many token requests. Wait a minute and try again.", "429");
  }

  try {
    const { token, expires_at } = await getOpenUIClient().createFrontendToken(
      { userId: session.userId },
      { signal: request.signal },
    );
    return NextResponse.json(
      { token, expires_at },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    if (error instanceof OpenUINotConfiguredError) {
      return jsonError(503, "not_configured", error.message, "503");
    }
    if (request.signal.aborted) {
      return jsonError(408, "request_cancelled", "The request was cancelled.", "408");
    }
    const detail = openUIServerError(error);
    return jsonError(detail.status, "openui_error", detail.message, detail.code);
  }
}
