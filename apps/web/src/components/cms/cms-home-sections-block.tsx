import { CatalogProductCard } from "@/components/catalog-product-card";
import { ProductRail } from "@/components/product-rail";
import { trackLink, type CmsBanner, type CmsSection } from "@/lib/cms";
import { RichText } from "@/lib/rich-text";

/**
 * Renders every CMS homepage section type the API can publish.
 * Data comes from `CmsService.resolveSection` on the API:
 * TOP_CATEGORIES → categories, PRODUCT_GRID/RAIL/FLASH_SALE → products,
 * FEATURED_STORES → stores, SOCIAL_HIGHLIGHTS → socialPosts,
 * BLOG_HIGHLIGHTS → blogPosts, BANNER/CAMPAIGN → banners + campaign,
 * RICH_TEXT/NEWSLETTER/CUSTOM → content JSON from the section itself.
 * An empty section renders nothing — published-but-empty slots never
 * paint placeholder text on the storefront.
 */
export function CmsHomeSectionsBlock({ sections }: { sections: CmsSection[] }) {
  const visible = sections
    .sort((a, b) => a.sortOrder - b.sortOrder);

  if (visible.length === 0) return null;

  return (
    <>
      {visible.map((section) => {
        const heading = section.headingEn ?? undefined;
        const content = (section.content ?? {}) as Record<string, unknown>;
        const text = (key: string) => (typeof content[key] === "string" ? String(content[key]) : "");

        if (section.sectionType === "TOP_CATEGORIES") {
          if (!section.categories?.length) return null;
          return (
            <section key={section.id} className="container-shell py-6">
              {heading ? <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">{heading}</h2> : null}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {section.categories.map((category) => (
                  <a
                    key={category.id}
                    href={`/categories/${encodeURIComponent(category.slug)}`}
                    className="group rounded-[4px] border border-[#EAEAEC] bg-white p-3 transition hover:border-[#FF3F6C]"
                  >
                    {category.imageUrl ? (
                      <img src={category.imageUrl} alt={category.nameEn} width={320} height={80} decoding="async" className="mb-2 h-20 w-full rounded-[4px] object-cover" />
                    ) : (
                      <div className="mb-2 flex h-20 items-center justify-center rounded-[4px] bg-[#F5F5F6] text-2xl font-bold text-[#C21847]">
                        {category.nameEn.charAt(0)}
                      </div>
                    )}
                    <div className="text-[12px] font-bold text-[#282C3F] group-hover:text-[#C21847]">{category.nameEn}</div>
                    <div className="text-[10px] text-[#5F636E]">{category.productCount ?? 0} {category.productCount === 1 ? "item" : "items"}</div>
                  </a>
                ))}
              </div>
            </section>
          );
        }

        if (section.sectionType === "PRODUCT_RAIL" || section.sectionType === "FLASH_SALE") {
          if (!section.products?.length) return null;
          return (
            <section key={section.id} className="container-shell py-6">
              <ProductRail title={heading ?? (section.sectionType === "FLASH_SALE" ? "Flash sale" : "Products")}>
                {section.products.map((product, index) => (
                  <CatalogProductCard key={product.id} product={product} priority={index < 4} />
                ))}
              </ProductRail>
            </section>
          );
        }

        if (section.sectionType === "PRODUCT_GRID") {
          if (!section.products?.length) return null;
          return (
            <section key={section.id} className="container-shell py-6">
              {heading ? <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">{heading}</h2> : null}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                {section.products.slice(0, 12).map((product, index) => (
                  <CatalogProductCard key={product.id} product={product} priority={index < 4} />
                ))}
              </div>
            </section>
          );
        }

        if (section.sectionType === "FEATURED_STORES") {
          if (!section.stores?.length) return null;
          return (
            <section key={section.id} className="container-shell py-6">
              {heading ? <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">{heading}</h2> : null}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {section.stores.slice(0, 8).map((store) => (
                  <a
                    key={store.storeSlug}
                    href={`/stores/${store.storeSlug}`}
                    className="rounded-[4px] border border-[#EAEAEC] bg-white p-4 transition hover:border-[#FF3F6C]"
                  >
                    <div className="text-[13px] font-semibold text-[#282C3F]">{store.storeName}</div>
                    {store.tagline ? <div className="mt-0.5 text-[11px] text-[#5F636E]">{store.tagline}</div> : null}
                    <div className="mt-1 text-[11px] text-[#5F636E]">
                      {store.city ?? "Bangladesh"} · {store.productCount} products
                    </div>
                  </a>
                ))}
              </div>
            </section>
          );
        }

        if (section.sectionType === "SOCIAL_HIGHLIGHTS") {
          if (!section.socialPosts?.length) return null;
          return (
            <section key={section.id} className="container-shell py-6">
              {heading ? <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">{heading}</h2> : null}
              <div className="flex gap-3 overflow-x-auto pb-2">
                {section.socialPosts.slice(0, 6).map((post) => (
                  <a key={post.id} href="/social" className="min-w-[200px] sm:min-w-[240px]">
                    
                    <img
                      src={post.mediaUrl}
                      alt={post.caption ?? "Social post"}
                      width={240}
                      height={427}
                      decoding="async"
                      className="aspect-[9/16] h-48 w-full rounded-[4px] object-cover"
                    />
                    <div className="mt-2 text-[12px] font-semibold text-[#282C3F]">{post.creator.displayName}</div>
                    {post.caption ? <div className="text-[11px] text-[#5F636E] line-clamp-2">{post.caption}</div> : null}
                  </a>
                ))}
              </div>
            </section>
          );
        }

        if (section.sectionType === "BLOG_HIGHLIGHTS") {
          if (!section.blogPosts?.length) return null;
          return (
            <section key={section.id} className="container-shell py-6">
              {heading ? <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">{heading}</h2> : null}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {section.blogPosts.slice(0, 3).map((post) => (
                  <a
                    key={post.id}
                    href={`/blog/${post.slug}`}
                    className="group overflow-hidden rounded-[4px] border border-[#EAEAEC] transition hover:border-[#FF3F6C]"
                  >
                    {post.featuredImageUrl ? (
                      
                      <img src={post.featuredImageUrl} alt={post.titleEn} width={480} height={160} decoding="async" className="h-40 w-full object-cover" />
                    ) : (
                      <div className="flex h-40 items-center justify-center bg-[#F5F5F6] text-[12px] text-[#5F636E]">Story</div>
                    )}
                    <div className="p-3">
                      <div className="text-[13px] font-semibold text-[#282C3F] group-hover:text-[#C21847]">{post.titleEn}</div>
                      {post.excerptEn ? <div className="mt-1 text-[11px] text-[#5F636E] line-clamp-2">{post.excerptEn}</div> : null}
                      <div className="mt-2 text-[10px] text-[#5F636E]">{post.readingMinutes} min read</div>
                    </div>
                  </a>
                ))}
              </div>
            </section>
          );
        }

        if (section.sectionType === "BANNER" || section.sectionType === "CAMPAIGN") {
          const banners: CmsBanner[] = section.banners ?? [];
          const campaign = section.campaign as { name?: string; landingUrl?: string; imageUrl?: string | null } | null | undefined;
          const first = banners[0];
          const image = first?.mobileImageUrl || first?.imageUrl || campaign?.imageUrl || null;
          if (!image) return null;
          const href = trackLink(section.sectionType === "CAMPAIGN" ? "campaign" : "banner", first?.id ?? section.id, campaign?.landingUrl ?? first?.ctaUrl ?? "/");
          return (
            <section key={section.id} className="container-shell py-6">
              <a href={href} className="block overflow-hidden rounded-[4px] border border-[#EAEAEC]" aria-label={heading ?? campaign?.name ?? "Promotion"}>
                
                <img src={image} alt={heading ?? campaign?.name ?? "Promotion"} width={1200} height={240} decoding="async" className="h-40 w-full object-cover sm:h-60" />
              </a>
            </section>
          );
        }

        if (section.sectionType === "RICH_TEXT") {
          const body = text("body") || text("html");
          if (!body) return null;
          return (
            <section key={section.id} className="container-shell py-6">
              <div className="rounded-[4px] border border-[#EAEAEC] bg-[#FAFBFC] p-5">
                {heading ? <h2 className="mb-2 text-[16px] font-bold text-[#282C3F]">{heading}</h2> : null}
                <div className="prose max-w-none text-[13px] leading-6 text-[#535766]">
                  <RichText content={body} />
                </div>
              </div>
            </section>
          );
        }

        if (section.sectionType === "NEWSLETTER") {
          return (
            <section key={section.id} className="container-shell py-6">
              <div className="rounded-[4px] bg-[#282C3F] px-5 py-8 text-center text-white">
                <h2 className="text-[18px] font-bold">{heading ?? text("title") ?? "Get offers in your inbox"}</h2>
                <p className="mx-auto mt-2 max-w-md text-[12px] leading-5 text-white/80">
                  {section.subtitleEn ?? text("body") ?? "Deals, new arrivals and seller stories. No spam."}
                </p>
                <p className="mt-3 text-[11px] text-white/60">Subscribe from your account page after sign-in.</p>
              </div>
            </section>
          );
        }

        // CUSTOM and any future type: render only when the admin put real
        // copy in content. Never paint "not configured" placeholder text.
        const body = text("body") || text("text");
        if (!body && !heading) return null;
        return (
          <section key={section.id} className="container-shell py-6">
            <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              {heading ? <h2 className="mb-2 text-[16px] font-bold text-[#282C3F]">{heading}</h2> : null}
              {body ? (
                <div className="prose max-w-none text-[13px] leading-6 text-[#535766]">
                  <RichText content={body} />
                </div>
              ) : null}
            </div>
          </section>
        );
      })}
    </>
  );
}
