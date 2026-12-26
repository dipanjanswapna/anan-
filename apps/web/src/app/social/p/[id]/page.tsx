import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { SocialShell } from "@/components/social/social-shell";
import { PostDetailView } from "@/components/social/post-detail-view";

type Creator = { handle: string; displayName: string; avatarUrl: string | null; bio?: string | null };
type Post = {
  id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption: string | null; createdAt: string;
  viewCount: number; shareCount: number; creator: Creator;
  products: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: string } }>;
  likeCount: number; commentCount: number; likedByMe: boolean; savedByMe: boolean;
};

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getPost(id: string): Promise<Post | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("anan_session")?.value;
    const response = await fetch(`${apiUrl}/social/posts/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(8000),
      cache: "no-store",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) return null;
    return (await response.json()) as Post;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const post = await getPost(id);
  if (!post) return { title: "Post not found", robots: { index: false, follow: false } };
  const title = `${post.creator.displayName} on ANAN Social`;
  const description = (post.caption ?? "A creator discovery on ANAN Social.").slice(0, 160);
  return {
    title,
    description,
    alternates: { canonical: `/social/p/${post.id}` },
    openGraph: {
      title,
      description,
      type: "article",
      images: post.mediaType === "IMAGE" ? [post.mediaUrl] : [],
    },
    twitter: { card: post.mediaType === "IMAGE" ? "summary_large_image" : "summary", title, description, ...(post.mediaType === "IMAGE" ? { images: [post.mediaUrl] } : {}) },
  };
}

export default async function SocialPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await getPost(id);
  if (!post) notFound();

  return (
    <SocialShell>
      <PostDetailView post={post} />
    </SocialShell>
  );
}
