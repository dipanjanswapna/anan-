import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Catalogue tree: mother category → category → subcategory.
 * Example path: Fashion → Men → Punjabi. Products may sit on any level and
 * listings include descendants, so parents aggregate their children's stock.
 */
type SeedCategory = {
  slug: string;
  nameEn: string;
  nameBn?: string;
  children?: SeedCategory[];
};

const categories: SeedCategory[] = [
  {
    slug: "fashion",
    nameEn: "Fashion",
    nameBn: "ফ্যাশন",
    children: [
      {
        slug: "men",
        nameEn: "Men",
        nameBn: "পুরুষ",
        children: [
          { slug: "men-panjabi", nameEn: "Punjabi", nameBn: "পাঞ্জাবি" },
          { slug: "men-shirts", nameEn: "Shirts", nameBn: "শার্ট" },
          { slug: "men-tshirts", nameEn: "T-Shirts", nameBn: "টি-শার্ট" },
          { slug: "men-pants", nameEn: "Trousers & Pants", nameBn: "প্যান্ট" },
        ],
      },
      {
        slug: "women",
        nameEn: "Women",
        nameBn: "মহিলা",
        children: [
          { slug: "women-saree", nameEn: "Saree", nameBn: "শাড়ি" },
          { slug: "women-kurti", nameEn: "Kurti & Kurtas", nameBn: "কুর্তি" },
          { slug: "women-dresses", nameEn: "Dresses", nameBn: "ড্রেস" },
          { slug: "women-tops", nameEn: "Tops & Blouses", nameBn: "টপস" },
        ],
      },
      {
        slug: "kids",
        nameEn: "Kids",
        nameBn: "শিশু",
        children: [
          { slug: "kids-boys", nameEn: "Boys", nameBn: "ছেলে" },
          { slug: "kids-girls", nameEn: "Girls", nameBn: "মেয়ে" },
          { slug: "kids-baby", nameEn: "Baby", nameBn: "বাচ্চা" },
        ],
      },
    ],
  },
  {
    slug: "electronics",
    nameEn: "Electronics",
    nameBn: "ইলেকট্রনিক্স",
    children: [
      {
        slug: "mobile-tablets",
        nameEn: "Mobile & Tablets",
        nameBn: "মোবাইল ও ট্যাবলেট",
        children: [
          { slug: "smartphones", nameEn: "Smartphones", nameBn: "স্মার্টফোন" },
          { slug: "tablets", nameEn: "Tablets", nameBn: "ট্যাবলেট" },
        ],
      },
      {
        slug: "audio",
        nameEn: "Audio",
        nameBn: "অডিও",
        children: [
          { slug: "headphones-earbuds", nameEn: "Headphones & Earbuds", nameBn: "হেডফোন" },
          { slug: "speakers", nameEn: "Speakers", nameBn: "স্পিকার" },
        ],
      },
      {
        slug: "computers",
        nameEn: "Computers & Accessories",
        nameBn: "কম্পিউটার",
        children: [{ slug: "computer-accessories", nameEn: "Accessories", nameBn: "অ্যাকসেসরিজ" }],
      },
    ],
  },
  {
    slug: "beauty",
    nameEn: "Beauty",
    nameBn: "বিউটি",
    children: [
      {
        slug: "skincare",
        nameEn: "Skincare",
        nameBn: "স্কিনকেয়ার",
        children: [
          { slug: "cleansers", nameEn: "Cleansers", nameBn: "ক্লিনজার" },
          { slug: "moisturisers", nameEn: "Moisturisers", nameBn: "ময়েশ্চারাইজার" },
        ],
      },
      {
        slug: "makeup",
        nameEn: "Makeup",
        nameBn: "মেকআপ",
        children: [
          { slug: "lip-care", nameEn: "Lip", nameBn: "লিপ" },
          { slug: "face-makeup", nameEn: "Face", nameBn: "ফেস" },
        ],
      },
      { slug: "fragrance", nameEn: "Fragrance", nameBn: "সুগন্ধি" },
    ],
  },
  {
    slug: "home-kitchen",
    nameEn: "Home & Living",
    nameBn: "হোম ও লিভিং",
    children: [
      {
        slug: "kitchen-dining",
        nameEn: "Kitchen & Dining",
        nameBn: "কিচেন ও ডাইনিং",
        children: [
          { slug: "cookware", nameEn: "Cookware", nameBn: "কুকওয়্যার" },
          { slug: "tableware", nameEn: "Tableware", nameBn: "টেবিলওয়্যার" },
        ],
      },
      {
        slug: "home-decor",
        nameEn: "Home Decor",
        nameBn: "হোম ডেকর",
        children: [{ slug: "bedding", nameEn: "Bedding", nameBn: "বিছানার চাদর" }],
      },
    ],
  },
  {
    slug: "grocery",
    nameEn: "Grocery",
    nameBn: "গ্রোসারি",
    children: [
      {
        slug: "pantry",
        nameEn: "Pantry",
        nameBn: "প্যান্ট্রি",
        children: [
          { slug: "honey-spreads", nameEn: "Honey & Spreads", nameBn: "মধু" },
          { slug: "rice-lentils", nameEn: "Rice & Lentils", nameBn: "চাল ও ডাল" },
        ],
      },
      { slug: "beverages", nameEn: "Beverages", nameBn: "পানীয়" },
    ],
  },
  {
    slug: "books",
    nameEn: "Books",
    nameBn: "বই",
    children: [
      { slug: "fiction", nameEn: "Fiction", nameBn: "কল্পকাহিনি" },
      { slug: "academic", nameEn: "Academic", nameBn: "শিক্ষামূলক" },
      { slug: "stationery", nameEn: "Stationery", nameBn: "স্টেশনারি" },
    ],
  },
];

async function upsertCategory(category: SeedCategory, parentId: string | null, sortOrder: number) {
  const data = {
    nameEn: category.nameEn,
    nameBn: category.nameBn ?? null,
    isActive: true,
    parentId,
    sortOrder,
  };
  const saved = await prisma.category.upsert({
    where: { slug: category.slug },
    update: data,
    create: { slug: category.slug, ...data },
    select: { id: true },
  });
  let count = 1;
  const children = category.children ?? [];
  for (const [index, child] of children.entries()) {
    count += await upsertCategory(child, saved.id, index);
  }
  return count;
}

/**
 * Development demo accounts. These only exist so the demo sign-in buttons on
 * the login screens have somewhere real to land; the API refuses demo sign-in
 * in production unless DEMO_LOGIN_ENABLED=true is set deliberately.
 */
const demoAccounts = [
  { phone: "01700000000", name: "ANAN Demo Shopper", role: "CUSTOMER" as const },
  { phone: "01700000001", name: "ANAN Demo Admin", role: "ADMIN" as const },
  { phone: "01700000002", name: "ANAN Demo Seller", role: "SELLER" as const },
];

async function seedDemoAccounts() {
  for (const account of demoAccounts) {
    const user = await prisma.user.upsert({
      where: { phone: account.phone },
      update: { name: account.name, role: account.role, isActive: true, phoneVerifiedAt: new Date() },
      create: {
        phone: account.phone,
        name: account.name,
        role: account.role,
        isActive: true,
        phoneVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    if (account.role === "SELLER") {
      await prisma.sellerProfile.upsert({
        where: { userId: user.id },
        update: { status: "APPROVED", storeName: "ANAN Demo Store" },
        create: {
          userId: user.id,
          storeName: "ANAN Demo Store",
          storeSlug: "anan-demo-store",
          status: "APPROVED",
        },
      });
    }
  }
  console.log(`Seeded ${demoAccounts.length} demo accounts for local sign-in.`);
}

const demoColours = [
  { name: "Maroon", hex: "#7B1E3B" },
  { name: "Navy", hex: "#1F3A5F" },
  { name: "Sand", hex: "#D8C3A5" },
];
const demoSizes = ["S", "M", "L", "XL"];

/** Deterministic 13-digit barcode built from the SKU so seeds stay reproducible. */
function demoBarcode(sku: string) {
  let hash = 0;
  for (const character of sku) hash = (hash * 31 + character.charCodeAt(0)) % 1_000_000_000;
  return `89${String(hash).padStart(9, "0")}0`;
}

/**
 * Colour × size variants with SKU and barcode for products that have none yet.
 * Photos are tagged with a colourway in rotation so every colour has its own
 * shots on the product page. This is demo catalogue data, not seller input.
 */
async function seedDemoVariants() {
  const products = await prisma.product.findMany({
    where: { variants: { none: {} } },
    select: { id: true, slug: true, stockOnHand: true, images: { select: { id: true }, orderBy: { sortOrder: "asc" } } },
    take: 200,
  });

  let variantCount = 0;
  for (const product of products) {
    const prefix = product.slug.replace(/[^a-z0-9]/gi, "").slice(0, 10).toUpperCase();
    const perVariantStock = Math.max(1, Math.floor(product.stockOnHand / (demoColours.length * demoSizes.length)));
    for (const [colourIndex, colour] of demoColours.entries()) {
      for (const [sizeIndex, size] of demoSizes.entries()) {
        const sku = `ANAN-${prefix}-${colour.name.slice(0, 3).toUpperCase()}-${size}`;
        await prisma.productVariant.create({
          data: {
            productId: product.id,
            colorName: colour.name,
            colorHex: colour.hex,
            size,
            sku,
            barcode: demoBarcode(sku),
            stockOnHand: perVariantStock,
            sortOrder: colourIndex * demoSizes.length + sizeIndex,
          },
        });
        variantCount += 1;
      }
    }
    for (const [index, image] of product.images.entries()) {
      await prisma.productImage.update({
        where: { id: image.id },
        data: { colorName: demoColours[index % demoColours.length].name },
      });
    }
  }
  console.log(`Seeded ${variantCount} demo colour/size variants across ${products.length} products.`);
}

/**
 * Demo promotion codes shown in the customer account portal. They are seed
 * data for local development; checkout redemption is not implemented yet.
 */
const demoCoupons = [
  {
    code: "ANAN10",
    title: "10% off your order",
    description: "Save 10% on orders of ৳999 or more, up to ৳200.",
    discountType: "PERCENT" as const,
    discountValue: 10,
    minSpendPaisa: BigInt(99_900),
    maxDiscountPaisa: BigInt(20_000),
  },
  {
    code: "WELCOME150",
    title: "৳150 off your first order",
    description: "A flat ৳150 off once your order reaches ৳1,499.",
    discountType: "FLAT" as const,
    discountValue: 15_000,
    minSpendPaisa: BigInt(149_900),
    maxDiscountPaisa: null,
  },
];

async function seedDemoCoupons() {
  for (const coupon of demoCoupons) {
    await prisma.coupon.upsert({
      where: { code: coupon.code },
      update: { ...coupon, isActive: true },
      create: { ...coupon },
    });
  }
  console.log(`Seeded ${demoCoupons.length} demo coupons.`);
}

/**
 * The honest capability ledger for the platform. Every claim the storefront,
 * Seller Centre and Admin console show comes from these rows, so a planned
 * feature cannot be described as live in one surface and planned in another.
 * Seed updates copy and ordering but never overwrites an Admin-chosen status.
 */
const platformCapabilities = [
  { key: "trust.seller_application", area: "Trust & accounts", label: "Seller application and approval", status: "LIVE" as const, summary: "Seller application is open, but Admin approval is mandatory before selling. An application does not create an approved seller account." },
  { key: "trust.seller_verification", area: "Trust & accounts", label: "Seller verification", status: "PLANNED" as const, summary: "Phone OTP, email and NID verification are intended. NID review starts manual; NID collection is not implemented yet." },
  { key: "trust.customer_account_required", area: "Trust & accounts", label: "Account required at checkout", status: "LIVE" as const, summary: "Checkout requires an ANAN customer account. Guest checkout is not available." },
  { key: "payment.cod", area: "Payments", label: "Cash on delivery", status: "LIVE" as const, summary: "COD is the only implemented payment path today.", detail: "Pay the courier in cash when the order arrives. Stock is revalidated when the order is placed." },
  { key: "payment.bkash", area: "Payments", label: "bKash", status: "PLANNED" as const, summary: "Planned mobile wallet payment. Not integrated, not verified." },
  { key: "payment.nagad", area: "Payments", label: "Nagad", status: "PLANNED" as const, summary: "Planned mobile wallet payment. Not integrated, not verified." },
  { key: "payment.sslcommerz", area: "Payments", label: "SSLCommerz cards", status: "PLANNED" as const, summary: "Planned card gateway. Not integrated, not verified." },
  { key: "orders.parent_child", area: "Orders & fulfilment", label: "Parent and seller orders", status: "LIVE" as const, summary: "Every checkout creates a parent order plus one child order per seller." },
  { key: "orders.acceptance_deadline", area: "Orders & fulfilment", label: "24-hour acceptance", status: "LIVE" as const, summary: "Sellers must accept within 24 hours. Expiry and cancellation foundations plus Admin alerts exist." },
  { key: "fulfilment.seller_managed", area: "Orders & fulfilment", label: "Seller-managed fulfilment", status: "PARTIAL" as const, summary: "Sellers manage their own fulfilment. Multiple courier integrations are a goal, not live." },
  { key: "fulfilment.tracking_manual", area: "Orders & fulfilment", label: "Tracking entry", status: "PARTIAL" as const, summary: "Tracking is entered by the seller or Admin. No live carrier webhook is verified." },
  { key: "returns.foundation", area: "Returns & refunds", label: "Return workflow", status: "PARTIAL" as const, summary: "Return request, seller review and Admin review foundations exist. Refund evidence is manual and external; platform money transfer is not implemented." },
  { key: "seller.earnings_release", area: "Seller earnings & fees", label: "Withdrawable earnings", status: "PLANNED" as const, summary: "Earnings should be withdrawable only after Delivered, the return window has ended and Admin approves. Automated payouts are not implemented." },
  { key: "seller.revenue_model", area: "Seller earnings & fees", label: "Commission-only model", status: "PARTIAL" as const, summary: "Commission-only seller revenue model; no subscription. Seller-specific commission and delivery fee rules are planned." },
  { key: "catalogue.product_approval", area: "Catalogue", label: "Approved catalogue only", status: "LIVE" as const, summary: "Product publishing requires Admin approval. The public catalogue exposes only approved products from approved sellers in active categories." },
  { key: "growth.loyalty_earn", area: "Growth & loyalty", label: "Loyalty earning", status: "LIVE" as const, summary: "1 point per full ৳100 of eligible delivered merchandise subtotal, excluding shipping." },
  { key: "growth.loyalty_redemption", area: "Growth & loyalty", label: "Loyalty redemption", status: "PLANNED" as const, summary: "Redemption, expiry and refund or return clawback are not implemented." },
  { key: "growth.coupons", area: "Growth & loyalty", label: "Coupons", status: "PLANNED" as const, summary: "Coupons are planned. Demo codes are displayed, but checkout redemption is not implemented." },
  { key: "social.one_media", area: "Social Studio", label: "One media per post", status: "LIVE" as const, summary: "One image OR one video per post. No carousel." },
  { key: "social.commerce", area: "Social Studio", label: "Organic only", status: "PLANNED" as const, summary: "No paid sponsored placement, DMs or live commerce. Organic-only, with moderation and reporting as prerequisites." },
  { key: "social.age_gate", area: "Social Studio", label: "18+ content", status: "TARGET" as const, summary: "18+ content remains disabled until genuine age assurance exists." },
  { key: "security.staff_2fa", area: "Security & legal", label: "Staff 2FA", status: "PLANNED" as const, summary: "Admin/Staff password plus authenticator 2FA is a target, not verified complete." },
  { key: "legal.documents", area: "Security & legal", label: "Legal and privacy", status: "PLANNED" as const, summary: "Legal documents, versioned acceptance, privacy export/deletion and marketing opt-out are planned." },
  { key: "support.sla", area: "Support & launch", label: "Support response targets", status: "TARGET" as const, summary: "Response targets are goals, not staffed guarantees." },
  { key: "launch.path", area: "Support & launch", label: "Launch path", status: "TARGET" as const, summary: "Private test, then beta, then public with QA, recovery, rollback and Admin sign-off." },
];

const seedSupportSla = [
  { priority: "Normal", targetMinutes: 1440 },
  { priority: "Medium", targetMinutes: 720 },
  { priority: "High", targetMinutes: 240 },
  { priority: "Urgent", targetMinutes: 60 },
];

const seedLaunchPhases = [
  { key: "private_test", label: "Private test", status: "IN_PROGRESS" as const, detail: "Local QA, recovery checks and Admin walkthrough." },
  { key: "beta", label: "Beta", status: "PENDING" as const, detail: "Limited sellers and shoppers with support staffing proven." },
  { key: "public", label: "Public launch", status: "PENDING" as const, detail: "QA, recovery, rollback plan and Admin sign-off recorded." },
];

async function seedPlatformPolicies() {
  for (const [index, capability] of platformCapabilities.entries()) {
    await prisma.platformCapability.upsert({
      where: { key: capability.key },
      update: {
        area: capability.area,
        label: capability.label,
        summary: capability.summary,
        sortOrder: index,
      },
      create: { ...capability, sortOrder: index },
    });
  }
  for (const [index, target] of seedSupportSla.entries()) {
    await prisma.supportSlaTarget.upsert({
      where: { priority: target.priority },
      update: { targetMinutes: target.targetMinutes, sortOrder: index },
      create: { ...target, sortOrder: index },
    });
  }
  for (const [index, phase] of seedLaunchPhases.entries()) {
    await prisma.launchPhase.upsert({
      where: { key: phase.key },
      update: { label: phase.label, detail: phase.detail, sortOrder: index },
      create: { ...phase, sortOrder: index },
    });
  }
  console.log(`Seeded ${platformCapabilities.length} platform capabilities, ${seedSupportSla.length} support targets and ${seedLaunchPhases.length} launch phases.`);
}

async function main() {
  let total = 0;
  for (const [index, category] of categories.entries()) {
    total += await upsertCategory(category, null, index);
  }
  console.log(`Seeded ${total} ANAN categories across ${categories.length} mother categories.`);
  await seedDemoAccounts();
  await seedDemoCoupons();
  await seedDemoVariants();
  await seedPlatformPolicies();
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
