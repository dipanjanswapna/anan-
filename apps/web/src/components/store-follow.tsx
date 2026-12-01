"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, UserCheck, UserPlus } from "lucide-react";

export function StoreFollow({ sellerId, storeName, initialCount }: { sellerId: string; storeName: string; initialCount: number }) {
  const [following, setFollowing] = useState<boolean | null>(null);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch("/api/account/me/followed-stores", { cache: "no-store" });
        if (!response.ok) { if (alive) setFollowing(false); return; }
        const payload = await response.json();
        if (alive) setFollowing(Boolean(payload.stores?.some((store: { id: string }) => store.id === sellerId)));
      } catch { if (alive) setFollowing(false); }
    })();
    return () => { alive = false; };
  }, [sellerId]);

  async function toggle() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/account/me/followed-stores/${sellerId}`, {
        method: following ? "DELETE" : "POST",
        cache: "no-store",
      });
      if (response.status === 401) {
        window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not update follow.");
      const next = Boolean(payload.following);
      setFollowing(next);
      setCount((current) => Math.max(0, current + (next ? 1 : -1)));
      setMessage(next ? `You are following ${storeName}.` : "Store unfollowed.");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Could not update follow.");
    } finally { setBusy(false); }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy || following === null}
        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition disabled:opacity-60 ${following ? "border border-white/25 bg-white/10 text-white" : "bg-white text-[#3d2860] hover:bg-[#f6efff]"}`}
      >
        {busy || following === null ? <LoaderCircle size={14} className="animate-spin" /> : following ? <UserCheck size={14} /> : <UserPlus size={14} />}
        {following ? "Following" : "Follow store"}
        <span className="rounded-full bg-black/10 px-1.5 text-[10px] font-bold">{count}</span>
      </button>
      {message ? <p className="max-w-[220px] text-right text-[10px] text-white/70">{message}</p> : null}
    </div>
  );
}
