import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ refundId: string }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

async function forward(request: NextRequest, context: Context, action: "verify" | "complete", body?: unknown) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const { refundId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(refundId)) return NextResponse.json({ message: "Invalid refund ID." }, { status: 400 });
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/payments/gateway-refunds/review/${refundId}/${action}`, {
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
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}

export async function POST(request: NextRequest, context: Context) {
  const body = await request.json().catch(() => ({}));
  const kind = String((body as { action?: string })?.action ?? "verify");
  if (kind === "complete") return forward(request, context, "complete", body);
  return forward(request, context, "verify", {});
}
