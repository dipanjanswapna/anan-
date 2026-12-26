import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const days = new URL(request.url).searchParams.get("days");
  const query = days && /^\d{1,3}$/.test(days) ? `?days=${days}` : "";
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/analytics${query}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}
