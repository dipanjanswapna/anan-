import type { CatalogProduct } from "@/components/catalog-product-card";

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export type CmsTranslationMap = Record<string, string>;

export type CmsHeroSlide = {
  id: string;
  title: string;
  subtitle: string | null;
  desktopImageUrl: string;
  mobileImageUrl: string | null;
  backgroundVideoUrl: string | null;
  ctaText: string | null;
  ctaUrl: string | null;
  autoplayMs: number;
  translations?: CmsTranslationMap;
};

export type CmsBanner = {
  id: string;
  name: string;
  placement: string;
  title: string | null;
  subtitle: string | null;
  imageUrl: string;
  mobileImageUrl: string | null;
  ctaText: string | null;
  ctaUrl: string | null;
};

export type CmsCategoryCard = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  imageUrl: string | null;
  bannerUrl: string | null;
  icon: string | null;
  descriptionEn: string | null;
  descriptionBn: string | null;
  productCount?: number;
};

export type CmsStoreCard = {
  storeName: string;
  storeSlug: string;
  tagline: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  city: string | null;
  productCount: number;
  verified: boolean;
};

export type CmsSocialPost = {
  id: string;
  mediaUrl: string;
  mediaType: "IMAGE" | "VIDEO";
  caption: string | null;
  viewCount: number;
  creator: { handle: string; displayName: string; avatarUrl: string | null };
  products: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: string } }>;
};

export type CmsBlogCard = {
  id: string;
  titleEn: string;
  slug: string;
  excerptEn: string | null;
  featuredImageUrl: string | null;
  readingMinutes: number;
  publishedAt: string | null;
  category: string | null;
};

export type CmsSection = {
  id: string;
  sectionType: string;
  headingEn: string | null;
  subtitleEn: string | null;
  background: string | null;
  layoutStyle: string;
  content: Record<string, unknown> | null;
  config: Record<string, unknown> | null;
  sortOrder: number;
  translations?: CmsTranslationMap;
  categories?: CmsCategoryCard[];
  products?: CatalogProduct[];
  stores?: CmsStoreCard[];
  socialPosts?: CmsSocialPost[];
  blogPosts?: CmsBlogCard[];
  banners?: CmsBanner[];
  campaign?: Record<string, unknown> | null;
};

export type CmsAnnouncement = {
  id: string;
  kind: string;
  title: string;
  message: string;
  ctaText: string | null;
  ctaUrl: string | null;
  frequency: string;
  backgroundColor: string | null;
  textColor: string | null;
  dismissible: boolean;
};

export type CmsHome = {
  heroSlides: CmsHeroSlide[];
  banners: CmsBanner[];
  announcement: CmsAnnouncement | null;
  sections: CmsSection[];
  settings: Record<string, unknown>;
  generatedAt: string;
};

export type CmsNavigationItem = {
  id: string;
  location: string;
  groupLabel: string | null;
  labelEn: string;
  href: string;
  sortOrder: number;
  openInNewTab: boolean;
};

export type CmsNavigation = {
  header: CmsNavigationItem[];
  footer: CmsNavigationItem[];
  footerLegal: CmsNavigationItem[];
  mobile: CmsNavigationItem[];
  settings: Record<string, unknown>;
};

export type CmsPageContent = {
  id: string;
  titleEn: string;
  titleBn: string | null;
  slug: string;
  pageType: string;
  template: string;
  heroTitleEn: string | null;
  heroSubtitleEn: string | null;
  heroImageUrl: string | null;
  heroVideoUrl: string | null;
  ctaText: string | null;
  ctaUrl: string | null;
  contentEn: string | null;
  contentBn: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  canonicalUrl: string | null;
  ogImageUrl: string | null;
  robotsIndex: boolean;
  updatedAt: string;
  sections: CmsSection[];
  translations?: CmsTranslationMap;
};

export type CmsBlogListItem = {
  id: string;
  titleEn: string;
  titleBn: string | null;
  slug: string;
  excerptEn: string | null;
  excerptBn: string | null;
  featuredImageUrl: string | null;
  authorName: string;
  authorAvatarUrl: string | null;
  category: string | null;
  tags: string[];
  readingMinutes: number;
  publishedAt: string | null;
  viewCount: number;
};

export type CmsBlogDetail = CmsBlogListItem & {
  contentEn: string | null;
  contentBn: string | null;
  authorBio: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImageUrl: string | null;
  updatedAt: string;
};

export type CmsBlogList = {
  items: CmsBlogListItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
};

async function getJson<T>(path: string, revalidate = 60): Promise<T | null> {
  try {
    const response = await fetch(`${apiUrl}${path}`, { next: { revalidate } });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export function getCmsHome(locale: "en" | "bn" = "en") {
  return getJson<CmsHome>(`/cms/public/home?locale=${locale}`, 30);
}

export function getCmsPage(slug: string) {
  return getJson<CmsPageContent>(`/cms/public/pages/${encodeURIComponent(slug)}`, 60);
}

export function getCmsBlogList(params: { page?: number; category?: string; tag?: string } = {}) {
  const search = new URLSearchParams();
  if (params.page) search.set("page", String(params.page));
  if (params.category) search.set("category", params.category);
  if (params.tag) search.set("tag", params.tag);
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return getJson<CmsBlogList>(`/cms/public/blog${suffix}`, 60);
}

export function getCmsBlogPost(slug: string) {
  return getJson<CmsBlogDetail>(`/cms/public/blog/${encodeURIComponent(slug)}`, 60);
}

export function getCmsNavigation() {
  return getJson<CmsNavigation>("/cms/public/navigation", 120);
}

export function getCmsSitemap() {
  return getJson<Array<{ path: string; updatedAt: string }>>("/cms/public/sitemap", 600);
}

export function trackLink(type: string, id: string, href: string) {
  return `/api/cms/click?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}&to=${encodeURIComponent(href)}`;
}
