"use client";

import { useState } from "react";

export function DigitalCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex items-stretch gap-2">
      <code className="flex-1 break-all rounded-[4px] border border-dashed border-[#03A685] bg-[#F2FBF8] px-3 py-2 text-sm font-extrabold tracking-wide text-[#0b6b56]">{code}</code>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch {
            setCopied(false);
          }
        }}
        className="rounded-[4px] border border-[#03A685] px-3 text-[11px] font-extrabold text-[#03A685] hover:bg-[#F2FBF8]"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
