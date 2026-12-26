import type { MetadataRoute } from "next";
import { getCmsSitemap } from "@/lib/cms";
import { absolute } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const revalidate = 1800;

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

type Product = { slug: string; updatedAt?: string | null };
type ProductPage = { items?: Product[]; pagination?: { page: number; totalPages: number } };
type Category = { slug: string };
type Store = { storeSlug: string };
type DigitalPage = { items?: Array<{ slug: string; updatedAt?: string | null }>; total?: number };

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(apiUrl + path, { next: { revalidate: 1800 }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function getCatalogEntries(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];

  const categories = await fetchJson<Category[]>("/catalog/categories");
  for (const category of categories ?? []) {
    entries.push({
      url: absolute("/categories/" + encodeURIComponent(category.slug)),
      changeFrequency: "daily",
      priority: 0.8,
    });
  }

  // The public catalog endpoint applies storefront visibility rules. Bound the crawl.
  for (let page = 1; page <= 20; page += 1) {
    const result = await fetchJson<ProductPage>(`/catalog/products?page=${page}&limit=48`);
    if (!result) break;
    for (const product of result.items ?? []) {
      entries.push({
        url: absolute("/products/" + encodeURIComponent(product.slug)),
        ...(product.updatedAt ? { lastModified: new Date(product.updatedAt) } : {}),
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }
    if (!result.items?.length || (result.pagination && page >= result.pagination.totalPages)) break;
  }

  const stores = await fetchJson<{ stores?: Store[] }>("/catalog/stores");
  for (const store of stores?.stores ?? []) {
    entries.push({
      url: absolute("/stores/" + encodeURIComponent(store.storeSlug)),
      changeFrequency: "daily",
      priority: 0.65,
    });
  }

  for (let page = 1; page <= 5; page += 1) {
    const result = await fetchJson<DigitalPage>(`/digital/products?page=${page}&limit=48`);
    if (!result?.items?.length) break;
    for (const product of result.items) {
      entries.push({
        url: absolute("/digital/" + encodeURIComponent(product.slug)),
        ...(product.updatedAt ? { lastModified: new Date(product.updatedAt) } : {}),
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }
    if (result.items.length < 48) break;
  }

  return entries;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: absolute("/"), changeFrequency: "daily", priority: 1 },
    { url: absolute("/products"), changeFrequency: "daily", priority: 0.9 },
    { url: absolute("/categories"), changeFrequency: "weekly", priority: 0.85 },
    { url: absolute("/deals"), changeFrequency: "daily", priority: 0.85 },
    { url: absolute("/stores"), changeFrequency: "daily", priority: 0.8 },
    { url: absolute("/digital"), changeFrequency: "daily", priority: 0.8 },
    { url: absolute("/blog"), changeFrequency: "daily", priority: 0.8 },
    { url: absolute("/help"), changeFrequency: "monthly", priority: 0.6 },
    { url: absolute("/privacy"), changeFrequency: "yearly", priority: 0.5 },
    { url: absolute("/sell"), changeFrequency: "monthly", priority: 0.6 },
    { url: absolute("/social"), changeFrequency: "daily", priority: 0.5 },
    { url: absolute("/social/explore"), changeFrequency: "daily", priority: 0.5 },
    { url: absolute("/social/reels"), changeFrequency: "daily", priority: 0.5 },
  ];
  const cmsEntries: MetadataRoute.Sitemap = (await getCmsSitemap() ?? []).map((entry) => ({
    url: absolute(entry.path),
    lastModified: new Date(entry.updatedAt),
    changeFrequency: "weekly" as const,
    priority: 0.6,
  }));
  return [...staticRoutes, ...cmsEntries, ...(await getCatalogEntries())];
}
