import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: noStoreHeaders() });
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return json({ message: "Administrator sign-in required." }, 401);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ message: "Invalid JSON body." }, 400); }

  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
  try {
    const upstream = await proxyFetch(`${apiBase}/auth/admin/step-up`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    return json(payload, upstream.status);
  } catch {
    return json({ message: "The authentication service is temporarily unavailable." }, 503);
  }
}