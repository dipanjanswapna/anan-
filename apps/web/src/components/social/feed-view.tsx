"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Compass, Loader2, PlusCircle, Sparkles, Users } from "lucide-react";
import { PostCard } from "./post-card";
import { Avatar, compactNumber, formatPaisa, postMedia, type FeedPost } from "./social-ui";

type FeedResponse = { items: FeedPost[]; nextCursor: string | null };

const tabs = [
  { id: "for-you", label: "For you", icon: Sparkles },
  { id: "following", label: "Following", icon: Users },
] as const;

export function FeedView() {
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("for-you");
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [suggested, setSuggested] = useState<FeedPost[]>([]);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const load = useCallback(
    async (nextCursor: string | null, replace: boolean) => {
      if (replace) setLoading(true);
      else setLoadingMore(true);
      setError(null);
      try {
        const path =
          tab === "following" ? "/api/social/feed/following" : "/api/social/posts";
        const query = new URLSearchParams({ limit: "8" });
        if (nextCursor) query.set("cursor", nextCursor);
        const response = await fetch(`${path}?${query.toString()}`, { cache: "no-store" });
        if (response.status === 401) {
          setPosts([]);
          setCursor(null);
          setError("Sign in to see posts from the creators you follow.");
          return;
        }
        if (!response.ok) throw new Error("feed request failed");
        const data = (await response.json()) as FeedResponse;
        setPosts((current) => (replace ? data.items : [...current, ...data.items.filter((item) => !current.some((post) => post.id === item.id))]));
        setCursor(data.nextCursor);
      } catch {
        setError("The social feed could not be loaded. Check that the ANAN API is running, then retry.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [tab],
  );

  useEffect(() => {
    setPosts([]);
    setCursor(null);
    void load(null, true);
  }, [load]);

  useEffect(() => {
    fetch("/api/account/me", { cache: "no-store" })
      .then((response) => setSignedIn(response.ok))
      .catch(() => setSignedIn(false));
    fetch("/api/social/explore?limit=6", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { items?: FeedPost[] } | null) => setSuggested(data?.items ?? []))
      .catch(() => setSuggested([]));
  }, []);

  useEffect(() => {
    const element = sentinel.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && cursor && !loadingMore && !loading) void load(cursor, false);
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [cursor, load, loading, loadingMore]);

  const patchPost = useCallback((id: string, patch: Partial<FeedPost>) => {
    setPosts((current) => current.map((post) => (post.id === id ? { ...post, ...patch } : post)));
  }, []);

  const creators = Array.from(new Map(posts.map((post) => [post.creator.handle, post])).values()).slice(0, 12);
  const shopPicks = Array.from(
    new Map(posts.flatMap((post) => post.products).map(({ product }) => [product.id, product])).values(),
  ).slice(0, 4);
  const trending = suggested.slice(0, 3);

  return (
    <div className="mx-auto w-full max-w-[1100px] px-0 sm:px-4 lg:px-6">
      <div className="grid gap-8 pt-0 lg:grid-cols-[minmax(0,1fr)_300px] lg:pt-6">
        <div className="min-w-0">
          <section aria-label="Featured creators" className="border-b border-[#F5F5F6] bg-white px-3 py-3 sm:mb-5 sm:rounded-[4px] sm:border sm:px-4">
            <div className="soft-scrollbar flex gap-4 overflow-x-auto pb-1">
              <Link href="/social/creator" className="flex w-[64px] shrink-0 flex-col items-center gap-1.5">
                <span className="grid h-[58px] w-[58px] place-items-center rounded-full border border-dashed border-[#D4D5D9] bg-[#FFF7F9] text-brand-600 transition hover:bg-[#FFE1E9]">
                  <PlusCircle size={22} />
                </span>
                <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#535766]">Your studio</span>
              </Link>
              {creators.map((post) => (
                <Link key={post.creator.handle} href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="flex w-[64px] shrink-0 flex-col items-center gap-1.5">
                  <span className="rounded-full bg-gradient-to-tr from-[#FF3F6C] via-[#FF527B] to-[#FF905A] p-[2px]">
                    <span className="block rounded-full bg-white p-[2px]">
                      <Avatar src={post.creator.avatarUrl} name={post.creator.displayName} size={52} />
                    </span>
                  </span>
                  <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#535766]">{post.creator.handle}</span>
                </Link>
              ))}
              <Link href="/social/explore" className="flex w-[64px] shrink-0 flex-col items-center gap-1.5">
                <span className="grid h-[58px] w-[58px] place-items-center rounded-full bg-[#F5F5F6] text-brand-700">
                  <Compass size={24} />
                </span>
                <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#535766]">Explore</span>
              </Link>
            </div>
          </section>

          <div className="sticky top-14 z-20 flex items-center justify-center gap-8 border-b border-[#F5F5F6] bg-white/95 py-2 backdrop-blur sm:top-16 sm:mb-4 sm:rounded-[4px] sm:border">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex items-center gap-1.5 pb-2 pt-1 text-[11.5px] font-extrabold uppercase tracking-[.1em] transition ${
                  tab === item.id ? "text-brand-700" : "text-[#94969F] hover:text-[#94969F]"
                }`}
              >
                <item.icon size={14} aria-hidden /> {item.label}
                {tab === item.id ? <span className="absolute inset-x-0 -bottom-[9px] h-[2px] rounded-full bg-brand-600" /> : null}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="space-y-3 px-3 pt-3 sm:px-0 sm:pt-0">
              {[0, 1].map((row) => (
                <div key={row} className="overflow-hidden rounded-[4px] border border-[#F5F5F6] bg-white p-3">
                  <div className="flex items-center gap-2.5">
                    <span className="h-9 w-9 animate-pulse rounded-full bg-[#F5F5F6]" />
                    <span className="h-3 w-32 animate-pulse rounded bg-[#F5F5F6]" />
                  </div>
                  <div className="mt-3 aspect-square w-full animate-pulse rounded-[4px] bg-[#F5F5F6]" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="mx-3 mt-4 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center sm:mx-0">
              <Users className="mx-auto text-brand-400" size={30} aria-hidden />
              <p className="mt-3 text-sm font-extrabold text-[#282C3F]">{tab === "following" ? "Your following feed is quiet" : "Feed unavailable"}</p>
              <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] leading-5 text-[#94969F]">{error}</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {tab === "following" ? (
                  <button type="button" onClick={() => setTab("for-you")} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Discover creators</button>
                ) : (
                  <button type="button" onClick={() => void load(null, true)} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Try again</button>
                )}
                <Link href="/login" className="rounded-[4px] border border-[#D4D5D9] px-4 py-2 text-xs font-bold text-[#535766]">Sign in</Link>
              </div>
            </div>
          ) : posts.length === 0 ? (
            <div className="mx-3 mt-4 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center sm:mx-0">
              <Sparkles className="mx-auto text-brand-400" size={30} aria-hidden />
              <p className="mt-3 text-sm font-extrabold text-[#282C3F]">No published posts yet</p>
              <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] leading-5 text-[#94969F]">Once ANAN creators publish moderated posts they appear here. Follow creators to shape this feed.</p>
              <Link href="/social/explore" className="mt-4 inline-flex rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Explore creators</Link>
            </div>
          ) : (
            <div className="pt-3 sm:pt-0">
              {posts.map((post) => (
                <PostCard key={post.id} post={post} onChange={patchPost} />
              ))}
            </div>
          )}

          <div ref={sentinel} className="flex h-14 items-center justify-center text-[11px] font-semibold text-[#94969F]">
            {loadingMore ? (
              <span className="inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" aria-hidden /> Loading more</span>
            ) : cursor ? (
              "Scroll for more"
            ) : posts.length ? (
              "You’re all caught up"
            ) : null}
          </div>
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-5">
            <div className="flex items-center gap-3">
              <Avatar name="ANAN member" size={48} />
              <div className="min-w-0">
                <p className="text-[13px] font-extrabold text-[#282C3F]">{signedIn === false ? "Guest browsing" : "ANAN member"}</p>
                <p className="text-[11.5px] text-[#94969F]">{signedIn === false ? "Sign in to like, save and follow" : "Signed in to ANAN"}</p>
              </div>
              {signedIn === false ? (
                <Link href="/login" className="ml-auto text-[11.5px] font-extrabold text-brand-700">Sign in</Link>
              ) : null}
            </div>

            <div className="rounded-[4px] border border-[#F5F5F6] bg-white p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Trending creators</p>
                <Link href="/social/explore" className="text-[10.5px] font-bold text-brand-700">See all</Link>
              </div>
              <ul className="mt-3 space-y-3">
                {(trending.length ? trending : creators.slice(0, 3)).map((post) => (
                  <li key={post.id} className="flex items-center gap-2.5">
                    <Link href={`/social/creators/${encodeURIComponent(post.creator.handle)}`} className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-extrabold text-[#282C3F]">{post.creator.displayName}</span>
                      <span className="block truncate text-[10.5px] text-[#94969F]">
                        {post.creator.handle} · {compactNumber(post.likeCount)} likes
                      </span>
                    </Link>
                    <Link href={`/social/p/${post.id}`} className="shrink-0">
                      {post.mediaType === "IMAGE" ? (
                        <img src={post.mediaUrl} alt="" className="h-11 w-11 rounded-[4px] object-cover" loading="lazy" />
                      ) : (
                        <video
                          src={postMedia(post)[0]?.mediaUrl ?? post.mediaUrl}
                          muted
                          playsInline
                          preload="metadata"
                          aria-hidden
                          className="h-11 w-11 rounded-[4px] object-cover"
                        />
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {shopPicks.length ? (
              <div className="rounded-[4px] border border-[#F5F5F6] bg-white p-4">
                <p className="text-[11px] font-extrabold uppercase tracking-[.14em] text-[#94969F]">Shop the feed</p>
                <ul className="mt-3 space-y-2.5">
                  {shopPicks.map((product) => (
                    <li key={product.id}>
                      <Link href={`/products/${encodeURIComponent(product.slug)}`} className="flex items-center justify-between gap-2 rounded-[4px] px-1 py-1 hover:bg-[#FFF7F9]">
                        <span className="min-w-0 truncate text-[12px] font-semibold text-[#282C3F]">{product.nameEn}</span>
                        <span className="shrink-0 text-[11px] font-extrabold text-brand-700">{formatPaisa(product.pricePaisa)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link href="/products" className="mt-3 block text-[11px] font-bold text-brand-700">Browse the marketplace →</Link>
              </div>
            ) : null}

            <p className="px-1 text-[10.5px] leading-5 text-[#94969F]">
              Every post passes ANAN moderation. Comments and creator accounts are reviewed before they appear in the feed.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
