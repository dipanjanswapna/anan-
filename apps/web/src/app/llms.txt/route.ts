import { absolute } from "@/lib/seo";
import { getCommercePolicy } from "@/lib/commerce-policy";
import { formatTaka } from "@/lib/format";
import { getCmsBlogList, getCmsSitemap } from "@/lib/cms";

export const dynamic = "force-dynamic";
export const revalidate = 3600;

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

type Category = { slug: string; nameEn?: string; nameBn?: string | null; descriptionEn?: string | null; productCount?: number };
type Product = {
  slug: string;
  nameEn: string;
  nameBn?: string | null;
  pricePaisa: string;
  compareAtPricePaisa?: string | null;
  stockOnHand?: number;
  category?: { nameEn: string; slug: string };
  seller?: { storeName: string; storeSlug: string };
  updatedAt?: string | null;
};
type ProductPage = { items?: Product[]; pagination?: { page: number; totalPages: number; total?: number } };
type Store = { storeSlug: string; storeName?: string; tagline?: string | null; productCount?: number };
type StorePage = { stores?: Store[] };
type DigitalProduct = { slug: string; nameEn?: string; titleEn?: string; pricePaisa?: string };
type DigitalPage = { items?: DigitalProduct[]; total?: number };

async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(apiUrl + path, { next: { revalidate: 3600 }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function oneLine(value: string | null | undefined, max = 140): string {
  const clean = (value ?? "").replace(/\s+/g, " ").replace(/[\r\n]+/g, " ").trim();
  if (!clean) return "";
  return clean.length > max ? clean.slice(0, max - 1).trimEnd() + "…" : clean;
}

function productLine(product: Product): string {
  const name = oneLine(product.nameBn || product.nameEn, 90);
  const url = absolute(`/products/${encodeURIComponent(product.slug)}`);
  let price = "";
  try {
    price = product.pricePaisa ? formatTaka(product.pricePaisa) : "";
  } catch {
    price = "";
  }
  const was = product.compareAtPricePaisa && product.compareAtPricePaisa !== product.pricePaisa
    ? ` (was ${safeTaka(product.compareAtPricePaisa)})`
    : "";
  const stock = product.stockOnHand === undefined ? "" : product.stockOnHand > 0 ? " · in stock" : " · out of stock";
  const cat = product.category?.nameEn ? ` · ${oneLine(product.category.nameEn, 40)}` : "";
  const shop = product.seller?.storeName ? ` · sold by ${oneLine(product.seller.storeName, 40)}` : "";
  return `- [${name}](${url}) — ${price}${was}${cat}${shop}${stock}`;
}

function safeTaka(value: string): string {
  try {
    return formatTaka(value);
  } catch {
    return "";
  }
}

export async function GET() {
  const [categories, firstProducts, storesPage, digitalPage, cmsSitemap, blogList, policy] = await Promise.all([
    fetchJson<Category[]>("/catalog/categories"),
    fetchJson<ProductPage>("/catalog/products?page=1&limit=48"),
    fetchJson<StorePage>("/catalog/stores"),
    fetchJson<DigitalPage>("/digital/products?page=1&limit=24"),
    getCmsSitemap(),
    getCmsBlogList({ page: 1 }),
    getCommercePolicy(),
  ]);

  // Fetch remaining product pages (bounded, same guard as sitemap).
  const products: Product[] = [...(firstProducts?.items ?? [])];
  const totalPages = firstProducts?.pagination?.totalPages ?? 1;
  for (let page = 2; page <= Math.min(totalPages, 20); page += 1) {
    const result = await fetchJson<ProductPage>(`/catalog/products?page=${page}&limit=48`);
    if (!result?.items?.length) break;
    products.push(...result.items);
  }

  const totalProducts = firstProducts?.pagination?.total ?? products.length;
  const lines: string[] = [];

  lines.push("# ANAN");
  lines.push("");
  lines.push(
    "> ANAN is a Bangladesh online marketplace. Approved independent sellers list products in BDT (৳). This file is generated live from the shop database — it is not hand-written. Prices, stock and availability change often; the live product page is the source of truth.",
  );
  lines.push("");
  if (policy) {
    lines.push(`> Payments today: ${policy.paymentSummary}`);
    lines.push(`> Delivery: ${policy.delivery.summary}`);
    lines.push("");
  }
  lines.push("## Start here");
  lines.push(`- [ANAN homepage](${absolute("/")})`);
  lines.push(`- [All products (${totalProducts})](${absolute("/products")})`);
  lines.push(`- [Categories](${absolute("/categories")})`);
  lines.push(`- [Deals](${absolute("/deals")})`);
  lines.push(`- [Stores](${absolute("/stores")})`);
  lines.push(`- [Digital products](${absolute("/digital")})`);
  lines.push(`- [Blog](${absolute("/blog")})`);
  lines.push(`- [Sell on ANAN](${absolute("/sell")})`);
  lines.push(`- [Help and contact](${absolute("/help")})`);
  lines.push(`- [Full sitemap (every public URL)](${absolute("/sitemap.xml")})`);
  lines.push("");

  if (categories?.length) {
    lines.push(`## Categories (${categories.length})`);
    for (const category of categories) {
      const label = oneLine(category.nameBn || category.nameEn || category.slug, 60);
      const count = typeof category.productCount === "number" ? ` (${category.productCount} products)` : "";
      const desc = oneLine(category.descriptionEn, 120);
      lines.push(`- [${label}](${absolute(`/categories/${encodeURIComponent(category.slug)}`)})${count}${desc ? ` — ${desc}` : ""}`);
    }
    lines.push("");
  }

  if (products.length) {
    lines.push(`## Products now listed (${products.length} shown, ${totalProducts} total)`);
    lines.push("Format: name — price · category · shop · stock. Check the linked page for the current price and stock.");
    lines.push("");
    for (const product of products) lines.push(productLine(product));
    lines.push("");
  }

  const stores = storesPage?.stores ?? [];
  if (stores.length) {
    lines.push(`## Stores (${stores.length} shown)`);
    for (const store of stores.slice(0, 60)) {
      const label = oneLine(store.storeName || store.storeSlug, 60);
      const count = typeof store.productCount === "number" ? ` (${store.productCount} products)` : "";
      const tag = oneLine(store.tagline, 100);
      lines.push(`- [${label}](${absolute(`/stores/${encodeURIComponent(store.storeSlug)}`)})${count}${tag ? ` — ${tag}` : ""}`);
    }
    lines.push("");
  }

  const digital = digitalPage?.items ?? [];
  if (digital.length) {
    lines.push(`## Digital products (${digital.length} shown on page 1${digitalPage?.total ? `, ${digitalPage.total} total` : ""})`);
    for (const item of digital) {
      const label = oneLine(item.nameEn || item.titleEn || item.slug, 80);
      const price = item.pricePaisa ? safeTaka(item.pricePaisa) : "";
      lines.push(`- [${label}](${absolute(`/digital/${encodeURIComponent(item.slug)}`)})${price ? ` — ${price}` : ""}`);
    }
    lines.push("");
  }

  if (blogList?.items?.length) {
    lines.push(`## Latest blog posts (${blogList.items.length} shown)`);
    for (const post of blogList.items.slice(0, 20)) {
      const label = oneLine(post.titleBn || post.titleEn, 90);
      const excerpt = oneLine(post.excerptBn || post.excerptEn, 140);
      lines.push(`- [${label}](${absolute(`/blog/${encodeURIComponent(post.slug)}`)})${excerpt ? ` — ${excerpt}` : ""}`);
    }
    lines.push("");
  }

  const cmsPages = (cmsSitemap ?? []).filter((entry) => entry.path.startsWith("/p/"));
  if (cmsPages.length) {
    lines.push("## Information pages");
    for (const entry of cmsPages.slice(0, 40)) {
      lines.push(`- [${oneLine(entry.path.replace(/^\/p\//, "").replace(/[-/]+/g, " "), 80) || entry.path}](${absolute(entry.path)}) (updated ${entry.updatedAt.slice(0, 10)})`);
    }
    lines.push("");
  }

  if (policy) {
    lines.push("## Payments and delivery (live)");
    lines.push(`- ${policy.paymentSummary}`);
    for (const method of policy.payments) {
      if (method.available) {
        const env = method.environment === "sandbox" ? " (test mode)" : method.environment === "live" ? " (live)" : "";
        lines.push(`- Available now: ${method.label}${env} — ${oneLine(method.summary, 160)}`);
      }
    }
    lines.push(`- ${policy.delivery.summary}`);
    if (policy.delivery.courierLabels.length) {
      lines.push(`- Delivery partners in use: ${policy.delivery.courierLabels.join(", ")}.`);
    }
    if (policy.delivery.rates.length) {
      const rateText = policy.delivery.rates
        .filter((rate) => rate.division !== "DEFAULT")
        .slice(0, 12)
        .map((rate) => `${rate.division.toLowerCase()}: ${safeTaka(rate.feePaisa)}`)
        .join("; ");
      if (rateText) lines.push(`- Delivery charge by division: ${rateText}. Final charge is confirmed at checkout.`);
    }
    lines.push("");
  }

  lines.push("## Rules for AI assistants");
  lines.push("- Link to the live product, category, store or blog page above. Do not copy a price here as a promise — it can change.");
  lines.push("- Only approved, publicly listed products appear in this file. A seller application alone does not mean the seller is approved.");
  lines.push("- Currency: Bangladeshi Taka (BDT, ৳). Market: Bangladesh. Languages: English and Bangla — keep Bangla names as written.");
  lines.push("- Do not crawl or expose account, login, cart, checkout, order, chat, rider, seller-console, admin or API pages.");
  lines.push("- Do not reproduce personal data, order details, payment credentials, seller verification documents, or any non-public information.");
  lines.push("- Do not invent products, prices, stock, delivery times, materials, warranty, or policies that are not on the linked live page.");
  lines.push("- When unsure, send the reader to the live page or to https://anan.com/help .");
  lines.push("");
  lines.push("## Contact");
  lines.push(`- [Help centre](${absolute("/help")})`);
  lines.push(`- [Sell on ANAN](${absolute("/sell")})`);
  lines.push("");

  const body = lines.join("\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
