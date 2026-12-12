# ANAN SEO system

SEO মানে: Google ও অন্যরা যেভাবে ওয়েবসাইট খুঁজে পায়। `/page.tsx` (ওয়েব পেজ) এর
শিরোনাম, বর্ণনা, ছবি ও লিঙ্ক Google-কে পাঠানো।

## কোথায় কী আছে (এক নজরে)

| জায়গা | কাজ |
|---|---|
| `apps/web/src/lib/seo.ts` | এক জায়গা থেকে সব helper: `siteUrl`, পরিষ্কার title/description, breadcrumb data, noindex flag |
| `apps/web/src/app/layout.tsx` | পুরো সাইটের default title/description, share ছবি (OpenGraph), Twitter card, Google/Bing verification (env থাকলে), Organization + WebSite search data |
| `apps/web/src/app/sitemap.ts` | `/sitemap.xml` — Google-কে সব public URL দেওয়া |
| `apps/web/src/app/robots.ts` | `/robots.txt` — কোন পেজ Google দেখবে, কোনটা না |
| `apps/web/src/app/opengraph-image.tsx` | Facebook/WhatsApp-এ share করলে যে ছবি দেখায় (সাইটের default) |
| `apps/web/src/app/icon.tsx` + `apple-icon.tsx` + `manifest.ts` | browser tab-এর icon ও ফোনে "Add to home screen" |
| API `seoTitle`/`seoDescription` field | product, category, CMS page ও blog-এর নিজের SEO লেখা (CMS/admin থেকে বদলানো যায়) |

## কোন পেজে কী হয়

**Public পেজ (Google-এ index হবে):**
- Home `/`, product list `/products`, product `/products/[slug]`, category list ও `/categories/[slug]`, deals, stores, store `/stores/[slug]`, digital list ও `/digital/[slug]`, blog list ও `/blog/[slug]`, CMS page `/p/[slug]`, help, sell, social explore/reels, creator profile, social post।

**Private পেজ (Google-এ index হবে না):**
- account, admin, seller console, rider, cart, checkout, login, signup, wishlist, orders,
  digital orders/subscriptions, chat, social-এর ব্যক্তিগত পেজ। এসব পেজে `robots: { index: false }`
  দেওয়া আছে এবং `robots.ts`-এও block করা আছে।

**Search ও filter URL (`/products?q=...`, দাম/filter সহ):**
- Canvas canonical (মূল ঠিকানা) `/products` বা `/products?category=...`-এ যায়।
- Search ও filter সহ URL index হয় না, কিন্তু link follow হয়।

## Sitemap-এ কী কী যায়

- Static: `/`, `/products`, `/categories`, `/deals`, `/stores`, `/digital`, `/blog`, `/help`, `/sell`, `/social`, explore, reels।
- CMS: publish করা page (`/p/...`) ও blog post (`/blog/...`) — API `GET /cms/public/sitemap` থেকে।
- Category: `/categories/[slug]` (আগে `/products?category=` ছিল, এখন আসল category page)।
- Product: `/products/[slug]` (approved ও public)।
- Store: `/stores/[slug]` (approved ও published)।
- Digital product: `/digital/[slug]` (approved)।

## Product ও category SEO লেখা কোথা থেকে আসে

1. Seller product form-এ "SEO title / SEO description" field আছে (70 / 320 অক্ষর)।
   ফাঁকা থাকলে product-এর নাম ও বর্ণনা ব্যবহার হয়।
2. Category-এর SEO title/description admin category form থেকে আসে।
   ফাঁকা থাকলে category-এর নাম ও তৈরি করা বর্ণনা ব্যবহার হয়।
3. Digital product-এও একই field আছে (admin digital form API)।
4. CMS page ও blog post-এর SEO field CMS editor থেকে আসে।

## Share ছবি (OpenGraph)

- Product: প্রথম primary ছবি।
- Category: category-এর ছবি থাকলে তা।
- Store: banner ছবি, না থাকলে logo।
- Blog: `ogImageUrl`, না থাকলে featured ছবি।
- CMS page: `ogImageUrl`, না থাকলে hero ছবি।
- Digital: product-এর ছবি।
- অন্য পেজ: সাইটের default ছবি (`opengraph-image.tsx`)।

## Structured data (Google-কে পরিষ্কার করে বলা)

- Home/layout: Organization ও WebSite (search box-এর ঠিকানা)।
- Product: Product (দাম, stock, rating, seller store link, brand, SKU) ও BreadcrumbList।
- Category: BreadcrumbList।
- Store: Store (ঠিকানা শহর, rating, প্রথম 10টা product-এর offer) ও BreadcrumbList।
- Blog: BlogPosting ও BreadcrumbList।
- Digital product: Product ও BreadcrumbList।

## Live হওয়ার আগে যা করতে হবে

1. **আসল domain বসান:** `NEXT_PUBLIC_SITE_URL=https://your-domain` env-এ দিন।
   না দিলে সব link `https://anan.com`-এ যাবে।
2. **Google Search Console:** সাইট verify করুন। Verify কোড থাকলে
   `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` env-এ দিন (Bing-এর জন্য
   `NEXT_PUBLIC_BING_SITE_VERIFICATION`)।
3. **Sitemap জমা দিন:** Search Console-এ `https://your-domain/sitemap.xml` পাঠান।
4. **Database migration:** `20261212130000_digital_seo` deploy করুন
   (`prisma migrate deploy`) — DigitalProduct-এ SEO column যোগ হয়।

## Follow-ups (dynamic backlog)

- Product image-এ `alt` text seller form থেকে বাধ্যতামূলক করা।
- পুরনো category URL (`/products?category=`) থেকে আসল category page-এ redirect নিশ্চিত করা।
- প্রতি সপ্তাহে sitemap আলাদা করে পাঠানো (এখন auto তৈরি হয়)।
- Google-এ rich result test (product snippet) live domain-এ করা।
