import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

/** Instant search suggestions for the storefront search box. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const limit = request.nextUrl.searchParams.get("limit") ?? "6";
  if (q.length < 2) return NextResponse.json({ query: q, products: [], brands: [], categories: [] });
  try {
    const upstream = await proxyFetch(
      `${apiBase()}/catalog/search/suggestions?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(limit)}`,
      { cache: "no-store" },
    );
    const payload = await upstream.json().catch(() => ({ products: [], brands: [], categories: [] }));
    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json({ query: q, products: [], brands: [], categories: [] });
  }
}
