import { CatalogProductCard, type CatalogProduct } from "@/components/catalog-product-card";
import { ProductRail } from "@/components/product-rail";
import { CmsCategoryCard, CmsStoreCard } from "@/lib/cms";

type CmsSection = {
  id: string;
  sectionType: string;
  headingEn: string | null;
  headingBn: string | null;
  background: string | null;
  sortOrder: number;
  categories?: CmsCategoryCard[];
  products?: CatalogProduct[];
  stores?: CmsStoreCard[];
  socialPosts?: Array<{ id: string; mediaUrl: string; mediaType: "IMAGE" | "VIDEO"; caption: string | null; viewCount: number; creator: { handle: string; displayName: string; avatarUrl: string | null }; products: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: string } }> }>;
  blogPosts?: Array<{ id: string; titleEn: string; slug: string; excerptEn: string | null; featuredImageUrl: string | null; readingMinutes: number }>;
};

type CmsHome = {
  sections: CmsSection[];
};

async function getCmsHome() {
  try {
    const response = await fetch("/api/cms/public/home", { next: { revalidate: 30 } });
    if (!response.ok) return null;
    return (await response.json()) as CmsHome | null;
  } catch {
    return null;
  }
}

export async function CmsHomeSections() {
  const cms = await getCmsHome();
  const sections = cms?.sections ?? [];

  if (sections.length === 0) return null;

  return (
    <section className="container-shell py-8">
      {sections
        .filter((section) => section.sectionType !== "TOP_CATEGORIES")
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((section) => {
          switch (section.sectionType) {
            case "PRODUCT_RAIL":
              return (
                <ProductRail
                  key={section.id}
                  title={section.headingEn ?? "Products"}
                  href={section.headingEn ? `/products?section=${section.id}` : undefined}
                >
                  {(section.products ?? []).map((product, index) => (
                    <CatalogProductCard key={product.id} product={product} priority={index < 4} />
                  ))}
                </ProductRail>
              );
            case "PRODUCT_GRID":
              return (
                <div key={section.id}>
                  <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">
                    {section.headingEn ?? "Products"}
                  </h2>
                  {section.products && section.products.length > 0 ? (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                      {section.products.slice(0, 12).map((product, index) => (
                        <CatalogProductCard key={product.id} product={product} priority={index < 4} />
                      ))}
                    </div>
                  ) : (
                    <p className="py-8 text-center text-[12px] text-[#5F636E]">No products yet.</p>
                  )}
                </div>
              );
            case "FEATURED_STORES":
              return (
                <div key={section.id}>
                  <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">
                    {section.headingEn ?? "Featured stores"}
                  </h2>
                  {section.stores && section.stores.length > 0 ? (
                    <div className="flex flex-wrap gap-3">
                      {section.stores.map((store) => (
                        <a
                          key={store.storeSlug}
                          href={`/stores/${store.storeSlug}`}
                          className="rounded-lg border border-[#EAEAEC] p-4 transition hover:border-[#FF3F6C] hover:shadow-soft"
                        >
                          <img
                            src={store.logoUrl ?? undefined}
                            alt={store.storeName}
                            loading="lazy" decoding="async" className="h-12 w-12 rounded-full object-cover bg-[#F5F5F6]"
                          />
                          <div className="mt-2 text-[13px] font-semibold text-[#282C3F]">
                            {store.storeName}
                          </div>
                          {store.tagline ? (
                            <div className="mt-0.5 text-[11px] text-[#5F636E]">{store.tagline}</div>
                          ) : null}
                          <div className="mt-1 text-[11px] text-[#5F636E]">
                            {store.city ?? "Anywhere in Bangladesh"} · {store.productCount} products
                          </div>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="py-8 text-center text-[12px] text-[#5F636E]">No stores featured yet.</p>
                  )}
                </div>
              );
            case "SOCIAL_HIGHLIGHTS":
              return (
                <div key={section.id} className="overflow-hidden rounded-lg border border-[#EAEAEC]">
                  <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">
                    {section.headingEn ?? "Social highlights"}
                  </h2>
                  {section.socialPosts && section.socialPosts.length > 0 ? (
                    <div className="flex gap-3 overflow-x-auto pb-3 sm:overflow-x-hidden">
                      {section.socialPosts.slice(0, 6).map((post) => (
                        <div key={post.id} className="min-w-[200px] sm:min-w-[240px]">
                          <img
                            src={post.mediaUrl}
                            alt={post.caption ?? "Social post"}
                            loading="lazy" decoding="async" className="aspect-[9/16] h-48 w-full rounded-lg object-cover" />
                          <div className="mt-2 space-y-1">
                            <div className="text-[13px] font-semibold text-[#282C3F]">
                              {post.creator.displayName}
                            </div>
                            {post.caption ? (
                              <div className="text-[11px] text-[#5F636E] line-clamp-2">{post.caption}</div>
                            ) : null}
                            <div className="text-[10px] text-[#5F636E]">{post.viewCount} views</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="py-8 text-center text-[12px] text-[#5F636E]">No social posts yet.</p>
                  )}
                </div>
              );
            case "BLOG_HIGHLIGHTS":
              return (
                <div key={section.id}>
                  <h2 className="mb-4 text-[18px] font-bold text-[#282C3F]">
                    {section.headingEn ?? "Latest stories"}
                  </h2>
                  {section.blogPosts && section.blogPosts.length > 0 ? (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {section.blogPosts.slice(0, 6).map((post) => (
                        <a
                          key={post.id}
                          href={`/blog/${post.slug}`}
                          className="group border border-[#EAEAEC] rounded-lg overflow-hidden transition hover:border-[#FF3F6C]"
                        >
                          {post.featuredImageUrl ? (
                            <img
                              src={post.featuredImageUrl}
                              alt={post.titleEn}
                              className="h-40 w-full object-cover"
                            />
                          ) : (
                            <div className="h-40 w-full bg-[#F5F5F6] flex items-center justify-center text-[#5F636E]">
                              Blog
                            </div>
                          )}
                          <div className="p-3">
                            <div className="text-[13px] font-semibold text-[#282C3F] group-hover:text-[#C21847]">
                              {post.titleEn}
                            </div>
                            {post.excerptEn ? (
                              <div className="mt-1 text-[11px] text-[#5F636E] line-clamp-2">
                                {post.excerptEn}
                              </div>
                            ) : null}
                            <div className="mt-2 text-[10px] text-[#5F636E]">
                              {post.readingMinutes} min read
                            </div>
                          </div>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="py-8 text-center text-[12px] text-[#5F636E]">No stories yet.</p>
                  )}
                </div>
              );
            default:
              return (
                <div key={section.id} className="py-8 text-center text-[12px] text-[#5F636E]">
                  Section {section.headingEn ?? section.sectionType} is not configured yet.
                </div>
              );
          }
        })}
    </section>
  );
}

export default CmsHomeSections;
