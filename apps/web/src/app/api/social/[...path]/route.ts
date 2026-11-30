import { NextRequest, NextResponse } from "next/server";

type Context = { params: Promise<{ path: string[] }> };
const apiBase = () => process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
const safeSegment = (value: string) => /^[a-zA-Z0-9_-]{1,64}$/.test(value);

async function forward(request: NextRequest, context: Context, method: "GET" | "POST" | "PATCH") {
  const { path } = await context.params;
  const key = path.join("/");
  let upstreamPath: string | null = null;
  let protectedRoute = false;
  let hasBody = false;

  if (method === "GET") {
    if (key === "posts") upstreamPath = "/social/posts";
    else if (key === "reels") upstreamPath = "/social/reels";
    else if (key === "explore") upstreamPath = "/social/explore";
    else if (key === "following") { upstreamPath = "/social/feed/following"; protectedRoute = true; }
    else if (key === "shop/highlights") upstreamPath = "/social/shop/highlights";
    else if (key === "products") upstreamPath = "/catalog/products";
    else if (key === "me/profile") { upstreamPath = "/creators/me/profile"; protectedRoute = true; }
    else if (key === "me/posts") { upstreamPath = "/creators/me/posts"; protectedRoute = true; }
    else if (key === "me/analytics") { upstreamPath = "/creators/me/analytics"; protectedRoute = true; }
    else if (key === "me/blocks") { upstreamPath = "/creators/me/blocks"; protectedRoute = true; }
    else if (key === "saved") { upstreamPath = "/social/saved"; protectedRoute = true; }
    else if (key === "notifications") { upstreamPath = "/social/notifications"; protectedRoute = true; }
    else if (key === "admin/posts") { upstreamPath = "/admin/social/posts"; protectedRoute = true; }
    else if (key === "admin/reports") { upstreamPath = "/admin/social/reports"; protectedRoute = true; }
    else if (key === "admin/comments") { upstreamPath = "/admin/social/comments"; protectedRoute = true; }
    else if (path.length === 2 && path[0] === "creators" && safeSegment(path[1])) upstreamPath = "/creators/" + path[1] + "/stats";
    else if (path.length === 3 && path[0] === "creators" && safeSegment(path[1]) && path[2] === "block-status") { upstreamPath = "/creators/" + path[1] + "/block-status"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "posts" && safeSegment(path[1]) && path[2] === "comments") upstreamPath = "/social/posts/" + path[1] + "/comments";
    else if (path.length === 2 && path[0] === "posts" && safeSegment(path[1])) upstreamPath = "/social/posts/" + path[1];
  }

  if (method === "POST") {
    if (key === "me/profile") { upstreamPath = "/creators/me/profile"; protectedRoute = true; hasBody = true; }
    else if (key === "me/posts") { upstreamPath = "/creators/me/posts"; protectedRoute = true; hasBody = true; }
    else if (path.length === 3 && path[0] === "me" && path[1] === "posts" && ["upload", "complete"].includes(path[2])) { upstreamPath = "/creators/me/posts/" + path[2]; protectedRoute = true; hasBody = true; }
    else if (path.length === 4 && path[0] === "me" && path[1] === "posts" && safeSegment(path[2]) && path[3] === "preview") { upstreamPath = "/creators/me/posts/" + path[2] + "/preview"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "me" && path[1] === "posts" && safeSegment(path[2])) { upstreamPath = "/creators/me/posts/" + path[2] + "/submit"; protectedRoute = true; }
    else if (path.length === 4 && path[0] === "admin" && path[1] === "posts" && safeSegment(path[2]) && path[3] === "process-media") { upstreamPath = "/admin/social/posts/" + path[2] + "/process-media"; protectedRoute = true; }
    else if (path.length === 2 && path[0] === "posts" && safeSegment(path[1])) { upstreamPath = "/social/posts/" + path[1] + "/report"; protectedRoute = true; hasBody = true; }
    else if (path.length === 3 && path[0] === "posts" && safeSegment(path[1]) && path[2] === "like") { upstreamPath = "/social/posts/" + path[1] + "/like"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "posts" && safeSegment(path[1]) && path[2] === "save") { upstreamPath = "/social/posts/" + path[1] + "/save"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "posts" && safeSegment(path[1]) && path[2] === "comments") { upstreamPath = "/social/posts/" + path[1] + "/comments"; protectedRoute = true; hasBody = true; }
    else if (path.length === 3 && path[0] === "posts" && safeSegment(path[1]) && path[2] === "view") { upstreamPath = "/social/posts/" + path[1] + "/view"; }
    else if (path.length === 3 && path[0] === "posts" && safeSegment(path[1]) && path[2] === "share") { upstreamPath = "/social/posts/" + path[1] + "/share"; }
    else if (path.length === 2 && path[0] === "creators" && safeSegment(path[1])) { upstreamPath = "/creators/" + path[1] + "/block"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "creators" && safeSegment(path[1]) && path[2] === "follow") { upstreamPath = "/creators/" + path[1] + "/follow"; protectedRoute = true; }
  }

  if (method === "PATCH") {
    if (path.length === 2 && path[0] === "creators" && safeSegment(path[1])) { upstreamPath = "/creators/" + path[1] + "/unblock"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "creators" && safeSegment(path[1]) && path[2] === "unfollow") { upstreamPath = "/creators/" + path[1] + "/unfollow"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "notifications" && safeSegment(path[1]) && path[2] === "read") { upstreamPath = "/social/notifications/" + path[1] + "/read"; protectedRoute = true; }
    else if (path.length === 3 && path[0] === "admin" && path[1] === "posts" && safeSegment(path[2])) { upstreamPath = "/admin/social/posts/" + path[2] + "/review"; protectedRoute = true; hasBody = true; }
    else if (path.length === 3 && path[0] === "admin" && path[1] === "reports" && safeSegment(path[2])) { upstreamPath = "/admin/social/reports/" + path[2] + "/review"; protectedRoute = true; hasBody = true; }
    else if (path.length === 3 && path[0] === "admin" && path[1] === "comments" && safeSegment(path[2])) { upstreamPath = "/admin/social/comments/" + path[2] + "/review"; protectedRoute = true; hasBody = true; }
  }

  if (!upstreamPath) return NextResponse.json({ message: "Not found." }, { status: 404 });
  const token = request.cookies.get("anan_session")?.value;
  if (protectedRoute && !token) return NextResponse.json({ message: "Please sign in to continue." }, { status: 401 });

  try {
    const body = hasBody ? await request.json() : undefined;
    const url = new URL(apiBase() + upstreamPath);
    if (method === "GET") request.nextUrl.searchParams.forEach((value, name) => url.searchParams.set(name, value));
    const upstream = await fetch(url, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const payload = await upstream.json().catch(() => ({}));
    const response = NextResponse.json(payload, { status: upstream.status });
    if (upstream.status === 401) response.cookies.delete("anan_session");
    return response;
  } catch {
    return NextResponse.json({ message: "Social Studio is temporarily unavailable." }, { status: 503 });
  }
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
