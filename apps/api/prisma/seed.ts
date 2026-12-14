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
    nameEn: "Fashion & Lifestyle",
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
        nameEn: "Mobile & Accessories",
        nameBn: "মোবাইল ও আনুষঙ্গিক সামগ্রী",
        children: [
          { slug: "smartphones", nameEn: "Smartphones", nameBn: "স্মার্টফোন" },
          { slug: "feature-phones", nameEn: "Feature Phones", nameBn: "ফিচার ফোন" },
          { slug: "tablets", nameEn: "Tablets", nameBn: "ট্যাবলেট" },
          { slug: "mobile-covers", nameEn: "Mobile Covers", nameBn: "মোবাইল কভার" },
          { slug: "chargers-cables", nameEn: "Chargers & Cables", nameBn: "চার্জার ও কেবল" },
          { slug: "power-banks", nameEn: "Power Banks", nameBn: "পাওয়ার ব্যাংক" },
        ],
      },
      {
        slug: "audio",
        nameEn: "Audio & Accessories",
        nameBn: "অডিও ও অ্যাকসেসরিজ",
        children: [
          { slug: "headphones-earbuds", nameEn: "Headphones & Earbuds", nameBn: "হেডফোন ও ইয়ারবাড" },
          { slug: "speakers", nameEn: "Speakers", nameBn: "স্পিকার" },
          { slug: "microphones", nameEn: "Microphones", nameBn: "মাইক্রোফোন" },
        ],
      },
      {
        slug: "computers",
        nameEn: "Computers & Laptops",
        nameBn: "কম্পিউটার ও ল্যাপটপ",
        children: [
          { slug: "laptops", nameEn: "Laptops", nameBn: "ল্যাপটপ" },
          { slug: "desktop-computers", nameEn: "Desktop Computers", nameBn: "ডেস্কটপ কম্পিউটার" },
          { slug: "monitors", nameEn: "Monitors", nameBn: "মনিটর" },
          { slug: "keyboards", nameEn: "Keyboards", nameBn: "কীবোর্ড" },
          { slug: "computer-mouse", nameEn: "Mouse", nameBn: "মাউস" },
          { slug: "computer-components", nameEn: "Computer Components", nameBn: "কম্পিউটার যন্ত্রাংশ" },
          { slug: "computer-accessories", nameEn: "Accessories", nameBn: "অ্যাকসেসরিজ" },
        ],
      },
    ],
  },
  {
    slug: "ai-software",
    nameEn: "AI & Software",
    nameBn: "এআই ও সফটওয়্যার",
    children: [
      {
        slug: "ai-subscriptions",
        nameEn: "AI Subscriptions",
        nameBn: "এআই সাবস্ক্রিপশন",
        children: [
          { slug: "chatgpt-subscription", nameEn: "ChatGPT Subscription", nameBn: "চ্যাটজিপিটি সাবস্ক্রিপশন" },
          { slug: "claude-subscription", nameEn: "Claude Subscription", nameBn: "ক্লড সাবস্ক্রিপশন" },
          { slug: "gemini-subscription", nameEn: "Gemini Subscription", nameBn: "জেমিনি সাবস্ক্রিপশন" },
          { slug: "perplexity-subscription", nameEn: "Perplexity Subscription", nameBn: "পারপ্লেক্সিটি সাবস্ক্রিপশন" },
        ],
      },
      {
        slug: "ai-tools",
        nameEn: "AI Tools",
        nameBn: "এআই টুলস",
        children: [
          { slug: "ai-image-generation", nameEn: "AI Image Generation", nameBn: "এআই ইমেজ জেনারেশন" },
          { slug: "ai-video-generation", nameEn: "AI Video Generation", nameBn: "এআই ভিডিও জেনারেশন" },
          { slug: "ai-writing-tools", nameEn: "AI Writing Tools", nameBn: "এআই রাইটিং টুলস" },
          { slug: "ai-coding-tools", nameEn: "AI Coding Tools", nameBn: "এআই কোডিং টুলস" },
          { slug: "ai-voice-tools", nameEn: "AI Voice Tools", nameBn: "এআই ভয়েস টুলস" },
        ],
      },
      {
        slug: "software-licenses",
        nameEn: "Software & Licenses",
        nameBn: "সফটওয়্যার ও লাইসেন্স",
        children: [
          { slug: "antivirus", nameEn: "Antivirus", nameBn: "অ্যান্টিভাইরাস" },
          { slug: "office-software", nameEn: "Office Software", nameBn: "অফিস সফটওয়্যার" },
          { slug: "design-software", nameEn: "Design Software", nameBn: "ডিজাইন সফটওয়্যার" },
          { slug: "developer-software", nameEn: "Developer Software", nameBn: "ডেভেলপার সফটওয়্যার" },
        ],
      },
    ],
  },
  {
    slug: "gaming",
    nameEn: "Gaming",
    nameBn: "গেমিং",
    children: [
      {
        slug: "game-top-up",
        nameEn: "Game Top-up",
        nameBn: "গেম টপ-আপ",
        children: [
          { slug: "free-fire-diamonds", nameEn: "Free Fire Diamonds", nameBn: "ফ্রি ফায়ার ডায়মন্ড" },
          { slug: "pubg-uc", nameEn: "PUBG UC", nameBn: "পাবজি ইউসি" },
          { slug: "mobile-legends-diamonds", nameEn: "Mobile Legends Diamonds", nameBn: "মোবাইল লেজেন্ডস ডায়মন্ড" },
          { slug: "other-game-credits", nameEn: "Other Game Credits", nameBn: "অন্যান্য গেম ক্রেডিট" },
        ],
      },
      {
        slug: "gaming-accessories",
        nameEn: "Gaming Accessories",
        nameBn: "গেমিং অ্যাকসেসরিজ",
        children: [
          { slug: "gaming-mouse", nameEn: "Gaming Mouse", nameBn: "গেমিং মাউস" },
          { slug: "gaming-keyboard", nameEn: "Gaming Keyboard", nameBn: "গেমিং কীবোর্ড" },
          { slug: "gaming-headset", nameEn: "Gaming Headset", nameBn: "গেমিং হেডসেট" },
          { slug: "controllers", nameEn: "Controllers", nameBn: "কন্ট্রোলার" },
        ],
      },
    ],
  },
  {
    slug: "gift-cards-vouchers",
    nameEn: "Gift Cards & Vouchers",
    nameBn: "গিফট কার্ড ও ভাউচার",
    children: [
      {
        slug: "gift-cards",
        nameEn: "Gift Cards",
        nameBn: "গিফট কার্ড",
        children: [
          { slug: "digital-gift-cards", nameEn: "Digital Gift Cards", nameBn: "ডিজিটাল গিফট কার্ড" },
          { slug: "store-gift-cards", nameEn: "Store Gift Cards", nameBn: "স্টোর গিফট কার্ড" },
        ],
      },
      {
        slug: "vouchers",
        nameEn: "Vouchers",
        nameBn: "ভাউচার",
        children: [
          { slug: "service-vouchers", nameEn: "Service Vouchers", nameBn: "সার্ভিস ভাউচার" },
          { slug: "digital-credit", nameEn: "Digital Credit", nameBn: "ডিজিটাল ক্রেডিট" },
        ],
      },
    ],
  },
  {
    slug: "beauty",
    nameEn: "Beauty & Personal Care",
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
    nameEn: "Books & Education",
    nameBn: "বই ও শিক্ষা",
    children: [
      { slug: "fiction", nameEn: "Fiction", nameBn: "কল্পকাহিনি" },
      { slug: "academic", nameEn: "Academic", nameBn: "শিক্ষামূলক" },
      { slug: "stationery", nameEn: "Stationery", nameBn: "স্টেশনারি" },
      { slug: "courses", nameEn: "Courses", nameBn: "কোর্স" },
      { slug: "learning-tools", nameEn: "Learning Tools", nameBn: "লার্নিং টুলস" },
    ],
  },
];

type SeedAttribute = {
  categorySlug: string;
  key: string;
  labelEn: string;
  labelBn?: string;
  type: "TEXT" | "NUMBER" | "DROPDOWN" | "MULTI_SELECT" | "BOOLEAN" | "COLOR" | "SIZE" | "DATE";
  isRequired?: boolean;
  isFilterable?: boolean;
  options?: { value: string; labelEn: string; labelBn?: string }[];
};

/** A few Admin-defined fields so the seller form demonstrates dynamic attributes. */
const categoryAttributes: SeedAttribute[] = [
  {
    categorySlug: "smartphones",
    key: "ram",
    labelEn: "RAM",
    labelBn: "র‍্যাম",
    type: "DROPDOWN",
    isRequired: true,
    isFilterable: true,
    options: ["4GB", "6GB", "8GB", "12GB", "16GB"].map((value) => ({ value, labelEn: value })),
  },
  {
    categorySlug: "smartphones",
    key: "storage",
    labelEn: "Storage",
    labelBn: "স্টোরেজ",
    type: "DROPDOWN",
    isRequired: true,
    isFilterable: true,
    options: ["64GB", "128GB", "256GB", "512GB", "1TB"].map((value) => ({ value, labelEn: value })),
  },
  { categorySlug: "smartphones", key: "battery", labelEn: "Battery", type: "TEXT", isFilterable: true },
  { categorySlug: "smartphones", key: "display", labelEn: "Display", type: "TEXT" },
  {
    categorySlug: "game-top-up",
    key: "game",
    labelEn: "Game",
    labelBn: "গেম",
    type: "DROPDOWN",
    isRequired: true,
    isFilterable: true,
    options: ["Free Fire", "PUBG Mobile", "Mobile Legends"].map((value) => ({ value, labelEn: value })),
  },
  {
    categorySlug: "game-top-up",
    key: "region",
    labelEn: "Region",
    labelBn: "রিজিয়ন",
    type: "DROPDOWN",
    isRequired: true,
    isFilterable: true,
    options: ["Bangladesh", "Global"].map((value) => ({ value, labelEn: value })),
  },
  { categorySlug: "game-top-up", key: "player-id", labelEn: "Player ID", labelBn: "প্লেয়ার আইডি", type: "TEXT", isRequired: true },
  {
    categorySlug: "ai-subscriptions",
    key: "provider",
    labelEn: "Provider",
    labelBn: "প্রোভাইডার",
    type: "DROPDOWN",
    isRequired: true,
    isFilterable: true,
    options: ["ChatGPT", "Claude", "Gemini", "Perplexity"].map((value) => ({ value, labelEn: value })),
  },
  { categorySlug: "ai-subscriptions", key: "plan", labelEn: "Plan", labelBn: "প্ল্যান", type: "TEXT", isRequired: true },
  {
    categorySlug: "ai-subscriptions",
    key: "duration",
    labelEn: "Duration",
    labelBn: "মেয়াদ",
    type: "DROPDOWN",
    isFilterable: true,
    options: ["1 Month", "3 Months", "6 Months", "12 Months"].map((value) => ({ value, labelEn: value })),
  },
  { categorySlug: "ai-subscriptions", key: "activation", labelEn: "Activation method", type: "TEXT" },
  { categorySlug: "laptops", key: "processor", labelEn: "Processor", type: "TEXT", isRequired: true, isFilterable: true },
  {
    categorySlug: "laptops",
    key: "ram",
    labelEn: "RAM",
    type: "DROPDOWN",
    isFilterable: true,
    options: ["8GB", "16GB", "32GB", "64GB"].map((value) => ({ value, labelEn: value })),
  },
  {
    categorySlug: "laptops",
    key: "ssd",
    labelEn: "SSD",
    type: "DROPDOWN",
    isFilterable: true,
    options: ["256GB", "512GB", "1TB", "2TB"].map((value) => ({ value, labelEn: value })),
  },
  { categorySlug: "laptops", key: "gpu", labelEn: "Graphics (GPU)", type: "TEXT" },
  {
    categorySlug: "software-licenses",
    key: "license-type",
    labelEn: "License type",
    type: "DROPDOWN",
    isRequired: true,
    isFilterable: true,
    options: ["Personal", "Business", "Education"].map((value) => ({ value, labelEn: value })),
  },
  { categorySlug: "software-licenses", key: "device-limit", labelEn: "Device limit", type: "NUMBER" },
  { categorySlug: "gift-cards", key: "value", labelEn: "Card value", type: "NUMBER", isRequired: true, isFilterable: true },
  {
    categorySlug: "gift-cards",
    key: "currency",
    labelEn: "Currency",
    type: "DROPDOWN",
    isRequired: true,
    options: ["BDT", "USD"].map((value) => ({ value, labelEn: value })),
  },
  {
    categorySlug: "gift-cards",
    key: "region",
    labelEn: "Region",
    type: "DROPDOWN",
    isFilterable: true,
    options: ["Bangladesh", "Global"].map((value) => ({ value, labelEn: value })),
  },
];

async function seedCategoryAttributes() {
  let count = 0;
  for (const [index, attribute] of categoryAttributes.entries()) {
    const category = await prisma.category.findUnique({ where: { slug: attribute.categorySlug }, select: { id: true } });
    if (!category) continue;
    const data = {
      labelEn: attribute.labelEn,
      labelBn: attribute.labelBn ?? null,
      type: attribute.type,
      isRequired: attribute.isRequired ?? false,
      isFilterable: attribute.isFilterable ?? false,
      isVisible: true,
      isActive: true,
      sortOrder: index,
    };
    const saved = await prisma.categoryAttribute.upsert({
      where: { categoryId_key: { categoryId: category.id, key: attribute.key } },
      update: data,
      create: { categoryId: category.id, key: attribute.key, ...data },
      select: { id: true },
    });
    await prisma.categoryAttributeOption.deleteMany({ where: { attributeId: saved.id } });
    if (attribute.options?.length) {
      await prisma.categoryAttributeOption.createMany({
        data: attribute.options.map((option, sortOrder) => ({
          attributeId: saved.id,
          value: option.value,
          labelEn: option.labelEn,
          labelBn: option.labelBn ?? null,
          sortOrder,
        })),
      });
    }
    count += 1;
  }
  console.log(`Seeded ${count} category attributes.`);
}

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
/** Same canonical form the API uses for lookups (`017...` -> `+88017...`). */
function toSeedPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.startsWith("0") && digits.length === 11 ? `+880${digits.slice(1)}` : phone;
}

const demoAccounts = [
  { phone: "+8801700000000", name: "ANAN Demo Shopper", role: "CUSTOMER" as const },
  { phone: "+8801700000001", name: "ANAN Demo Admin", role: "ADMIN" as const },
  { phone: "+8801700000002", name: "ANAN Demo Seller", role: "SELLER" as const },
];

async function seedDemoAccounts() {
  for (const account of demoAccounts) {
    const user = await prisma.user.upsert({
      where: { phone: account.phone },
      update: {
        name: account.name,
        role: account.role,
        isActive: true,
        phoneVerifiedAt: new Date(),
        normalizedPhone: toSeedPhone(account.phone),
      },
      create: {
        phone: account.phone,
        normalizedPhone: toSeedPhone(account.phone),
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
    // Two slugs can share their first ten characters (variant-fixture-plain and
    // variant-fixture-multi both start with VARIANTFIX), so a deterministic
    // slug hash keeps each SKU globally unique and the seed re-runnable.
    let slugHash = 7;
    for (const character of product.slug) slugHash = (slugHash * 31 + character.charCodeAt(0)) % 1_000_000;
    const uniqueSuffix = String(slugHash).padStart(6, "0");
    const perVariantStock = Math.max(1, Math.floor(product.stockOnHand / (demoColours.length * demoSizes.length)));
    for (const [colourIndex, colour] of demoColours.entries()) {
      for (const [sizeIndex, size] of demoSizes.entries()) {
        const sku = `ANAN-${prefix}-${uniqueSuffix}-${colour.name.slice(0, 3).toUpperCase()}-${size}`;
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
  { key: "payment.cod", area: "Payments", label: "Cash on delivery", status: "LIVE" as const, summary: "Pay the courier in cash when the order arrives.", detail: "Pay the courier in cash when the order arrives. Stock is revalidated when the order is placed." },
  { key: "payment.bkash", area: "Payments", label: "bKash", status: "PARTIAL" as const, summary: "Personal bKash number, switched on by an Admin. A buyer's claim is matched from the forwarded payment SMS or approved by hand." },
  { key: "payment.nagad", area: "Payments", label: "Nagad", status: "PARTIAL" as const, summary: "Personal Nagad number, switched on by an Admin. Verified from the forwarded payment SMS or by an Admin." },
  { key: "payment.sslcommerz", area: "Payments", label: "SSLCommerz cards", status: "PARTIAL" as const, summary: "Hosted checkout with card/bKash/bank redirect, server-side validation and an idempotent IPN inbox. Shown at checkout only when live credentials are configured." },
  { key: "payment.bkash_merchant", area: "Payments", label: "bKash merchant", status: "PARTIAL" as const, summary: "bKash merchant checkout through the official tokenized gateway. Shown at checkout only when merchant credentials are configured." },
  { key: "orders.parent_child", area: "Orders & fulfilment", label: "Parent and seller orders", status: "LIVE" as const, summary: "Every checkout creates a parent order plus one child order per seller." },
  { key: "orders.acceptance_deadline", area: "Orders & fulfilment", label: "24-hour acceptance", status: "LIVE" as const, summary: "Sellers must accept within 24 hours. Expiry and cancellation foundations plus Admin alerts exist." },
  { key: "fulfilment.seller_managed", area: "Orders & fulfilment", label: "Seller-managed fulfilment", status: "PARTIAL" as const, summary: "Sellers manage their own fulfilment with their own courier accounts. Enabled couriers appear in the live delivery policy." },
  { key: "fulfilment.tracking_manual", area: "Orders & fulfilment", label: "Tracking entry", status: "PARTIAL" as const, summary: "Sellers book parcels with their own courier accounts and tracking updates flow back automatically where the courier supports it." },
  { key: "returns.foundation", area: "Returns & refunds", label: "Return workflow", status: "PARTIAL" as const, summary: "Return request, seller review and Admin review exist. Gateway refunds for SSLCommerz and bKash merchant run through the central refund service; COD and personal-number refunds stay manual." },
  { key: "seller.earnings_release", area: "Seller earnings & fees", label: "Withdrawable earnings", status: "PLANNED" as const, summary: "Earnings should be withdrawable only after Delivered, the return window has ended and Admin approves. Automated payouts are not implemented." },
  { key: "seller.revenue_model", area: "Seller earnings & fees", label: "Commission-only model", status: "PARTIAL" as const, summary: "Commission-only seller revenue model; no subscription. Seller-specific commission and delivery fee rules are planned." },
  { key: "catalogue.product_approval", area: "Catalogue", label: "Approved catalogue only", status: "LIVE" as const, summary: "Product publishing requires Admin approval. The public catalogue exposes only approved products from approved sellers in active categories." },
  { key: "growth.loyalty_earn", area: "Growth & loyalty", label: "Loyalty earning", status: "LIVE" as const, summary: "1 point per full ৳100 of eligible delivered merchandise subtotal, excluding shipping." },
  { key: "growth.loyalty_redemption", area: "Growth & loyalty", label: "Loyalty redemption", status: "LIVE" as const, summary: "Redemption (100 points = 1 BDT off, capped at goods total), cancel-refund of spent points and refund/return clawback are implemented; expiry policy pending." },
  { key: "growth.coupons", area: "Growth & loyalty", label: "Coupons", status: "LIVE" as const, summary: "Promo codes are redeemed and priced on the server at checkout." },
  { key: "social.one_media", area: "Social Studio", label: "One media per post", status: "LIVE" as const, summary: "One image OR one video per post. No carousel." },
  { key: "social.commerce", area: "Social Studio", label: "Organic only", status: "PLANNED" as const, summary: "No paid sponsored placement, DMs or live commerce. Organic-only, with moderation and reporting as prerequisites." },
  { key: "social.age_gate", area: "Social Studio", label: "18+ content", status: "TARGET" as const, summary: "18+ content remains disabled until genuine age assurance exists." },
  { key: "digital.fulfilment", area: "Digital commerce", label: "Digital delivery", status: "LIVE" as const, summary: "Paid digital orders deliver a stock code, an instant download or a supplier licence. A stuck order is recovered or moved to Admin review automatically." },
  { key: "digital.subscriptions", area: "Digital commerce", label: "Terms and renewals", status: "LIVE" as const, summary: "Plan terms start at delivery, renewals need explicit consent, and a refund cancels the active term." },
  { key: "digital.supplier_api", area: "Digital commerce", label: "Supplier API integration", status: "PARTIAL" as const, summary: "A supplier adapter exists and is tested against a mock supplier. No real supplier credential has been verified, so a live supplier call is not proven." },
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

async function seedDeliveryRates() {
  // Cash-on-delivery shipping by destination division. The checkout reads this
  // table on every quote and order, so ops can change a fee without a deploy.
  const rates = [
    { division: "DHAKA", feePaisa: 7000n, freeAboveSubtotalPaisa: 250000n, minDays: 1, maxDays: 3 },
    { division: "CHATTOGRAM", feePaisa: 10000n, freeAboveSubtotalPaisa: 250000n, minDays: 2, maxDays: 4 },
    { division: "SYLHET", feePaisa: 12000n, freeAboveSubtotalPaisa: 250000n, minDays: 3, maxDays: 5 },
    { division: "KHULNA", feePaisa: 12000n, freeAboveSubtotalPaisa: 250000n, minDays: 3, maxDays: 5 },
    { division: "RAJSHAHI", feePaisa: 12000n, freeAboveSubtotalPaisa: 250000n, minDays: 3, maxDays: 5 },
    { division: "BARISHAL", feePaisa: 12000n, freeAboveSubtotalPaisa: 250000n, minDays: 3, maxDays: 5 },
    { division: "RANGPUR", feePaisa: 12000n, freeAboveSubtotalPaisa: 250000n, minDays: 3, maxDays: 5 },
    { division: "MYMENSINGH", feePaisa: 12000n, freeAboveSubtotalPaisa: 250000n, minDays: 3, maxDays: 5 },
    { division: "DEFAULT", feePaisa: 15000n, freeAboveSubtotalPaisa: null, minDays: 4, maxDays: 6 },
  ];
  for (const rate of rates) {
    await prisma.deliveryRate.upsert({
      where: { division: rate.division },
      update: { feePaisa: rate.feePaisa, freeAboveSubtotalPaisa: rate.freeAboveSubtotalPaisa, minDays: rate.minDays, maxDays: rate.maxDays, active: true },
      create: rate,
    });
  }
  console.log(`Seeded ${rates.length} delivery rates.`);
}

async function main() {
  let total = 0;
  for (const [index, category] of categories.entries()) {
    total += await upsertCategory(category, null, index);
  }
  console.log(`Seeded ${total} ANAN categories across ${categories.length} mother categories.`);
  await seedCategoryAttributes();
  await seedDemoAccounts();
  await seedDemoCoupons();
  await seedDemoVariants();
  await seedPlatformPolicies();
  await seedDeliveryRates();
}

export { main };

// Run directly when invoked as the entry point (e.g. `tsx prisma/seed.ts`).
// `seed-all.ts` imports `main` instead; without this guard the import starts a
// second seed pass that races the first one and fails on the
// CategoryAttributeOption (attributeId, value) unique index.
if (require.main === module) {
  main()
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => prisma.$disconnect());
}
