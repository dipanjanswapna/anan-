import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string; itemId: string }> }) {
  const { id, itemId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !/^[a-zA-Z0-9_-]{1,64}$/.test(itemId)) return NextResponse.json({ message: "Invalid id." }, { status: 400 });
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/products/${id}/review-items/${itemId}/resolve`, {
      method: "POST",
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