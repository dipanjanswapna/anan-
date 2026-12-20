import { NextRequest } from "next/server";

const apiBase = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

/**
 * Proxies locally stored product media. The API keeps bytes on disk while no S3
 * bucket is configured; the browser only ever talks to this same-origin path,
 * so images load on a preview hostname without exposing the API port.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const key = path.map((part) => encodeURIComponent(part)).join("/");
  try {
    const upstream = await fetch(`${apiBase}/media/${key}`, { cache: "no-store" });
    if (!upstream.ok || !upstream.body) return new Response("Not found", { status: 404 });
    const headers = new Headers({
      "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "cache-control": upstream.headers.get("cache-control") ?? "public, max-age=31536000, immutable",
      "x-content-type-options": upstream.headers.get("x-content-type-options") ?? "nosniff",
    });
    for (const name of ["content-disposition", "content-security-policy"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: 200, headers });
  } catch {
    return new Response("Media service unavailable", { status: 503 });
  }
}
