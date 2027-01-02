import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const upstream = await proxyFetch(`${apiBase()}/admin/delivery-confirmation/queue`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  if (!upstream) return NextResponse.json({ message: "সেবা এখন পাওয়া যাচ্ছে না।" }, { status: 503 });
  return NextResponse.json(await upstream.json().catch(() => ({})), { status: upstream.status });
}
