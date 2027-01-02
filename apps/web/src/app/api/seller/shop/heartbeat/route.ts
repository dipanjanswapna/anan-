import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
export async function POST(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "সাইন ইন করুন।" }, { status: 401 });
  const upstream = await proxyFetch(`${apiBase()}/sellers/me/shop/heartbeat`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}", cache: "no-store",
  }).catch(() => null);
  if (!upstream) return NextResponse.json({ ok: false }, { status: 503 });
  return NextResponse.json(await upstream.json().catch(() => ({})), { status: upstream.status });
}
