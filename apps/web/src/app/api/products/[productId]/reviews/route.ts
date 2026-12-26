import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

function validId(value: string) {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

export async function GET(request: NextRequest, context: { params: Promise<{ productId: string }> }) {
  const { productId } = await context.params;
  if (!validId(productId)) return NextResponse.json({ message: "Invalid product id." }, { status: 400 });
  try {
    const take = request.nextUrl.searchParams.get("take");
    const skip = request.nextUrl.searchParams.get("skip");
    const sort = request.nextUrl.searchParams.get("sort");
    const qs = new URLSearchParams();
    if (take) qs.set("take", take);
    if (skip) qs.set("skip", skip);
    if (sort) qs.set("sort", sort);
    const query = qs.toString() ? `?${qs.toString()}` : "";
    const upstream = await proxyFetch(`${apiBase()}/products/${productId}/reviews${query}`, { cache: "no-store" });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json({ message: "Reviews are temporarily unavailable." }, { status: 503 });
  }
}

/** Only a delivered buyer can post; the API enforces it and the cookie is the
 * only identity forwarded, never a client-supplied user id. */
export async function POST(request: NextRequest, context: { params: Promise<{ productId: string }> }) {
  const { productId } = await context.params;
  if (!validId(productId)) return NextResponse.json({ message: "Invalid product id." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Sign in to review this product." }, { status: 401 });
  try {
    const body = await request.json().catch(() => ({}));
    const upstream = await proxyFetch(`${apiBase()}/products/${productId}/reviews`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Reviews are temporarily unavailable." }, { status: 503 });
  }
}
