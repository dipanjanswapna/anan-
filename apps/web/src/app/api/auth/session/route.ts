import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
import { noStoreHeaders } from "@/lib/same-origin";

/**
 * Tells the header whether a visitor is signed in, so the sign-in button can
 * turn into the account link. The session token stays in its httpOnly cookie
 * and is never returned to page JavaScript.
 */
const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return json({ signedIn: false });

  try {
    const response = await proxyFetch(`${apiBase()}/auth/session`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (response.status === 401) {
      const expired = json({ signedIn: false });
      expired.cookies.delete("anan_session");
      return expired;
    }
    if (!response.ok) return json({ signedIn: false });
    const payload = (await response.json()) as {
      authenticated?: boolean;
      user?: { name?: string | null; role?: string };
      session?: { expiresAt?: string };
    };
    if (!payload.authenticated || !payload.user) return json({ signedIn: false });
    return json({
      signedIn: true,
      name: (payload.user.name ?? "").trim() || "Shoppers",
      role: payload.user.role ?? "CUSTOMER",
      expiresAt: payload.session?.expiresAt ?? null,
    });
  } catch {
    return json({ signedIn: false });
  }
}
