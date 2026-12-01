"use client";

import { useState } from "react";
import { Flag } from "lucide-react";

export default function ReportCreatorButton({ handle }: { handle: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("SPAM");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/social/creators/${encodeURIComponent(handle)}/report`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason, details: details || undefined }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) { setMessage("Sign in to report this creator."); return; }
      setMessage(response.ok ? "Report sent to ANAN Trust & Safety." : data.message ?? "Could not send the report.");
      if (response.ok) { setDetails(""); setOpen(false); }
    } finally { setBusy(false); }
  }

  return (
    <span className="relative inline-block">
      <button type="button" onClick={() => setOpen((value) => !value)} className="inline-flex items-center gap-1 rounded-[4px] border border-[#F5F5F6] px-4 py-2 text-xs font-bold text-[#535766]">
        <Flag size={13} /> Report
      </button>
      {open ? (
        <div className="absolute right-0 z-20 mt-2 w-64 rounded-[4px] border border-[#EAEAEC] bg-white p-3 shadow-xl">
          <select value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Report reason" className="h-9 w-full rounded-[4px] border border-[#EAEAEC] px-2 text-[11px] font-semibold">
            <option value="SPAM">Spam</option><option value="HARASSMENT">Harassment</option><option value="HATE">Hate</option>
            <option value="COPYRIGHT">Copyright</option><option value="MISINFORMATION">Misinformation</option><option value="OTHER">Other</option>
          </select>
          <textarea value={details} onChange={(event) => setDetails(event.target.value)} rows={2} maxLength={1000} placeholder="What happened?" className="mt-2 w-full rounded-[4px] border border-[#EAEAEC] px-2 py-1.5 text-[11px]" />
          <button type="button" disabled={busy} onClick={() => void submit()} className="mt-2 w-full rounded-[4px] bg-brand-600 py-2 text-[11px] font-bold text-white disabled:opacity-50">{busy ? "Sending…" : "Send report"}</button>
          {message ? <p className="mt-1 text-[10px] text-[#94969F]">{message}</p> : null}
        </div>
      ) : null}
      {!open && message ? <span className="ml-2 text-[10px] text-[#94969F]">{message}</span> : null}
    </span>
  );
}
