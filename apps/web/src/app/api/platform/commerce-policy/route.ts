import { proxyFetch } from "@/lib/proxy-fetch";
import { NextResponse } from "next/server";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export async function GET() {
  try {
    const upstream = await proxyFetch(`${apiBase()}/platform/commerce-policy`, { cache: "no-store" });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, {
      status: upstream.status,
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return NextResponse.json({ message: "Commerce policy service unavailable." }, { status: 503 });
  }
}
