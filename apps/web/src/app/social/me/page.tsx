"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, UserRound } from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";

export default function SocialProfileRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/social/me/profile", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json().catch(() => null)) as { handle?: string } | null;
      })
      .then((profile) => {
        if (cancelled) return;
        if (profile?.handle) router.replace(`/social/creators/${encodeURIComponent(profile.handle)}`);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <SocialShell>
      <div className="mx-auto grid w-full max-w-md place-items-center px-4 py-20 text-center">
        <Loader2 size={22} className="animate-spin text-brand-600" aria-hidden />
        <p className="mt-3 text-[12px] font-semibold text-[#94969F]">Opening your profile…</p>
        <div className="mt-5 flex flex-col gap-2 text-[11.5px] font-bold">
          <Link href="/social/creators" className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-4 py-2 text-[#535766]">
            <UserRound size={13} aria-hidden /> Browse creators
          </Link>
          <Link href="/social/creator" className="text-brand-700">No profile yet? Open Creator Studio</Link>
        </div>
      </div>
    </SocialShell>
  );
}
