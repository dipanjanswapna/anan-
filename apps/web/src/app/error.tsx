"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { captureClientError } from "@/lib/sentry-client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    captureClientError(error, { digest: error.digest });
  }, [error]);

  return (
    <main className="grid min-h-screen place-items-center bg-[#fcfbfe] px-5 py-16">
      <div className="w-full max-w-lg text-center">
        <div className="mx-auto grid h-20 w-20 place-items-center rounded-[4px] bg-[#fff3e8] text-[#bd6424]" aria-hidden>
          <AlertTriangle size={34} strokeWidth={1.5} />
        </div>
        <h1 className="mt-6 text-3xl font-extrabold tracking-[-1px] text-[#26183c]">কিছু একটা সমস্যা হয়েছে</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#8f849e]">ANAN-এর এই অংশটা লোড হয়নি। আবার চেষ্টা করুন — আপনার কার্ট ও অর্ডার ঠিক আছে।</p>
        {error.digest ? <p className="mt-3 text-[11px] font-semibold text-[#94969F]">Reference: ANAN-{error.digest.slice(0, 8).toUpperCase()}</p> : null}
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <button onClick={reset} className="inline-flex items-center rounded-xl bg-brand-600 px-5 py-3 text-xs font-bold text-white hover:bg-brand-700">আবার চেষ্টা করুন</button>
          <Link href="/" className="inline-flex items-center rounded-xl border border-[#e8e2f0] bg-white px-5 py-3 text-xs font-bold text-[#5e526d] hover:border-brand-300">হোমে ফিরুন</Link>
        </div>
      </div>
    </main>
  );
}
