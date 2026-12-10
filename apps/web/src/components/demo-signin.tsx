"use client";

import { useRouter } from "next/navigation";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useState } from "react";

type DemoRole = "CUSTOMER" | "ADMIN" | "SELLER" | "RIDER";

const roleCopy: Record<DemoRole, { label: string; hint: string }> = {
  CUSTOMER: { label: "Demo customer", hint: "Cart, wishlist, orders" },
  ADMIN: { label: "Demo admin", hint: "Product review, returns" },
  SELLER: { label: "Demo seller", hint: "Products, orders, payouts" },
  RIDER: { label: "Demo rider", hint: "My deliveries, status updates" },
};

/**
 * Development convenience: one-tap sign-in with the seeded demo accounts.
 * The server refuses it in production, so this card simply reports that the
 * demo is unavailable if someone tries it on a deployed build.
 */
export function DemoSignIn({
  roles = ["CUSTOMER", "ADMIN", "SELLER"],
  nextPath = "/account",
}: {
  roles?: DemoRole[];
  nextPath?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<DemoRole | null>(null);
  const [error, setError] = useState("");

  async function signIn(role: DemoRole) {
    if (busy) return;
    setBusy(role);
    setError("");
    try {
      const response = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Demo sign-in is unavailable.");
      const target = role === "CUSTOMER" ? nextPath : role === "ADMIN" ? "/admin" : role === "RIDER" ? "/rider/dashboard" : "/seller/dashboard";
      router.replace(target);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Demo sign-in is unavailable.");
      setBusy(null);
    }
  }

  return (
    <section aria-label="Development demo sign-in" className="rounded-[4px] border border-dashed border-[#FFD9E2] bg-[#FFF7F9] p-4">
      <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#E6325C]">
        <Sparkles size={12} aria-hidden /> Development demo login
      </p>
      <p className="mt-1 text-[11px] leading-4 text-[#535766]">
        Skip the SMS step locally. These sign in to seeded demo accounts with a real session.
      </p>
      <div className="mt-3 grid gap-2">
        {roles.map((role) => (
          <button
            key={role}
            type="button"
            onClick={() => void signIn(role)}
            disabled={busy !== null}
            className="flex h-10 items-center justify-between gap-3 rounded-[4px] border border-[#EAEAEC] bg-white px-3 text-left transition hover:border-[#FF3F6C] hover:bg-[#FFF0F4] disabled:opacity-50"
          >
            <span className="min-w-0">
              <span className="block text-[11.5px] font-bold text-[#282C3F]">{roleCopy[role].label}</span>
              <span className="block text-[10px] text-[#94969F]">{roleCopy[role].hint}</span>
            </span>
            {busy === role ? (
              <LoaderCircle size={14} className="animate-spin text-[#FF3F6C]" aria-hidden />
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-[.06em] text-[#FF3F6C]">Enter</span>
            )}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-[11px] font-semibold text-[#FF5722]">
          {error}
        </p>
      ) : null}
    </section>
  );
}
