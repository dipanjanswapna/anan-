import Link from "next/link";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { ChevronRight } from "lucide-react";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

async function getBlogPosts() {
  try {
    const response = await fetch(`${apiUrl}/cms/public/blog`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { items: [] };
    return (await response.json()) as {
      items: {
        id: string;
        titleEn: string;
        slug: string;
        excerptEn: string | null;
        featuredImageUrl: string | null;
        readingMinutes: number;
        publishedAt: string | null;
        viewCount: number;
      }[];
      pagination: { total: number };
    };
  } catch {
    return { items: [] };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Blog — ANAN",
    description: "Read stories and updates from the ANAN community",
    alternates: { canonical: "/blog" },
    openGraph: { title: "Blog — ANAN", description: "Read stories and updates from the ANAN community", url: "/blog" },
  };
}

export default async function BlogPage() {
  const { items } = await getBlogPosts();

  return (
    <main className="min-h-screen bg-white">
      <SiteHeader />
      <section className="container-shell py-8">
        <h1 className="text-[20px] font-bold text-[#282C3F] mb-6">Blog</h1>
        {items.length === 0 ? (
          <p className="text-[12px] text-[#5F636E]">
            No blog posts found. Check back later for new stories.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {items.map((post) => (
              <div
                key={post.id}
                className="border rounded-lg overflow-hidden hover:border-[#FF3F6C] transition"
              >
                <Link
                  href={`/blog/${post.slug}`}
                  className="block aspect-w-16 aspect-h-10 bg-[#F5F5F6]"
                >
                  {post.featuredImageUrl ? (
                    <img
                      src={post.featuredImageUrl}
                      alt={post.titleEn}
                      className="object-cover w-full h-full"
                    />
                  ) : (
                    <div
                      className="flex items-center justify-center h-full text-[#5F636E]"
                    >
                      <ChevronRight size={24} aria-hidden />
                    </div>
                  )}
                </Link>
                <div className="p-4">
                  <h2 className="text-[14px] font-medium text-[#282C3F] line-clamp-2">
                    <Link
                      href={`/blog/${post.slug}`}
                      className="hover:text-[#C21847] transition"
                    >
                      {post.titleEn}
                    </Link>
                  </h2>
                  <p className="mt-1 text-[11px] text-[#535766] line-clamp-2">
                    {post.excerptEn ?? ""}
                  </p>
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-[#5F636E]">
                    <span>{post.readingMinutes} min read</span>
                    <span>/</span>
                    <span>{post.viewCount} views</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <SiteFooter />
    </main>
  );
}
