"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bookmark } from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";
import type { FeedPost } from "@/components/social/social-ui";

type Saved = { post: Pick<FeedPost, "id" | "mediaType" | "mediaUrl" | "caption" | "creator" | "products"> };

export default function SavedPostsPage() {
  const [items, setItems] = useState<Saved[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetch("/api/social/saved", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.message ?? "Sign in to view saved posts.");
        setItems(Array.isArray(data) ? data : []);
        setState("ready");
      })
      .catch((error: Error) => {
        setMessage(error.message);
        setState("error");
      });
  }, []);

  return (
    <SocialShell>
      <div className="mx-auto w-full max-w-[1000px] px-3 py-5 sm:px-5">
        <header className="flex items-center gap-2">
          <Bookmark className="text-brand-600" size={20} aria-hidden />
          <h1 className="text-xl font-extrabold tracking-[-.4px] text-[#282C3F]">Saved</h1>
        </header>
        <p className="mt-1 text-[12px] text-[#94969F]">Only you can see what you save.</p>

        {state === "loading" ? (
          <div className="mt-4 grid grid-cols-3 gap-1 sm:gap-2">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="aspect-square animate-pulse rounded-sm bg-[#F5F5F6] sm:rounded-[4px]" />
            ))}
          </div>
        ) : state === "error" ? (
          <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
            <p className="text-sm font-extrabold text-[#282C3F]">{message}</p>
            <div className="mt-4 flex justify-center gap-2">
              <Link href="/login" className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Sign in</Link>
              <Link href="/social" className="rounded-[4px] border border-[#D4D5D9] px-4 py-2 text-xs font-bold text-[#535766]">Browse feed</Link>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
            <p className="text-sm font-extrabold text-[#282C3F]">Nothing saved yet</p>
            <p className="mt-1.5 text-[12px] text-[#94969F]">Tap the bookmark on any creator post to keep it here.</p>
            <Link href="/social" className="mt-4 inline-flex rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Find something to save</Link>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-3 gap-1 sm:gap-2">
            {items.map(({ post }) => (
              <Link key={post.id} href={`/social/p/${post.id}`} className="group relative aspect-square overflow-hidden rounded-sm bg-[#14161F] sm:rounded-[4px]">
                {post.mediaType === "IMAGE" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={post.mediaUrl} alt={post.caption ?? "Saved creator post"} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                ) : (
                  <video src={post.mediaUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                )}
                <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-6 text-[10px] font-bold text-white">
                  @{post.creator.handle}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </SocialShell>
  );
}
