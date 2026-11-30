"use client";

import { useEffect, useState } from "react";

export default function BlockCreatorButton({ handle }: { handle: string }) {
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/social/creators/${encodeURIComponent(handle)}/block-status`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { blocked?: boolean } | null) => {
        if (active && data) setBlocked(Boolean(data.blocked));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [handle]);

  async function toggle() {
    setBusy(true);
    setMessage("");
    const response = await fetch(`/api/social/creators/${encodeURIComponent(handle)}`, { method: blocked ? "PATCH" : "POST" });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      setMessage("Sign in to block or unblock this creator.");
    } else if (response.ok) {
      setBlocked(Boolean(data.blocked));
      setMessage(data.blocked ? "Creator blocked. Their posts are hidden from your feed." : "Creator unblocked.");
    } else {
      setMessage(data.message ?? "Could not update block settings.");
    }
    setBusy(false);
  }

  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggle()}
        className="h-10 rounded-[4px] border border-[#F5F5F6] px-4 text-xs font-extrabold text-[#535766] disabled:opacity-50"
      >
        {busy ? "Please wait…" : blocked ? "Unblock creator" : "Block creator"}
      </button>
      {message ? <p role="status" className="mt-2 text-[11px] font-semibold text-[#94969F]">{message}</p> : null}
    </div>
  );
}
