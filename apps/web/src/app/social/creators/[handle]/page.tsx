import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { BadgeCheck, Clapperboard, Grid3X3, Play } from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";
import { Avatar } from "@/components/social/social-ui";
import { compactNumber, formatPaisa } from "@/components/social/social-format";
import BlockCreatorButton from "./block-creator-button";
import CreatorFollowButton from "./creator-follow-button";

type Context = { params: Promise<{ handle: string }> };
type CreatorPost = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  caption: string | null;
  createdAt: string;
  viewCount: number;
  shareCount: number;
  products?: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: string } }>;
};
type CreatorProfile = {
  handle: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  followers?: number;
  publishedPosts?: number;
  likes?: number;
  posts: CreatorPost[];
};

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

type CreatorStats = { followers: number; publishedPosts: number; likes: number; following: boolean };

async function getCreatorStats(handle: string): Promise<CreatorStats | null> {
  try {
    const response = await fetch(`${apiUrl}/creators/${encodeURIComponent(handle)}/stats`, { next: { revalidate: 30 }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return (await response.json()) as CreatorStats;
  } catch {
    return null;
  }
}

async function getCreator(handle: string): Promise<CreatorProfile | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("anan_session")?.value;
    const response = await fetch(`${apiUrl}/creators/${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(8000),
      cache: "no-store",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) return null;
    return (await response.json()) as CreatorProfile;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Context): Promise<Metadata> {
  const { handle } = await params;
  const profile = await getCreator(handle);
  if (!profile) return { title: "Creator not found", robots: { index: false, follow: false } };
  const title = `${profile.displayName} (@${profile.handle}) on ANAN Social`;
  const description = (profile.bio ?? `Creator posts and product discoveries by ${profile.displayName} on ANAN Social.`).slice(0, 160);
  return {
    title,
    description,
    alternates: { canonical: `/social/creators/${encodeURIComponent(profile.handle)}` },
    openGraph: { title, description, url: `/social/creators/${encodeURIComponent(profile.handle)}`, type: "profile", ...(profile.avatarUrl ? { images: [{ url: profile.avatarUrl, alt: profile.displayName }] } : {}) },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function CreatorPublicPage({ params }: Context) {
  const { handle } = await params;
  const [profile, stats] = await Promise.all([getCreator(handle), getCreatorStats(handle)]);
  const creator = profile
    ? {
        ...profile,
        followers: stats?.followers ?? profile.followers,
        publishedPosts: stats?.publishedPosts ?? profile.publishedPosts,
        likes: stats?.likes ?? profile.likes,
      }
    : null;

  if (!creator) {
    return (
      <SocialShell>
        <div className="mx-auto max-w-lg px-5 py-24 text-center">
          <p className="text-[11px] font-extrabold uppercase tracking-[.18em] text-brand-600">Creator profile</p>
          <h1 className="mt-2 text-2xl font-extrabold text-[#282C3F]">Creator not found</h1>
          <p className="mt-2 text-[12.5px] leading-5 text-[#5F636E]">This handle is not active on ANAN Social, or the creator has been blocked.</p>
          <Link href="/social" className="mt-5 inline-flex rounded-[4px] bg-brand-600 px-4 py-2.5 text-xs font-bold text-white">Back to feed</Link>
        </div>
      </SocialShell>
    );
  }

  const posts = creator.posts ?? [];
  const reels = posts.filter((post) => post.mediaType === "VIDEO");
  const likes = creator.likes ?? posts.reduce((sum, post) => sum + post.shareCount, 0);

  return (
    <SocialShell>
      <div className="mx-auto w-full max-w-[1000px]">
        <div className="relative h-28 bg-gradient-to-r from-[#FF3F6C] via-[#FF527B] to-[#FF905A] sm:h-36 sm:rounded-b-3xl">
          <Link href="/social" className="absolute left-3 top-3 rounded-full bg-white/20 px-3 py-1.5 text-[11px] font-bold text-white backdrop-blur">← Feed</Link>
        </div>

        <div className="px-3 sm:px-6">
          <div className="-mt-10 flex flex-wrap items-end gap-4 sm:-mt-12">
            <span className="rounded-full bg-white p-[3px] shadow-sm">
              <Avatar src={creator.avatarUrl} name={creator.displayName} size={92} />
            </span>
            <div className="min-w-0 flex-1 pb-1">
              <h1 className="flex items-center gap-1.5 text-[22px] font-extrabold tracking-[-.6px] text-[#282C3F] sm:text-[26px]">
                <span className="truncate">{creator.displayName}</span>
                <BadgeCheck size={19} className="shrink-0 text-brand-600" aria-label="Verified ANAN creator" />
              </h1>
              <p className="text-[12.5px] font-semibold text-brand-700">@{creator.handle}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 divide-x divide-[#F5F5F6] rounded-[4px] border border-[#F5F5F6] bg-white py-3 text-center sm:max-w-md">
            <div>
              <p className="text-[15px] font-extrabold text-[#282C3F]">{creator.publishedPosts ?? posts.length}</p>
              <p className="text-[10.5px] font-semibold uppercase tracking-[.1em] text-[#5F636E]">Posts</p>
            </div>
            <div>
              <p className="text-[15px] font-extrabold text-[#282C3F]">{compactNumber(creator.followers ?? 0)}</p>
              <p className="text-[10.5px] font-semibold uppercase tracking-[.1em] text-[#5F636E]">Followers</p>
            </div>
            <div>
              <p className="text-[15px] font-extrabold text-[#282C3F]">{compactNumber(likes)}</p>
              <p className="text-[10.5px] font-semibold uppercase tracking-[.1em] text-[#5F636E]">Reach</p>
            </div>
          </div>

          {creator.bio ? <p className="mt-3 max-w-2xl text-[12.5px] leading-6 text-[#535766]">{creator.bio}</p> : null}

          <div className="[&>div]:mt-3 [&_button]:rounded-[4px] [&_button]:px-4 [&_button]:py-2 [&_button]:text-xs">
            <CreatorFollowButton handle={creator.handle} />
            <BlockCreatorButton handle={creator.handle} />
          </div>

          <div className="mt-5 flex items-center gap-2 border-b border-[#F5F5F6] pb-2">
            <span className="inline-flex items-center gap-1.5 border-b-2 border-[#282C3F] pb-2 text-[11px] font-extrabold uppercase tracking-[.12em] text-[#282C3F]">
              <Grid3X3 size={14} aria-hidden /> Posts
            </span>
            {reels.length ? (
              <Link href="/social/reels" className="inline-flex items-center gap-1.5 pb-2 text-[11px] font-extrabold uppercase tracking-[.12em] text-[#5F636E]">
                <Clapperboard size={14} aria-hidden /> Reels
              </Link>
            ) : null}
            <span className="ml-auto text-[10.5px] font-semibold text-[#5F636E]">{posts.length} published</span>
          </div>

          {reels.length ? (
            <div className="soft-scrollbar mt-4 flex gap-2 overflow-x-auto pb-1">
              {reels.slice(0, 8).map((reel) => (
                <Link key={reel.id} href={`/social/p/${reel.id}`} className="relative aspect-[9/16] w-[110px] shrink-0 overflow-hidden rounded-[4px] bg-[#14161F]">
                  <video src={reel.mediaUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-bold text-white">
                    <Play size={9} /> {compactNumber(reel.viewCount)}
                  </span>
                </Link>
              ))}
            </div>
          ) : null}

          {posts.length === 0 ? (
            <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-16 text-center">
              <p className="text-sm font-extrabold text-[#282C3F]">No published posts yet</p>
              <p className="mt-1.5 text-[12px] text-[#5F636E]">This creator is still working on their first discovery.</p>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-1 pb-8 sm:gap-2">
              {posts.map((post) => (
                <Link key={post.id} href={`/social/p/${post.id}`} className="group relative aspect-square overflow-hidden rounded-sm bg-[#14161F] sm:rounded-[4px]">
                  {post.mediaType === "IMAGE" ? (
                    <img src={post.mediaUrl} alt={post.caption ?? `Post by ${creator.displayName}`} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                  ) : (
                    <>
                      <video src={post.mediaUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                      <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-black/55 text-white"><Clapperboard size={11} /></span>
                    </>
                  )}
                  <div className="absolute inset-0 flex flex-col justify-end gap-0.5 bg-gradient-to-t from-black/70 via-black/0 to-black/0 p-2 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                    <span className="text-[10.5px] font-extrabold text-white">{compactNumber(post.viewCount)} plays · {compactNumber(post.shareCount)} shares</span>
                    {post.products?.[0] ? (
                      <span className="truncate text-[10px] font-semibold text-white/85">{post.products[0].product.nameEn} · {formatPaisa(post.products[0].product.pricePaisa)}</span>
                    ) : null}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </SocialShell>
  );
}
