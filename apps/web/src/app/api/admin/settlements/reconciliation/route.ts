import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/settlements/reconciliation`, {
      headers: { authorization: `Bearer ${token}` }, cache: "no-store",
    });
    return NextResponse.json(await upstream.json().catch(() => ({})), { status: upstream.status });
  } catch {
    return NextResponse.json({ message: "Reconciliation service is temporarily unavailable. / হিসাব মেলানোর সেবা এখন পাওয়া যাচ্ছে না।" }, { status: 503 });
  }
}
