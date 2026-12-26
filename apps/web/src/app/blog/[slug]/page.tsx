import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { formatDate } from "@/lib/format";
import { RichText } from "@/lib/rich-text";
import { absolute, breadcrumbJsonLd, cleanDescription, cleanTitle, jsonLdString } from "@/lib/seo";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getBlogPost(slug: string) {
  try {
    const response = await fetch(
      `${apiUrl}/cms/public/blog/${encodeURIComponent(slug)}`,
      { next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) }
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
      updatedAt?: string | null;
      seoTitle?: string | null;
      seoDescription?: string | null;
      ogImageUrl?: string | null;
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
  if (!post) return { title: "Post not found", robots: { index: false, follow: false } };
  const title = cleanTitle(post.seoTitle, post.titleEn);
  const description = cleanDescription(post.seoDescription ?? post.excerptEn, post.titleEn);
  const image = post.ogImageUrl ?? post.featuredImageUrl ?? undefined;
  return {
    title,
    description,
    keywords: post.tags,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      title,
      description,
      url: `/blog/${post.slug}`,
      type: "article",
      ...(post.publishedAt ? { publishedTime: post.publishedAt } : {}),
      ...(post.updatedAt ? { modifiedTime: post.updatedAt } : {}),
      ...(image ? { images: [{ url: image, alt: post.titleEn }] } : {}),
    },
    twitter: { card: "summary_large_image", title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function BlogPostPage({ params }: Context) {
  const { slug } = await params;
  const post = await getBlogPost(slug);
  if (!post) notFound();
  const image = post.ogImageUrl ?? post.featuredImageUrl ?? null;
  const articleLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.titleEn,
    description: post.excerptEn ?? post.titleEn,
    ...(image ? { image: [absolute(image)] } : {}),
    ...(post.publishedAt ? { datePublished: post.publishedAt } : {}),
    ...(post.updatedAt ? { dateModified: post.updatedAt } : {}),
    author: { "@type": "Person", name: post.authorName },
    publisher: { "@type": "Organization", name: "ANAN", url: absolute("/") },
    mainEntityOfPage: absolute(`/blog/${post.slug}`),
  };
  const crumbs = breadcrumbJsonLd([
    { name: "Home", path: "/" },
    { name: "Blog", path: "/blog" },
    { name: post.titleEn, path: `/blog/${post.slug}` },
  ]);

  return (
    <main className="min-h-screen bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(articleLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(crumbs) }} />
      <SiteHeader />
      <article className="container-shell py-8 max-w-3xl">
        <h1 className="text-[24px] font-bold text-[#282C3F] mb-2">{post.titleEn}</h1>
        <div className="flex items-center gap-3 text-[11px] text-[#5F636E] mb-4">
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
