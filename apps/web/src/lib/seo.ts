import type { Metadata } from "next";

export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://anan.com").replace(/\/$/, "");
export const siteName = "ANAN";

export function absolute(path: string) {
  if (/^https?:\/\//i.test(path)) return path;
  return siteUrl + (path.startsWith("/") ? path : "/" + path);
}

/** Clean a title: collapse spaces, trim, remove a repeated "| ANAN" suffix. */
export function cleanTitle(raw: string | null | undefined, fallback: string) {
  const value = (raw ?? "").replace(/\s+/g, " ").trim().replace(/\s*\|\s*ANAN$/i, "");
  return value || fallback;
}

export function cleanDescription(raw: string | null | undefined, fallback: string) {
  const value = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!value) return fallback;
  return value.length > 160 ? value.slice(0, 157).trimEnd() + "…" : value;
}

export const noIndex: Metadata["robots"] = { index: false, follow: false };

/** Private app pages: index = false plus user-agent blocks in robots.ts. */
export function privateMetadata(title: string, description?: string): Metadata {
  return { title, ...(description ? { description } : {}), robots: noIndex };
}

export function breadcrumbJsonLd(items: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absolute(item.path),
    })),
  };
}

export const jsonLdString = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
