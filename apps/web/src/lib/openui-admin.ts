import { serverFetch } from "./server-fetch";
/** Server-side auth and error helpers shared by the Admin assistant API routes. */

import { NextRequest, NextResponse } from "next/server";
import { OpenUIApiError } from "@openuidev/server";
import { LocalRateLimiter } from "@/lib/openui-gateway";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export function errorBody(type: string, message: string, code: string) {
  return { error: { type, message, code } };
}

export function jsonError(status: number, type: string, message: string, code: string) {
  return NextResponse.json(errorBody(type, message, code), {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export type AdminSession = { ok: true; userId: string } | { ok: false; response: NextResponse };

/** Checks the signed-in NestJS session and requires the ADMIN role. */
export async function currentAdmin(request: NextRequest): Promise<AdminSession> {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) {
    return { ok: false, response: jsonError(401, "authentication_error", "Administrator sign-in required.", "401") };
  }
  try {
    const upstream = await serverFetch(`${apiBase()}/auth/session`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (upstream.status === 401 || upstream.status === 403) {
      return { ok: false, response: jsonError(401, "authentication_error", "Your session is not valid for this assistant. Sign in again.", "401") };
    }
    if (!upstream.ok) {
      return { ok: false, response: jsonError(503, "session_unavailable", "Admin sign-in could not be checked right now. Try again.", "503") };
    }
    const payload = (await upstream.json().catch(() => null)) as
      | { authenticated?: boolean; user?: { id?: string; role?: string } }
      | null;
    if (!payload?.authenticated || !payload.user?.id) {
      return { ok: false, response: jsonError(401, "authentication_error", "Administrator sign-in required.", "401") };
    }
    if (payload.user.role !== "ADMIN") {
      return { ok: false, response: jsonError(403, "permission_error", "Administrator access is required for this assistant.", "403") };
    }
    return { ok: true, userId: payload.user.id };
  } catch {
    return { ok: false, response: jsonError(503, "session_unavailable", "Admin sign-in could not be checked right now. Try again.", "503") };
  }
}

/** Per-Admin rate limit for the token route (the chat route has its own limiter). */
export function adminRateLimiter(limit = 20, windowMs = 60_000): LocalRateLimiter {
  return new LocalRateLimiter(limit, windowMs);
}

/** Keeps the provider's message as-is so the user sees plan, spend or key errors. */
export function openUIServerError(error: unknown): { status: number; message: string; code: string } {
  if (error instanceof OpenUIApiError) {
    const status = typeof error.status === "number" && error.status >= 400 && error.status <= 599 ? error.status : 502;
    return {
      status,
      message: error.message || "OpenUI Cloud request failed.",
      code: error.code || String(status),
    };
  }
  if (error instanceof Error) {
    return { status: 502, message: error.message || "OpenUI Cloud request failed.", code: "502" };
  }
  return { status: 502, message: "OpenUI Cloud request failed.", code: "502" };
}
