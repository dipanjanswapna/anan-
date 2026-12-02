"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Hash, Loader2, Search } from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";
import { PostCard } from "@/components/social/post-card";
import { Avatar, compactNumber, type FeedPost } from "@/components/social/social-ui";

type Result = {
  posts: FeedPost[];
  creators: Array<{ handle: string; displayName: string; avatarUrl: string | null; verified: boolean; followers: number; posts: number }>;
  hashtags: Array<{ id: string; tag: string; postCount: number }>;
};

export default function SocialSearchPage() {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (value: string) => {
    const q = value.trim();
    if (!q) {
      setResult(null);
      return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/social/search?q=${encodeURIComponent(q)}&limit=20`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message ?? "Search is unavailable.");
      setResult(data as Result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Search is unavailable.");
    } finally { setBusy(false); }
  }, []);

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q") ?? "";
    setQuery(initial);
    if (initial) void load(initial);
  }, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(query), 300);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  const patchPost = (id: string, patch: Partial<FeedPost>) =>
    setResult((current) => current ? { ...current, posts: current.posts.map((post) => post.id === id ? { ...post, ...patch } : post) } : current);

  return (
    <SocialShell>
      <div className="mx-auto w-full max-w-[1000px] px-3 py-5 sm:px-5">
        <header className="flex items-center gap-2">
          <Search className="text-brand-600" size={20} />
          <h1 className="text-xl font-extrabold tracking-[-.4px] text-[#282C3F]">Search Social</h1>
        </header>
        <form onSubmit={(event) => { event.preventDefault(); void load(query); }} className="mt-4 flex gap-2">
          <input value={query} onChange={(event) => setQuery(event.target.value)} autoFocus
            placeholder="Search creators, posts, #hashtags or products"
            className="h-11 min-w-0 flex-1 rounded-[4px] border border-[#D4D5D9] px-3 text-sm outline-none focus:border-brand-600" />
          <button type="submit" className="rounded-[4px] bg-brand-600 px-4 text-xs font-extrabold text-white">Search</button>
        </form>

        {busy ? <div className="mt-8 flex items-center gap-2 text-xs font-semibold text-[#94969F]"><Loader2 size={15} className="animate-spin" /> Searching ANAN Social</div> : null}
        {error ? <p className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-6 text-center text-sm text-[#94969F]">{error}</p> : null}

        {result?.hashtags.length ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {result.hashtags.map((tag) => (
              <button key={tag.id} type="button" onClick={() => setQuery(`#${tag.tag}`)}
                className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1.5 text-[11px] font-extrabold text-brand-700">
                <Hash size={12} /> {tag.tag} <span className="font-semibold text-[#94969F]">{tag.postCount}</span>
              </button>
            ))}
          </div>
        ) : null}

        {result?.creators.length ? (
          <section className="mt-6 rounded-[4px] border border-[#F5F5F6] bg-white p-4">
            <h2 className="text-[11px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Creators</h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {result.creators.map((creator) => (
                <li key={creator.handle}>
                  <Link href={`/social/creators/${encodeURIComponent(creator.handle)}`} className="flex items-center gap-2.5 rounded-[4px] p-2 hover:bg-[#FFF7F9]">
                    <Avatar src={creator.avatarUrl} name={creator.displayName} size={38} />
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-extrabold text-[#282C3F]">{creator.displayName}</span>
                      <span className="block truncate text-[10.5px] text-[#94969F]">@{creator.handle} · {compactNumber(creator.followers)} followers</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {result?.posts.length ? (
          <div className="mt-6">
            <h2 className="mb-3 text-[11px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Posts</h2>
            {result.posts.map((post) => <PostCard key={post.id} post={post} onChange={patchPost} />)}
          </div>
        ) : result && !busy ? (
          <div className="mt-8 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
            <p className="text-sm font-extrabold text-[#282C3F]">No result for “{query}”</p>
            <p className="mt-1.5 text-[12px] text-[#94969F]">Try a creator handle, product name or a different hashtag.</p>
          </div>
        ) : null}
      </div>
    </SocialShell>
  );
}
