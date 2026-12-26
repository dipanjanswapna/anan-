import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function GET(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const allowed = new URLSearchParams();
  for (const key of ["status", "search", "page", "limit"]) {
    const value = request.nextUrl.searchParams.get(key);
    if (value) allowed.set(key, value);
  }
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/settlements?${allowed.toString()}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Settlement service is temporarily unavailable." }, { status: 503 });
  }
}
