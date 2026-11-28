"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bookmark, Clapperboard } from "lucide-react";

type Saved = { post: { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption: string | null; creator: { handle: string; displayName: string }; products?: { product: { id: string; nameEn: string; slug: string } }[] } };

export default function SavedPostsPage() {
  const [items, setItems] = useState<Saved[]>([]);
  const [message, setMessage] = useState("Loading saved posts…");
  useEffect(() => {
    fetch("/api/social/saved").then(async response => {
      const data = await response.json().catch(() => []);
      if (!response.ok) throw new Error(data.message ?? "Sign in to view saved posts.");
      setItems(data); setMessage(data.length ? "" : "You have not saved any creator posts yet.");
    }).catch(error => setMessage(error instanceof Error ? error.message : "Could not load saved posts."));
  }, []);
  return <main className="min-h-screen bg-[#faf8ff]"><header className="border-b bg-white"><div className="container-shell flex h-16 items-center justify-between"><Link href="/social" className="font-bold text-[#7434df]">ANAN Social</Link><Link href="/social/notifications" className="text-xs font-semibold text-[#765a91]">Notifications</Link></div></header><section className="container-shell py-10"><div className="flex items-center gap-2"><Bookmark className="text-[#7434df]"/><h1 className="text-2xl font-black">Saved creator posts</h1></div>{message ? <p role="status" className="py-16 text-center text-sm text-[#897d98]">{message}</p> : <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{items.map(({post})=><article key={post.id} className="overflow-hidden rounded-2xl border border-[#eee7f8] bg-white"><div className="aspect-[4/3] bg-[#f0eaff]">{post.mediaType==="IMAGE"?<img src={post.mediaUrl} alt={post.caption??"Saved creator post"} className="h-full w-full object-cover"/>:<video src={post.mediaUrl} controls playsInline className="h-full w-full object-cover"/>}</div><div className="p-4"><Link href={`/social/creators/${post.creator.handle}`} className="text-xs font-bold text-[#6630b8]">@{post.creator.handle}</Link>{post.caption?<p className="mt-2 text-sm text-[#5e536b]">{post.caption}</p>:null}{post.products?.map(({product})=><Link key={product.id} href={`/products/${product.slug}`} className="mt-3 mr-2 inline-block rounded-full bg-[#f1eaff] px-3 py-1.5 text-[11px] font-bold text-[#6532b5]">Shop: {product.nameEn}</Link>)}</div></article>)}</div>}</section><footer className="py-6 text-center text-xs text-[#968aa5]"><Clapperboard className="mr-1 inline" size={14}/> ANAN Social Studio</footer></main>;
}
