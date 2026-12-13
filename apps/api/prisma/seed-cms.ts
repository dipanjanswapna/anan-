import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const now = new Date();
const img = (id: string, w = 1600) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=80`;

async function upsertHero() {
  const data = {
    title: "Welcome to ANAN",
    subtitle: "Bangladesh's trusted marketplace for fashion, gadgets and home.",
    desktopImageUrl: img("photo-1441986300917-64674bd600d8"),
    mobileImageUrl: img("photo-1441986300917-64674bd600d8", 900),
    ctaText: "Shop now",
    ctaUrl: "/products",
    sortOrder: 1,
    status: "PUBLISHED" as const,
    publishedAt: now,
  };
  const existing = await prisma.cmsHeroSlide.findFirst({ where: { title: data.title } });
  if (existing) await prisma.cmsHeroSlide.update({ where: { id: existing.id }, data });
  else await prisma.cmsHeroSlide.create({ data });
}

async function upsertBanner() {
  const data = {
    name: "Festival promo",
    placement: "HOMEPAGE_PROMO",
    title: "Festival sale",
    subtitle: "Up to 40% off selected stores.",
    imageUrl: img("photo-1607082348824-0a96f2a4b9da"),
    ctaText: "See offers",
    ctaUrl: "/products",
    sortOrder: 1,
    isVisible: true,
    status: "PUBLISHED" as const,
    publishedAt: now,
  };
  const existing = await prisma.cmsBanner.findFirst({ where: { name: data.name } });
  if (existing) await prisma.cmsBanner.update({ where: { id: existing.id }, data });
  else await prisma.cmsBanner.create({ data });
}

async function upsertPage() {
  const data = {
    titleEn: "About ANAN",
    slug: "about",
    pageType: "PAGE",
    template: "standard",
    heroTitleEn: "About ANAN",
    heroSubtitleEn: "A marketplace built for Bangladesh.",
    contentEn: "ANAN connects buyers with trusted sellers across Bangladesh. Quality products, fair prices, reliable delivery.",
    seoTitle: "About ANAN",
    seoDescription: "Learn about the ANAN marketplace.",
    status: "PUBLISHED" as const,
    publishedAt: now,
    isVisible: true,
  };
  await prisma.cmsPage.upsert({ where: { slug: data.slug }, update: data, create: data });
}

async function upsertSection() {
  const data = {
    surface: "HOMEPAGE",
    sectionType: "RICH_TEXT",
    headingEn: "Why shop on ANAN",
    subtitleEn: "Curated stores, secure checkout, fast delivery.",
    content: { body: "ANAN brings together verified sellers and quality products. Every order is tracked from checkout to delivery." },
    sortOrder: 5,
    isVisible: true,
    status: "PUBLISHED" as const,
    publishedAt: now,
  };
  const existing = await prisma.cmsPageSection.findFirst({ where: { headingEn: data.headingEn, sectionType: data.sectionType } });
  if (existing) await prisma.cmsPageSection.update({ where: { id: existing.id }, data });
  else await prisma.cmsPageSection.create({ data });
}

async function upsertTopCategoriesSection() {
  const data = {
    surface: "HOMEPAGE",
    sectionType: "TOP_CATEGORIES",
    headingEn: "Top categories",
    subtitleEn: "Browse the most popular categories.",
    content: { limit: 8 },
    config: { limit: 8 },
    sortOrder: 2,
    isVisible: true,
    status: "PUBLISHED" as const,
    publishedAt: now,
  };
  const existing = await prisma.cmsPageSection.findFirst({ where: { headingEn: data.headingEn, sectionType: data.sectionType } });
  if (existing) await prisma.cmsPageSection.update({ where: { id: existing.id }, data });
  else await prisma.cmsPageSection.create({ data });
}

async function upsertBlog() {
  const data = {
    titleEn: "How to choose the right saree",
    slug: "choose-right-saree",
    excerptEn: "A quick guide to fabric, weave and colour for everyday wear.",
    contentEn: "Pick breathable cotton for daily wear, jamdani for occasions, and silk for formal events. Check weave density and colour fastness before buying.",
    authorName: "ANAN Editorial",
    category: "Style",
    tags: ["saree", "style", "guide"],
    readingMinutes: 4,
    status: "PUBLISHED" as const,
    publishedAt: now,
    isVisible: true,
  };
  await prisma.cmsBlogPost.upsert({ where: { slug: data.slug }, update: data, create: data });
}

async function upsertNavigation() {
  const data = {
    labelEn: "About",
    href: "/p/about",
    location: "FOOTER",
    groupLabel: "Company",
    sortOrder: 1,
    isVisible: true,
    status: "PUBLISHED" as const,
  };
  const existing = await prisma.cmsNavigation.findFirst({ where: { labelEn: data.labelEn, href: data.href } });
  if (existing) await prisma.cmsNavigation.update({ where: { id: existing.id }, data });
  else await prisma.cmsNavigation.create({ data });
}

async function upsertAnnouncement() {
  const data = {
    title: "Free delivery weekend",
    message: "Free delivery on orders over ৳1000 this weekend.",
    kind: "BAR",
    audience: "ALL",
    frequency: "SESSION",
    dismissible: true,
    isVisible: true,
    status: "PUBLISHED" as const,
    publishedAt: now,
    sortOrder: 1,
  };
  const existing = await prisma.cmsAnnouncement.findFirst({ where: { title: data.title } });
  if (existing) await prisma.cmsAnnouncement.update({ where: { id: existing.id }, data });
  else await prisma.cmsAnnouncement.create({ data });
}

async function main() {
  await upsertHero();
  await upsertBanner();
  await upsertPage();
  await upsertSection();
  await upsertTopCategoriesSection();
  await upsertBlog();
  await upsertNavigation();
  await upsertAnnouncement();
  const [hero, banner, page, section, blog, nav, ann] = await Promise.all([
    prisma.cmsHeroSlide.count({ where: { status: "PUBLISHED" } }),
    prisma.cmsBanner.count({ where: { status: "PUBLISHED" } }),
    prisma.cmsPage.count({ where: { status: "PUBLISHED" } }),
    prisma.cmsPageSection.count({ where: { status: "PUBLISHED" } }),
    prisma.cmsBlogPost.count({ where: { status: "PUBLISHED" } }),
    prisma.cmsNavigation.count({ where: { status: "PUBLISHED" } }),
    prisma.cmsAnnouncement.count({ where: { status: "PUBLISHED" } }),
  ]);
  console.log(`Seeded CMS: hero ${hero}, banners ${banner}, pages ${page}, sections ${section}, blog ${blog}, nav ${nav}, announcements ${ann}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());