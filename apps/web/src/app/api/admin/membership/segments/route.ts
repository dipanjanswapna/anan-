import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const segments = new Set(["ALL", "AT_RISK", "DORMANT"]);

export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const segment = request.nextUrl.searchParams.get("segment") ?? "ALL";
  const days = request.nextUrl.searchParams.get("days") ?? "30";
  const page = request.nextUrl.searchParams.get("page") ?? "1";
  if (!segments.has(segment) || !/^\d+$/.test(days) || !/^\d+$/.test(page)) {
    return NextResponse.json({ message: "Invalid membership segment filters." }, { status: 400 });
  }
  try {
    const query = new URLSearchParams({ segment, days, page });
    const upstream = await proxyFetch(`${apiBase()}/admin/membership/segments?${query.toString()}`, {
      headers: { authorization: `Bearer ${token}` }, cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}
