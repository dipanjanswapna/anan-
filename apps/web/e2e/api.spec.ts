import { expect, test } from "@playwright/test";

/**
 * The storefront is rendered from these endpoints, so the contract is asserted
 * directly as well: approved-only visibility, real image URLs, working filters
 * and consistent pagination counts against whatever the database holds.
 */

const API = process.env.E2E_API_URL ?? "http://127.0.0.1:4000/api/v1";

type Product = {
  id: string;
  slug: string;
  nameEn: string;
  pricePaisa: string;
  compareAtPricePaisa: string | null;
  stockOnHand: number;
  images: { url: string | null }[];
  category: { slug: string; nameEn: string };
  seller: { storeName: string; storeSlug: string };
};

test.describe("catalogue API contract", () => {
  test("categories expose artwork and live product counts", async ({ request }) => {
    const response = await request.get(`${API}/catalog/categories`);
    expect(response.status()).toBe(200);
    const categories = (await response.json()) as {
      slug: string;
      parentId: string | null;
      imageUrl: string | null;
      productCount: number;
    }[];
    const roots = categories.filter((category) => category.parentId === null);
    expect(roots).toHaveLength(9);
    for (const root of roots) {
      expect(root.imageUrl, `${root.slug} needs seeded artwork`).toMatch(/^https:\/\//);
      expect(root.productCount).toBeGreaterThan(0);
    }
  });

  test("products are approved, priced and carry absolute images", async ({ request }) => {
    const response = await request.get(`${API}/catalog/products?limit=48`);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { items: Product[]; pagination: { total: number; totalPages: number } };
    expect(body.pagination.total).toBeGreaterThanOrEqual(30);
    expect(body.items.length).toBeGreaterThan(24);
    for (const product of body.items) {
      expect(product.slug).not.toMatch(/^variant-fixture/);
      expect(Number(product.pricePaisa)).toBeGreaterThan(0);
      expect(product.images.length).toBeGreaterThan(0);
      for (const image of product.images) expect(image.url).toMatch(/^https:\/\//);
      expect(product.seller.storeSlug).not.toBe("");
    }
  });

  test("listing filters and sorting are applied server-side", async ({ request }) => {
    const cheapest = (await (await request.get(`${API}/catalog/products?sort=price_asc&limit=48`)).json()) as {
      items: Product[];
    };
    const prices = cheapest.items.map((item) => Number(item.pricePaisa));
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);

    const onSale = (await (await request.get(`${API}/catalog/products?onSale=true&limit=48`)).json()) as {
      items: Product[];
    };
    expect(onSale.items.length).toBeGreaterThan(0);
    for (const product of onSale.items) {
      expect(Number(product.compareAtPricePaisa)).toBeGreaterThan(Number(product.pricePaisa));
    }

    const electronics = (await (await request.get(`${API}/catalog/products?category=electronics&limit=48`)).json()) as {
      items: Product[];
    };
    expect(electronics.items.length).toBeGreaterThan(0);
    for (const product of electronics.items) expect(product.category.slug).not.toBe("fashion");

    const inStock = (await (await request.get(`${API}/catalog/products?inStock=true&limit=48`)).json()) as {
      items: Product[];
    };
    for (const product of inStock.items) expect(product.stockOnHand).toBeGreaterThan(0);

    const cheapOnly = (await (await request.get(`${API}/catalog/products?maxPrice=100000&limit=48`)).json()) as {
      items: Product[];
    };
    for (const product of cheapOnly.items) expect(Number(product.pricePaisa)).toBeLessThanOrEqual(100_000);
  });

  test("search matches English and Bangla keywords", async ({ request }) => {
    const english = (await (await request.get(`${API}/catalog/products?search=saree`)).json()) as { items: Product[] };
    expect(english.items.map((item) => item.slug)).toContain("indigo-jamdani-saree");

    const bangla = encodeURIComponent("পাঞ্জাবি");
    const banglaResponse = await request.get(`${API}/catalog/products?search=${bangla}`);
    expect(banglaResponse.status()).toBe(200);
    const banglaBody = (await banglaResponse.json()) as { items: Product[] };
    expect(banglaBody.items.length).toBeGreaterThan(0);
  });

  test("pagination reports stable totals and rejects oversized pages", async ({ request }) => {
    const first = (await (await request.get(`${API}/catalog/products?page=1&limit=24`)).json()) as {
      items: Product[];
      pagination: { total: number; totalPages: number; limit: number };
    };
    const second = (await (await request.get(`${API}/catalog/products?page=2&limit=24`)).json()) as {
      items: Product[];
    };
    expect(first.pagination.totalPages).toBe(Math.ceil(first.pagination.total / 24));
    expect(second.items.length).toBeGreaterThan(0);
    const overlap = second.items.filter((item) => first.items.some((firstItem) => firstItem.id === item.id));
    expect(overlap).toHaveLength(0);

    const tooLarge = await request.get(`${API}/catalog/products?limit=49`);
    expect(tooLarge.status()).toBe(400);
  });

  test("a product detail response includes variants and seller identity", async ({ request }) => {
    const response = await request.get(`${API}/catalog/products/handloom-cotton-panjabi`);
    expect(response.status()).toBe(200);
    const product = (await response.json()) as Product & {
      variants: { sku: string; size: string; colorName: string }[];
      productCode: string;
      seller: { storeName: string; storeSlug: string };
    };
    expect(product.seller.storeName).toBe("Dhaka Threads");
    expect(product.productCode).toMatch(/^81\d{6}$/);
    expect(product.variants.length).toBeGreaterThanOrEqual(4);
    expect(product.variants[0].sku).toContain("ANAN-");
  });
});
