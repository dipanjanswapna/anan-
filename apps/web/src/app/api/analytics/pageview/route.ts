import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

/** Same-origin relay for anonymous storefront page views. */
export async function POST(request: NextRequest) {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ message: "Send JSON." }, { status: 415, headers: { "Cache-Control": "no-store" } });
  }
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > 2048) {
    return NextResponse.json({ message: "Invalid analytics payload." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  try {
    const upstream = await proxyFetch(`${apiBase()}/analytics/pageview`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(request.headers.get("user-agent") ? { "user-agent": request.headers.get("user-agent") as string } : {}) },
      body: raw,
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Analytics service unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
