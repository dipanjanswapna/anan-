import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { getCmsPage } from "@/lib/cms";
import { CmsHomeSectionsBlock } from "@/components/cms/cms-home-sections-block";
import { RichText } from "@/lib/rich-text";

type Context = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Context): Promise<Metadata> {
  const { slug } = await params;
  const page = await getCmsPage(slug);
  if (!page) return { title: "Page not found", robots: { index: false, follow: false } };
  return {
    title: page.seoTitle ?? page.titleEn,
    description: page.seoDescription ?? undefined,
    alternates: { canonical: page.canonicalUrl ?? `/p/${slug}` },
    robots: page.robotsIndex ? undefined : { index: false, follow: false },
    openGraph: {
      title: page.seoTitle ?? page.titleEn,
      description: page.seoDescription ?? undefined,
      url: `/p/${slug}`,
      type: "website",
      ...(page.ogImageUrl ? { images: [{ url: page.ogImageUrl, alt: page.titleEn }] } : page.heroImageUrl ? { images: [{ url: page.heroImageUrl, alt: page.titleEn }] } : {}),
    },
    twitter: { card: "summary_large_image", title: page.seoTitle ?? page.titleEn, description: page.seoDescription ?? undefined },
  };
}

export default async function CmsSlugPage({ params }: Context) {
  const { slug } = await params;
  const page = await getCmsPage(slug);
  if (!page) notFound();

  return (
    <main className="min-h-screen bg-white">
      <SiteHeader />
      <article className="container-shell py-8">
        {(page.heroTitleEn || page.heroSubtitleEn || page.heroImageUrl) ? (
          <header className="mb-8">
            {page.heroImageUrl ? (
              
              <img src={page.heroImageUrl} alt={page.heroTitleEn ?? page.titleEn} className="mb-5 h-56 w-full rounded-[4px] object-cover sm:h-72" />
            ) : null}
            {page.heroTitleEn ? <h1 className="text-[26px] font-bold text-[#282C3F]">{page.heroTitleEn}</h1> : null}
            {page.heroSubtitleEn ? <p className="mt-2 max-w-2xl text-[14px] leading-6 text-[#535766]">{page.heroSubtitleEn}</p> : null}
          </header>
        ) : (
          <h1 className="mb-6 text-[26px] font-bold text-[#282C3F]">{page.titleEn}</h1>
        )}

        {page.contentEn ? (
          <div className="prose max-w-3xl text-[14px] leading-7 text-[#282C3F]">
            <RichText content={page.contentEn} />
          </div>
        ) : null}

        {page.ctaText && page.ctaUrl ? (
          <a
            href={page.ctaUrl}
            className="mt-6 inline-flex h-10 items-center rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-5 text-[12px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C]"
          >
            {page.ctaText}
          </a>
        ) : null}
      </article>

      <CmsHomeSectionsBlock sections={page.sections ?? []} />
      <SiteFooter />
    </main>
  );
}
