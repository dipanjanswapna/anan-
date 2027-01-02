import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
export async function POST(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  try {
    const body = await request.json().catch(() => ({}));
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const stepUp = request.headers.get("x-admin-step-up");
    if (stepUp) headers["x-admin-step-up"] = stepUp;
    const upstream = await proxyFetch(`${apiBase()}/admin/settlements/adjustment`, {
      method: "POST", headers, body: JSON.stringify(body), cache: "no-store",
    });
    return NextResponse.json(await upstream.json().catch(() => ({})), { status: upstream.status });
  } catch {
    return NextResponse.json({ message: "Adjustment service is temporarily unavailable." }, { status: 503 });
  }
}
