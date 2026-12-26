import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ userId: string }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function POST(request: NextRequest, context: Context) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const { userId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(userId)) return NextResponse.json({ message: "Invalid customer ID." }, { status: 400 });
  const body = await request.json().catch(() => ({}));
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/membership/customers/${userId}/points`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ points: body.points, reason: body.reason }),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Membership service is temporarily unavailable." }, { status: 503 });
  }
}
