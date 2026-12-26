import { serverFetch } from "./server-fetch";
import { cookies } from "next/headers";

/**
 * Server-side "who is signed in" check.
 *
 * The browser never sees the session token: it lives in the httpOnly
 * `anan_session` cookie. The API's /auth/session endpoint turns that token into
 * a name and a role, which the login pages need so a signed-in visitor is never
 * shown a sign-in form again.
 */
export type Viewer = { name: string; role: string; phone: string | null };

const apiBase = () => (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export async function currentViewer(): Promise<Viewer | null> {
  const token = (await cookies()).get("anan_session")?.value;
  if (!token) return null;
  try {
    const response = await serverFetch(`${apiBase()}/auth/session`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      authenticated?: boolean;
      user?: { name?: string | null; role?: string; phone?: string | null };
    };
    if (!payload.authenticated || !payload.user) return null;
    return {
      name: (payload.user.name ?? "").trim() || "Shoppers",
      role: payload.user.role ?? "CUSTOMER",
      phone: payload.user.phone ?? null,
    };
  } catch {
    return null;
  }
}

/** Where a role lands after sign-in. An explicit `next` always wins. */
export function homeForRole(role: string, nextPath?: string) {
  if (nextPath && nextPath !== "/account") return nextPath;
  if (role === "SELLER") return "/seller/dashboard";
  if (role === "ADMIN" || role === "STAFF") return "/admin";
  return "/account";
}
