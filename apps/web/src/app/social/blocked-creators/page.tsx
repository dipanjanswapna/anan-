"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ShieldCheck, UserRound, UserRoundX } from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";

type Creator = { handle: string; displayName: string; avatarUrl?: string | null; blockedAt: string };

export default function BlockedCreatorsPage() {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const response = await fetch("/api/social/me/blocks", { cache: "no-store" });
      const data = await response.json().catch(() => []);
      if (!response.ok) {
        setMessage(data?.message ?? "Sign in to manage blocked creators.");
        return;
      }
      setCreators(Array.isArray(data) ? data : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function unblock(handle: string) {
    setBusy(handle);
    setMessage("");
    const response = await fetch(`/api/social/creators/${encodeURIComponent(handle)}`, { method: "PATCH" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setMessage(data?.message ?? "Could not unblock creator.");
    } else {
      setCreators((current) => current.filter((item) => item.handle !== handle));
      setMessage(`@${handle} has been unblocked.`);
    }
    setBusy("");
  }

  return (
    <SocialShell>
      <div className="mx-auto w-full max-w-3xl px-3 py-5 sm:px-5 sm:py-8">
        <Link href="/social" className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-brand-700">
          <ArrowLeft size={15} aria-hidden /> Back to Social
        </Link>

        <header className="mt-4 flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 shrink-0 text-brand-600" size={22} aria-hidden />
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-.5px] text-[#282C3F]">Blocked creators</h1>
            <p className="mt-1 text-[12px] leading-5 text-[#94969F]">
              Creators you block are hidden from your feed, Explore and search while you are signed in. You can unblock them at any time.
            </p>
          </div>
        </header>

        {message ? (
          <p role="status" className="mt-5 rounded-[4px] border border-[#EAEAEC] bg-[#FFF7F9] p-3 text-[12.5px] font-semibold text-[#535766]">
            {message}
            {creators.length === 0 && !loading ? (
              <Link href="/login" className="ml-2 font-extrabold text-brand-700">
                Sign in
              </Link>
            ) : null}
          </p>
        ) : null}

        {loading ? (
          <div className="mt-6 space-y-3">
            {[0, 1].map((row) => (
              <div key={row} className="h-16 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
            ))}
          </div>
        ) : creators.length === 0 ? (
          <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
            <UserRoundX className="mx-auto text-[#94969F]" size={28} aria-hidden />
            <p className="mt-3 text-sm font-extrabold text-[#282C3F]">No blocked creators</p>
            <p className="mt-1.5 text-[12px] text-[#94969F]">Creators you block will appear here.</p>
          </div>
        ) : (
          <ul className="mt-6 space-y-2.5">
            {creators.map((creator) => (
              <li
                key={creator.handle}
                className="flex items-center justify-between gap-3 rounded-[4px] border border-[#F5F5F6] bg-white p-3.5 sm:p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-[#F5F5F6] text-brand-600">
                    {creator.avatarUrl ? (
                      <img src={creator.avatarUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <UserRound size={18} aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-extrabold text-[#282C3F]">{creator.displayName}</span>
                    <span className="block truncate text-[11px] text-[#94969F]">@{creator.handle}</span>
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busy === creator.handle}
                  onClick={() => void unblock(creator.handle)}
                  className="shrink-0 rounded-[4px] border border-[#D4D5D9] px-3.5 py-2 text-[11px] font-extrabold text-brand-700 transition hover:border-brand-600 disabled:opacity-50"
                >
                  {busy === creator.handle ? "Please wait…" : "Unblock"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SocialShell>
  );
}
