import { proxyFetch } from "@/lib/proxy-fetch";
import { NextRequest, NextResponse } from "next/server";

const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";

export async function POST(request: NextRequest) {
  const token = request.cookies.get("anan_session")?.value;
  if (!token) return NextResponse.json({ message: "Administrator sign-in required." }, { status: 401 });
  let body: { task?: string; imageUrl?: string; imageBase64?: string };
  try { body = await request.json(); } catch { body = {}; }
  try {
    const upstream = await proxyFetch(`${apiBase()}/admin/tools/jobs/image`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ task: body?.task === "moderate" ? "moderate" : "inspect", imageUrl: body?.imageUrl, imageBase64: body?.imageBase64 }),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Admin service unavailable." }, { status: 503 });
  }
}
