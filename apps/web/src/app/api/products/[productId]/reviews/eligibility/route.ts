import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function GET(request: NextRequest, context: { params: Promise<{ productId: string }> }) {
  const { productId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(productId)) {
    return NextResponse.json({ message: "Invalid product id." }, { status: 400 });
  }
  const token = request.cookies.get("anan_session")?.value;
  try {
    const upstream = await proxyFetch(`${apiBase()}/products/${productId}/reviews/eligibility`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json({ message: "Reviews are temporarily unavailable." }, { status: 503 });
  }
}
