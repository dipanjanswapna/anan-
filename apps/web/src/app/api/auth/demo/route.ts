import { NextRequest, NextResponse } from "next/server";
import { demoLoginEnabled } from "@/lib/demo";
import { isSameOriginRequest, noStoreHeaders } from "@/lib/same-origin";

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
    phone: "01700000000",
    name: "ANAN Demo Shopper",
    role: "CUSTOMER",
    id: "demo-customer-001",
  },
  ADMIN: {
    phone: "01700000001",
    name: "ANAN Demo Admin",
    role: "ADMIN",
    id: "demo-admin-001",
  },
  SELLER: {
    phone: "01700000002",
    name: "ANAN Demo Seller",
    role: "SELLER",
    store: { name: "ANAN Demo Store", slug: "anan-demo-store" },
    id: "demo-seller-001",
  },
};

const DEMO_ROLES = Object.keys(demoAccounts) as ("CUSTOMER" | "ADMIN" | "SELLER")[];
type DemoRole = ("CUSTOMER" | "ADMIN" | "SELLER");

/** Reject anything that is not a known demo role.
 *
 * This is the same whitelist the API DTO enforces via `@IsIn(DEMO_ROLES)`, so
 * a request that passes the web bridge cannot bypass role validation just by
 * talking directly to the API. */
function unsafeRole(value: unknown): DemoRole | null {
  if (typeof value !== "string") return null;
  if (!DEMO_ROLES.includes(value as DemoRole)) return null;
  return value as DemoRole;
}

export async function GET() {
  return NextResponse.json(
    {
      enabled: demoLoginEnabled(),
      demo: true,
      accounts: DEMO_ROLES,
      message:
        demoLoginEnabled()
          ? "Mock demo auth available (API unavailable)."
          : "Mock demo auth disabled.",
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ message: "Cross-site request rejected." }, { status: 403, headers: NO_STORE });
  }
  if (!demoLoginEnabled()) {
    return NextResponse.json(
      {
        authenticated: false,
        demo: true,
        message: "Mock demo sign-in is disabled in this environment.",
      },
      { status: 404, headers: NO_STORE },
    );
  }

  try {
    const body = await request.json().catch(() => ({}));

    const role = unsafeRole(body.role);
    if (!role) {
      return NextResponse.json(
        {
          authenticated: false,
          demo: true,
          message:
            "A valid role is required: " +
            DEMO_ROLES.join(", ") +
            ".",
        },
        { status: 400 },
      );
    }

    const account = demoAccounts[role];
    if (!account) {
      return NextResponse.json(
        {
          authenticated: false,
          demo: true,
          message:
            "A valid role is required: " +
            DEMO_ROLES.join(", ") +
            ".",
        },
        { status: 400 },
      );
    }

    const sessionToken =
      "demo_" +
      role.toLowerCase() +
      "_" +
      account.id +
      "_" +
      Date.now().toString(36) +
      "_" +
      Math.random().toString(36).slice(2, 11);

    const expiresAt = new Date(
      Date.now() + 30 * 24 * 60 * 60 * 1000,
    ).toISOString();

    const res = NextResponse.json({
      authenticated: true,
      demo: true,
      sessionToken,
      expiresAt,
      user: {
        id: account.id,
        phone: account.phone,
        name: account.name,
        role: account.role,
      },
      message:
        "Signed in with the shared demo account (" +
        role +
        "). No real payment, SMS, or order was created for this session.",
    });
    res.cookies.set("anan_session", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: new Date(expiresAt),
    });
    for (const [name, value] of Object.entries(NO_STORE)) res.headers.set(name, value);

    return res;
  } catch {
    return NextResponse.json(
      {
        authenticated: false,
        demo: true,
        message: "Mock demo sign-in failed.",
      },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  if (!demoLoginEnabled()) {
    return NextResponse.json(
      {
        message: "Mock demo sign-in is disabled in this environment.",
      },
      { status: 404 },
    );
  }

  const res = NextResponse.json({
    demo: true,
    message: "Logged out of the shared demo account.",
  });
  // The Next.js Response cookie API rejects a delete call carrying a path-only
  // options object in this build. Prefer an already-expired cookie value so the
  // browser receives an explicit expiry instead of relying on path-only delete.
  res.cookies.set("anan_session", "", {
    path: "/",
    expires: new Date(0),
    maxAge: 0,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  for (const [name, value] of Object.entries(NO_STORE)) res.headers.set(name, value);
  return res;
}
