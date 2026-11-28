"use client";

import { useEffect, useState } from "react";

type Stats = { followers: number; publishedPosts: number; likes: number; following: boolean };

export default function CreatorFollowButton({ handle }: { handle: string }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/social/creators/${encodeURIComponent(handle)}`)
      .then((response) => response.ok ? response.json() : null)
      .then((value: Stats | null) => { if (active && value) setStats(value); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [handle]);

  async function toggle() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/social/creators/${encodeURIComponent(handle)}/${stats?.following ? "unfollow" : "follow"}`, { method: stats?.following ? "PATCH" : "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message ?? "Sign in to follow this creator.");
      setStats((current) => current ? { ...current, following: Boolean(data.following), followers: Math.max(0, current.followers + (data.following ? 1 : -1)) } : current);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update follow status."); }
    finally { setBusy(false); }
  }

  return <div className="mt-5 flex flex-wrap items-center gap-3">
    <button onClick={() => void toggle()} disabled={busy || !stats} className="rounded-xl bg-[#7434df] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy ? "Please wait…" : stats?.following ? "Following · Unfollow" : "Follow creator"}</button>
    <span className="text-xs text-[#81758f]">{stats?.followers ?? "—"} followers · {stats?.publishedPosts ?? "—"} posts · {stats?.likes ?? "—"} likes</span>
    {message ? <p role="status" className="w-full text-xs text-[#9a5368]">{message}</p> : null}
  </div>;
}
