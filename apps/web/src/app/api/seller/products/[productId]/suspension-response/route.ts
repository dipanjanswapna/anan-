import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function POST(request: NextRequest, context: { params: Promise<{ productId: string }> }) {
  const { productId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(productId)) return NextResponse.json({ message: "Invalid product id." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Seller sign-in required." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { body = {}; }
  try {
    const upstream = await proxyFetch(`${apiBase()}/sellers/me/products/${productId}/suspension-response`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Seller service unavailable." }, { status: 503 });
  }
}