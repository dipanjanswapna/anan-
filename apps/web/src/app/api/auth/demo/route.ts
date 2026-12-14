import { NextRequest, NextResponse } from "next/server";
import { demoLoginEnabled } from "@/lib/demo";
import { cookieSecure, isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";
import { revokeSession } from "@/lib/session-revoke";

// Session responses are per-user and must never be cached by a browser, proxy
// or CDN.
const NO_STORE = noStoreHeaders();

type DemoAccount = {
  phone: string;
  name: string;
  role: string;
  id: string;
  store?: { name: string; slug: string };
};

const demoAccounts: Record<string, DemoAccount> = {
  CUSTOMER: {
    phone: "+8801700000000",
    name: "ANAN Demo Shopper",
    role: "CUSTOMER",
    id: "demo-customer-001",
  },
  ADMIN: {
    phone: "+8801700000001",
    name: "ANAN Demo Admin",
    role: "ADMIN",
    id: "demo-admin-001",
  },
  SELLER: {
    phone: "+8801700000002",
    name: "ANAN Demo Seller",
    role: "SELLER",
    store: { name: "ANAN Demo Store", slug: "anan-demo-store" },
    id: "demo-seller-001",
  },
  RIDER: {
    phone: "+8801700000003",
    name: "ANAN Demo Rider",
    role: "STAFF",
    id: "demo-rider-001",
  },
};

const DEMO_ROLES = Object.keys(demoAccounts) as ("CUSTOMER" | "ADMIN" | "SELLER" | "RIDER")[];
type DemoRole = ("CUSTOMER" | "ADMIN" | "SELLER" | "RIDER");

/** Reject anything that is not a known demo role. */
function unsafeRole(value: unknown): DemoRole | null {
  if (typeof value !== "string") return null;
  if (!DEMO_ROLES.includes(value as DemoRole)) return null;
  return value as DemoRole;
}

function json(body: unknown, status: number): NextResponse {
  const response = NextResponse.json(body, { status });
  for (const [name, value] of Object.entries(NO_STORE)) response.headers.set(name, value);
  return response;
}

export async function GET() {
  return NextResponse.json(
    {
      enabled: demoLoginEnabled(),
      demo: true,
      accounts: DEMO_ROLES,
      message: demoLoginEnabled()
        ? "Demo sign-in is available in this environment."
        : "Demo sign-in is disabled in this environment.",
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  if (!demoLoginEnabled()) {
    return json(
      {
        authenticated: false,
        demo: true,
        message: "Demo sign-in is disabled in this environment.",
      },
      404,
    );
  }

  let role: DemoRole | null = null;
  try {
    const body = await request.json().catch(() => ({}));
    role = unsafeRole((body as { role?: unknown })?.role);
  } catch {
    role = null;
  }
  if (!role) {
    return json(
      {
        authenticated: false,
        demo: true,
        message: "A valid role is required: " + DEMO_ROLES.join(", ") + ".",
      },
      400,
    );
  }

  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    let upstream: Response;
    try {
      upstream = await fetch(`${apiBase}/auth/demo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role }),
        cache: "no-store",
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      return json({ message: "Upstream redirect not allowed." }, 502);
    }

    const payload = (await upstream.json().catch(() => ({}))) as {
      authenticated?: boolean;
      demo?: boolean;
      sessionToken?: string;
      expiresAt?: string;
      user?: { id: string; phone: string; name: string; role: string };
      message?: string;
      retryAfterSeconds?: number;
    };

    if (!upstream.ok || typeof payload.sessionToken !== "string") {
      const response = json(
        {
          authenticated: false,
          demo: true,
          message: payload.message ?? "Demo sign-in failed.",
          ...(payload.retryAfterSeconds ? { retryAfterSeconds: payload.retryAfterSeconds } : {}),
        },
        upstream.status,
      );
      if (upstream.status === 429) {
        const retryAfter = upstream.headers.get("retry-after");
        if (retryAfter) response.headers.set("Retry-After", retryAfter);
      }
      return response;
    }

    const { sessionToken: issuedToken, ...safePayload } = payload;
    const response = json(
      {
        ...safePayload,
        authenticated: true,
        demo: true,
        message: payload.message ?? "Signed in with the shared demo account.",
      },
      upstream.status,
    );

    const expiresAt = new Date(String(payload.expiresAt));
    response.cookies.set("anan_session", issuedToken, {
      httpOnly: true,
      secure: cookieSecure(request),
      sameSite: "lax",
      path: "/",
      ...(Number.isNaN(expiresAt.getTime()) ? {} : { expires: expiresAt }),
    });
    return response;
  } catch {
    return json(
      {
        authenticated: false,
        demo: true,
        message: "The authentication service is temporarily unavailable.",
      },
      503,
    );
  }
}

export async function DELETE(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return json({ message: "Cross-site request rejected." }, 403);
  }
  if (!demoLoginEnabled()) {
    return json(
      { message: "Demo sign-in is disabled in this environment." },
      404,
    );
  }
  const token = request.cookies.get("anan_session")?.value;
  const apiBase = process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1";
  if (!token) {
    const res = json({ demo: true, revoked: true, message: "Logged out of the shared demo account." }, 200);
    res.cookies.delete("anan_session");
    return res;
  }
  const result = await revokeSession(apiBase, token);
  if (!result.ok) {
    const status = result.reason === "timeout" ? 504 : result.reason === "network" ? 503 : 502;
    return json(
      {
        demo: true,
        revoked: false,
        retryable: true,
        message:
          result.reason === "timeout"
            ? "Sign-out timed out. Please retry."
            : result.reason === "network"
              ? "Sign-out could not reach the server. Please retry."
              : "Sign-out could not be confirmed. Please retry.",
      },
      status,
    );
  }
  const res = json({ demo: true, revoked: true, message: "Logged out of the shared demo account." }, 200);
  res.cookies.delete("anan_session");
  return res;
}