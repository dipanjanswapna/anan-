import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

type Context = { params: Promise<{ sellerOrderId: string }> };

export async function PATCH(request: NextRequest, context: Context) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const { sellerOrderId } = await context.params;
  try {
    const body = await request.json().catch(() => ({}));
    const upstream = await proxyFetch(`${apiBase()}/admin/settlements/money-split/${encodeURIComponent(sellerOrderId)}/courier-cost`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json({ message: "Courier cost service is temporarily unavailable." }, { status: 503 });
  }
}
