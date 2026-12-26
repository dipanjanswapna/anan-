import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function GET(request: NextRequest) {
  const categoryId = request.nextUrl.searchParams.get("categoryId");
  if (!categoryId) return NextResponse.json([]);
  try {
    const upstream = await proxyFetch(`${apiBase()}/catalog/category-attributes?categoryId=${encodeURIComponent(categoryId)}`, {
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => []);
    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json([], { status: 503 });
  }
}
