import { NextRequest, NextResponse } from "next/server";
import { evaluateApiRequest } from "@/lib/api-guard";
import { noStoreHeaders } from "@/lib/same-origin";

/**
 * Applies the shared same-origin and request-body limit guard to every web API
 * route before a handler reads the body or forwards it upstream.
 */
export function middleware(request: NextRequest) {
  const result = evaluateApiRequest(request);
  if (result.ok) return NextResponse.next();
  return NextResponse.json(
    { message: result.message },
    { status: result.status, headers: noStoreHeaders() },
  );
}

export const config = {
  matcher: "/api/:path*",
};
