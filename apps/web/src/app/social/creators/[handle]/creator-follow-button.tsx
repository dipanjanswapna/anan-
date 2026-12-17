"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Stats = { followers: number; publishedPosts: number; likes: number; following: boolean };

export default function CreatorFollowButton({ handle }: { handle: string }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [signedIn, setSignedIn] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`/api/social/creators/${encodeURIComponent(handle)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("stats unavailable"))))
      .then((value: Stats) => {
        if (!active) return;
        setStats(value);
      })
      .catch(() => {
        if (active) setSignedIn(false);
      });
    return () => {
      active = false;
    };
  }, [handle]);

  async function toggle() {
    if (!stats) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/social/creators/${encodeURIComponent(handle)}${stats.following ? "/unfollow" : "/follow"}`, {
        method: stats.following ? "PATCH" : "POST",
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        setMessage("Sign in to follow this creator.");
        return;
      }
      if (!response.ok) throw new Error(data.message ?? "Could not update follow status.");
      const following = Boolean(data.following);
      setStats((current) => (current ? { ...current, following, followers: Math.max(0, current.followers + (following ? 1 : -1)) } : current));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update follow status.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy || !stats}
        className={`h-10 min-w-[132px] rounded-[4px] px-4 text-xs font-extrabold transition disabled:opacity-50 ${
          stats?.following ? "bg-[#F5F5F6] text-brand-700" : "bg-brand-600 text-white hover:bg-brand-700"
        }`}
      >
        {busy ? "Please wait…" : stats?.following ? "Following" : "Follow"}
      </button>
      <Link href="/products" className="inline-flex h-10 items-center rounded-[4px] border border-[#D4D5D9] px-4 text-xs font-extrabold text-[#535766]">
        Shop their picks
      </Link>
      {!signedIn && !message ? <p className="w-full text-[11px] font-semibold text-[#5F636E]">Sign in to follow this creator.</p> : null}
      {message ? <p role="status" className="w-full text-[11px] font-semibold text-[#C21847]">{message}</p> : null}
    </div>
  );
}
