import { NextRequest, NextResponse } from "next/server";

/**
 * Local/demo sign-in bridge. Issues the same HttpOnly session cookie as the
 * OTP flow so every screen behaves exactly as it does for a real customer.
 * Disabled in production unless ANAN_DEMO_LOGIN=true is set deliberately.
 */
const demoEnabled = () =>
  process.env.ANAN_DEMO_LOGIN === "true" ||
  (process.env.NODE_ENV !== "production" && process.env.ANAN_DEMO_LOGIN !== "false");

export async function GET() {
  return NextResponse.json({ enabled: demoEnabled() });
}

export async function POST(request: NextRequest) {
  if (!demoEnabled()) return NextResponse.json({ message: "Not found." }, { status: 404 });

  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
  try {
    const body = await request.json().catch(() => ({}));
    const upstream = await fetch(`${apiBase}/auth/demo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: body?.role }),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({ message: "Demo sign-in is unavailable." }));
    if (!upstream.ok || typeof payload.sessionToken !== "string") {
      return NextResponse.json(payload, { status: upstream.status });
    }
    const { sessionToken, ...safePayload } = payload;
    const response = NextResponse.json(safePayload, { status: upstream.status });
    response.cookies.set("anan_session", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: new Date(payload.expiresAt),
    });
    return response;
  } catch {
    return NextResponse.json({ message: "The authentication service is temporarily unavailable." }, { status: 503 });
  }
}
