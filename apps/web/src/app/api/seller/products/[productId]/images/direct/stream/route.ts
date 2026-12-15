import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function POST(request: NextRequest, context: { params: Promise<{ productId: string }> }) {
  const { productId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(productId)) return NextResponse.json({ message: "Invalid product id." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Seller sign-in required." }, { status: 401 });
  const body = request.body;
  if (!body) return NextResponse.json({ message: "Image data is required." }, { status: 400 });
  const url = new URL(`${apiBase()}/sellers/me/products/${productId}/images/direct/stream`);
  for (const [key, value] of new URL(request.url).searchParams.entries()) url.searchParams.append(key, value);
  const contentType = request.headers.get("content-type");
  const contentLength = request.headers.get("content-length");
  try {
    // Forward the body as a stream so the proxy never holds the whole image in memory.
    const upstream = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(contentType ? { "content-type": contentType } : {}),
        ...(contentLength ? { "content-length": contentLength } : {}),
      },
      body,
      duplex: "half",
      cache: "no-store",
    } as RequestInit & { duplex: "half" });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Seller service unavailable." }, { status: 503 });
  }
}
