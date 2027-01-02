import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "সাইন ইন করুন।" }, { status: 401 });
  const upstream = await proxyFetch(`${apiBase()}/sellers/me/shop/my-shops`, {
    headers: { authorization: `Bearer ${token}` }, cache: "no-store",
  }).catch(() => null);
  if (!upstream) return NextResponse.json({ ownShop: null, staffShops: [] });
  return NextResponse.json(await upstream.json().catch(() => ({ ownShop: null, staffShops: [] })), { status: upstream.status });
}
