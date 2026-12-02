// Shared server-side session revocation helper used by both the OTP and demo
// logout routes. Keeps a single source of truth for revocation outcomes so the
// two routes cannot drift (see docs/known_issues.md).
export type RevokeResult =
  | { ok: true; alreadyInvalid: boolean }
  | { ok: false; reason: "timeout" | "network" | "server"; status?: number };

const TIMEOUT_MS = 15_000;

export async function revokeSession(apiBase: string, token: string): Promise<RevokeResult> {
  if (!token) return { ok: true, alreadyInvalid: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(`${apiBase}/auth/logout`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return { ok: false, reason: "server", status: upstream.status };
    }
    if (upstream.status === 401) {
      // Confirmed invalid/revoked/expired session by the API contract.
      return { ok: true, alreadyInvalid: true };
    }
    // 404 is NOT treated as success: it may indicate a missing/misconfigured
    // endpoint rather than an invalid session. Treat as unconfirmed failure.
    if (upstream.status === 404) {
      return { ok: false, reason: "server", status: upstream.status };
    }
    if (upstream.ok) {
      return { ok: true, alreadyInvalid: false };
    }
    if (upstream.status >= 500) {
      return { ok: false, reason: "server", status: upstream.status };
    }
    // Other 4xx: treat as already-invalid to avoid trapping the user.
    return { ok: true, alreadyInvalid: true };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "network" };
  } finally {
    clearTimeout(timer);
  }
}