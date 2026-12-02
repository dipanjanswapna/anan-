import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { formatDate } from "@/lib/format";
import { RichText } from "@/lib/rich-text";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getBlogPost(slug: string) {
  try {
    const response = await fetch(
      `${apiUrl}/cms/public/blog/${encodeURIComponent(slug)}`,
      { next: { revalidate: 60 } }
    );
    if (!response.ok) return null;
    return (await response.json()) as {
      id: string;
      titleEn: string;
      slug: string;
      excerptEn: string | null;
      contentEn: string | null;
      featuredImageUrl: string | null;
      authorName: string;
      authorAvatarUrl: string | null;
      authorBio: string | null;
      category: string | null;
      tags: string[];
      readingMinutes: number;
      publishedAt: string | null;
      viewCount: number;
    };
  } catch {
    return null;
  }
}

type Context = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Context): Promise<Metadata> {
  const { slug } = await params;
  const post = await getBlogPost(slug);
  return {
    title: post ? post.titleEn : "Post not found",
    robots: post ? undefined : { index: false, follow: false },
  };
}

export default async function BlogPostPage({ params }: Context) {
  const { slug } = await params;
  const post = await getBlogPost(slug);
  if (!post) notFound();

  return (
    <main className="min-h-screen bg-white">
      <SiteHeader />
      <article className="container-shell py-8 max-w-3xl">
        <h1 className="text-[24px] font-bold text-[#282C3F] mb-2">{post.titleEn}</h1>
        <div className="flex items-center gap-3 text-[11px] text-[#94969F] mb-4">
          {post.authorAvatarUrl ? (
            <img
              src={post.authorAvatarUrl}
              alt={post.authorName}
              className="h-8 w-8 rounded-full object-cover"
            />
          ) : null}
          <span>{post.authorName}</span>
          {post.publishedAt ? <span>{formatDate(post.publishedAt)}</span> : null}
          <span>{post.readingMinutes} min read</span>
        </div>
        {post.featuredImageUrl ? (
          <img
            src={post.featuredImageUrl}
            alt={post.titleEn}
            className="mb-4 w-full rounded-lg object-cover"
          />
        ) : null}
        <div className="prose max-w-none">
          {post.contentEn ? <RichText content={post.contentEn} /> : null}
        </div>
        {post.tags && post.tags.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[#F5F5F6] px-3 py-1 text-[11px] text-[#282C3F]"
              >
                {tag}
              </span>
            ))}
          </div>
        ) : null}
      </article>
      <SiteFooter />
    </main>
  );
}
