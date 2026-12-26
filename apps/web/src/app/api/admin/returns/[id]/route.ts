import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";
type Context = { params: Promise<{ id: string }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
export async function PATCH(request: NextRequest, context: Context) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ message: "Invalid return request ID." }, { status: 400 });
  try {
    const body = await request.json();
    const stepUp = request.headers.get("x-admin-step-up");
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    if (stepUp) headers["x-admin-step-up"] = stepUp;
    const upstream = await proxyFetch(`${apiBase()}/admin/returns/${id}/review`, {
      method: "PATCH", headers, body: JSON.stringify(body), cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch { return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 }); }
}
