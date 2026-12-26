import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const params = new URLSearchParams();
  const productId = request.nextUrl.searchParams.get("productId");
  const tool = request.nextUrl.searchParams.get("tool");
  const limit = request.nextUrl.searchParams.get("limit");
  if (productId && /^[a-zA-Z0-9_-]{1,64}$/.test(productId)) params.set("productId", productId);
  if (tool && /^[a-z-]{2,40}$/.test(tool)) params.set("tool", tool);
  if (limit && /^\d{1,3}$/.test(limit)) params.set("limit", limit);
  const query = params.toString();
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/tools/history${query ? `?${query}` : ""}`, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}
