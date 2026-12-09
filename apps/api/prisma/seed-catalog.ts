/**
 * Storefront catalogue seed.
 *
 * The storefront, category pages and product detail pages read everything from
 * the API, but the database shipped with only variant fixtures and no approved
 * products. This seed fills the catalogue with deterministic demo data so every
 * surface has real rows to render: four approved stores, category artwork, and
 * thirty approved products spread across the nine mother categories.
 *
 * It is idempotent: products and stores are upserted by slug, and each product's
 * images and variants are rebuilt each run. Nothing here touches user orders.
 *
 * `prisma db seed` reaches this file through `seed-all.ts`.
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/** Verified Unsplash photo ids (each returns 200) used for demo product art. */
const PHOTO = {
  clothingRail: "photo-1445205170230-053b83016050",
  curatedClothing: "photo-1490481651871-ab68de25d43d",
  tshirt: "photo-1521572163474-6864f9cf17ab",
  panjabi: "photo-1618354691373-d851c5c3a990",
  saree: "photo-1594633312681-425c7b97ccd1",
  shoes: "photo-1542291026-7eec264c27ff",
  sneaker: "photo-1560343090-f0409e92791a",
  bag: "photo-1584917865442-de89df76afd3",
  backpack: "photo-1553062407-98eeb64c6a62",
  watch: "photo-1523275335684-37898b6baf30",
  sunglasses: "photo-1572635196237-14b3f281503f",
  electronics: "photo-1498049794561-7780e7231661",
  headphones: "photo-1505740420928-5e560c06d30e",
  earbuds: "photo-1585386959984-a4155224a1ad",
  laptop: "photo-1517336714731-489689fd1ca8",
  laptopAlt: "photo-1587829741301-dc798b83add3",
  camera: "photo-1526170375885-4d8ecf77b99f",
  beautyFlatlay: "photo-1596462502278-27bfdc403348",
  skincare: "photo-1556228720-195a672e8a03",
  perfume: "photo-1594223274512-ad4803739b7c",
  kitchen: "photo-1556911220-bff31c812dba",
  kitchenAlt: "photo-1556909212-d5b604d0c90d",
  candle: "photo-1607082348824-0a96f2a4b9da",
  produce: "photo-1542838132-92c53300491e",
  rice: "photo-1587049352846-4a222e784d38",
  book: "photo-1512820790803-83ca734da794",
  bookAlt: "photo-1544947950-fa07a98d237f",
  gaming: "photo-1542751371-adc38448a05e",
  gift: "photo-1513885535751-8b9238bd345a",
  interior: "photo-1494438639946-1ebd1d20bf85",
  ai: "photo-1677442136019-21780ecad995",
} as const;

/**
 * Absolute media URLs are stored as the `storageKey`; the fragment keeps the
 * unique index happy when two products share a photo, and is never sent to the
 * image host. `publicMediaUrl` returns absolute keys unchanged.
 */
function photo(photoId: string, slug: string, index = 1) {
  return `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=900&q=80#anan-${slug}-${index}`;
}

type StoreSeed = {
  phone: string;
  ownerName: string;
  storeName: string;
  storeSlug: string;
  tagline: string;
  description: string;
  businessCategory: string;
  city: string;
  themeColor: string;
  logoPhoto: string;
  bannerPhoto: string;
};

const stores: StoreSeed[] = [
  {
    phone: "01700000011",
    ownerName: "Dhaka Threads",
    storeName: "Dhaka Threads",
    storeSlug: "dhaka-threads",
    tagline: "Handloom and everyday fashion, cut in Dhaka.",
    description:
      "A small Dhaka studio working with handloom weavers for panjabis, sarees and everyday cotton. Every order is packed by the same team that designs it.",
    businessCategory: "Fashion",
    city: "Dhaka",
    themeColor: "#B03A5B",
    logoPhoto: PHOTO.panjabi,
    bannerPhoto: PHOTO.clothingRail,
  },
  {
    phone: "01700000012",
    ownerName: "Gadget Bazar",
    storeName: "Gadget Bazar",
    storeSlug: "gadget-bazar",
    tagline: "Tested electronics with real warranty cards.",
    description:
      "Phones, laptops and audio checked in-house before dispatch. Warranty claims are handled by the store, not pushed back to the buyer.",
    businessCategory: "Electronics",
    city: "Chattogram",
    themeColor: "#1F4E79",
    logoPhoto: PHOTO.earbuds,
    bannerPhoto: PHOTO.electronics,
  },
  {
    phone: "01700000013",
    ownerName: "Glow & Co.",
    storeName: "Glow & Co.",
    storeSlug: "glow-co",
    tagline: "Skin-first beauty without the noise.",
    description:
      "Dermatologist-reviewed skincare and fragrance with full ingredient lists on every listing. No imported testers, no expired stock.",
    businessCategory: "Beauty",
    city: "Dhaka",
    themeColor: "#A8557F",
    logoPhoto: PHOTO.skincare,
    bannerPhoto: PHOTO.beautyFlatlay,
  },
  {
    phone: "01700000014",
    ownerName: "HomeRoot",
    storeName: "HomeRoot",
    storeSlug: "homeroot",
    tagline: "Useful things for a Bangladeshi kitchen and home.",
    description:
      "Cookware, bedding and tableware chosen for daily use: repairable, replaceable parts, and honest material claims.",
    businessCategory: "Home & Living",
    city: "Sylhet",
    themeColor: "#3F6B4F",
    logoPhoto: PHOTO.kitchen,
    bannerPhoto: PHOTO.interior,
  },
];

/** Category artwork for the nine mother categories, served from the database. */
const categoryMedia: { slug: string; photo: string; icon: string; descriptionEn: string }[] = [
  {
    slug: "fashion",
    photo: PHOTO.clothingRail,
    icon: "shirt",
    descriptionEn: "Panjabis, sarees, kurtis and everyday cotton from Bangladeshi studios.",
  },
  {
    slug: "electronics",
    photo: PHOTO.electronics,
    icon: "smartphone",
    descriptionEn: "Phones, laptops, audio and accessories with store-backed warranty.",
  },
  {
    slug: "ai-software",
    photo: PHOTO.ai,
    icon: "sparkles",
    descriptionEn: "AI subscriptions, software licences and digital tools.",
  },
  {
    slug: "gaming",
    photo: PHOTO.gaming,
    icon: "gamepad-2",
    descriptionEn: "Controllers, headsets, gaming mice and in-game credits.",
  },
  {
    slug: "gift-cards-vouchers",
    photo: PHOTO.gift,
    icon: "gift",
    descriptionEn: "Gift cards, store credit and service vouchers delivered instantly.",
  },
  {
    slug: "beauty",
    photo: PHOTO.beautyFlatlay,
    icon: "sparkle",
    descriptionEn: "Skincare, makeup and fragrance with full ingredient lists.",
  },
  {
    slug: "home-kitchen",
    photo: PHOTO.kitchen,
    icon: "sofa",
    descriptionEn: "Cookware, bedding and tableware built for daily use.",
  },
  {
    slug: "grocery",
    photo: PHOTO.produce,
    icon: "shopping-basket",
    descriptionEn: "Rice, lentils, honey, tea and pantry staples.",
  },
  {
    slug: "books",
    photo: PHOTO.book,
    icon: "book-open",
    descriptionEn: "Fiction, academic titles, stationery and learning tools.",
  },
];

type ProductSeed = {
  slug: string;
  nameEn: string;
  nameBn: string;
  brand: string;
  categorySlug: string;
  storeSlug: string;
  /** Price in whole taka; stored as integer paisa. */
  price: number;
  compareAt?: number;
  stock: number;
  photos: [string, string?, string?];
  shortDescriptionEn: string;
  shortDescriptionBn: string;
  descriptionEn: string;
  returnDays: number;
  warrantyDays: number;
  weightGrams: number | null;
  /** Apparel gets colour × size variants; everything else a single default SKU. */
  variant: "apparel" | "single";
  attributes: { label: string; value: string }[];
  keywords: string;
};

const products: ProductSeed[] = [
  {
    slug: "handloom-cotton-panjabi",
    nameEn: "Handloom Cotton Panjabi",
    nameBn: "হ্যান্ডলুম কটন পাঞ্জাবি",
    brand: "Dhaka Threads",
    categorySlug: "men-panjabi",
    storeSlug: "dhaka-threads",
    price: 2490,
    compareAt: 3290,
    stock: 28,
    photos: [PHOTO.panjabi, PHOTO.clothingRail, PHOTO.curatedClothing],
    shortDescriptionEn: "Soft handloom cotton, side pockets, cut for local weather.",
    shortDescriptionBn: "নরম হ্যান্ডলুম কটন, পাশে পকেট, দেশের আবহাওয়ার জন্য কাটা।",
    descriptionEn:
      "A straight-cut panjabi in breathable handloom cotton with a mandarin collar and two side pockets. Woven in Pabna and stitched in small batches, so the weave has a little texture rather than a printed finish.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 420,
    variant: "apparel",
    attributes: [
      { label: "Fabric", value: "Handloom cotton" },
      { label: "Collar", value: "Mandarin" },
      { label: "Pockets", value: "2 side" },
    ],
    keywords: "panjabi punjabi handloom cotton eid menswear পাঞ্জাবি",
  },
  {
    slug: "oxford-casual-shirt",
    nameEn: "Oxford Casual Shirt",
    nameBn: "অক্সফোর্ড ক্যাজুয়াল শার্ট",
    brand: "Dhaka Threads",
    categorySlug: "men-shirts",
    storeSlug: "dhaka-threads",
    price: 1590,
    stock: 34,
    photos: [PHOTO.tshirt, PHOTO.curatedClothing],
    shortDescriptionEn: "Everyday oxford weave that survives a full week of wear.",
    shortDescriptionBn: "প্রতিদিন পরার মতো অক্সফোর্ড শার্ট, সপ্তাহভর পরলেও ঠিক থাকে।",
    descriptionEn:
      "A regular-fit oxford shirt with a button-down collar and one chest pocket. Pre-shrunk so the first wash does not change the fit.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 320,
    variant: "apparel",
    attributes: [
      { label: "Fabric", value: "Cotton oxford" },
      { label: "Fit", value: "Regular" },
    ],
    keywords: "shirt oxford formal casual menswear শার্ট",
  },
  {
    slug: "indigo-jamdani-saree",
    nameEn: "Indigo Jamdani Saree",
    nameBn: "ইন্ডিগো জামদানি শাড়ি",
    brand: "Dhaka Threads",
    categorySlug: "women-saree",
    storeSlug: "dhaka-threads",
    price: 4890,
    compareAt: 5900,
    stock: 9,
    photos: [PHOTO.saree, PHOTO.clothingRail],
    shortDescriptionEn: "Hand-woven Jamdani in natural indigo, with blouse piece.",
    shortDescriptionBn: "প্রাকৃতিক নীল রঙে হাতে বোনা জামদানি, ব্লাউজ পিসসহ।",
    descriptionEn:
      "A 12-haath Jamdani woven on a pit loom, with an unstitched blouse piece. Natural indigo dyed, so the colour deepens slightly over the first few washes.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 600,
    variant: "apparel",
    attributes: [
      { label: "Weave", value: "Jamdani" },
      { label: "Length", value: "12 haath" },
      { label: "Includes", value: "Blouse piece" },
    ],
    keywords: "saree jamdani indigo women traditional শাড়ি জামদানি",
  },
  {
    slug: "printed-cotton-kurti",
    nameEn: "Printed Cotton Kurti",
    nameBn: "প্রিন্টেড কটন কুর্তি",
    brand: "Dhaka Threads",
    categorySlug: "women-kurti",
    storeSlug: "dhaka-threads",
    price: 1290,
    compareAt: 1590,
    stock: 41,
    photos: [PHOTO.curatedClothing, PHOTO.saree],
    shortDescriptionEn: "Straight-cut kurti with block-printed cotton, three-quarter sleeve.",
    shortDescriptionBn: "স্ট্রেইট কাট কুর্তি, ব্লক-প্রিন্টেড কটন, থ্রি-কোয়ার্টার হাতা।",
    descriptionEn:
      "A breathable daily kurti with side slits and a block-printed front panel. Colours stay in the first rinse; wash separately for the first two washes.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 260,
    variant: "apparel",
    attributes: [
      { label: "Fabric", value: "Cotton" },
      { label: "Sleeve", value: "Three-quarter" },
    ],
    keywords: "kurti kurta women cotton print কুর্তি",
  },
  {
    slug: "kids-graphic-tee",
    nameEn: "Kids Graphic Tee",
    nameBn: "কিডস গ্রাফিক টি-শার্ট",
    brand: "Dhaka Threads",
    categorySlug: "kids-boys",
    storeSlug: "dhaka-threads",
    price: 590,
    compareAt: 790,
    stock: 52,
    photos: [PHOTO.tshirt],
    shortDescriptionEn: "Combed cotton tee with a soft-hand print, ages 3–10.",
    shortDescriptionBn: "কম্বড কটন টি-শার্ট, নরম প্রিন্ট, ৩–১০ বছর।",
    descriptionEn:
      "A combed cotton tee with a water-based print that stays soft on skin. Ribbed neckline survives repeated washing.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 140,
    variant: "apparel",
    attributes: [
      { label: "Fabric", value: "Combed cotton" },
      { label: "Age", value: "3–10 years" },
    ],
    keywords: "kids tshirt boys girls cotton children টি-শার্ট",
  },
  {
    slug: "slim-fit-chino-pants",
    nameEn: "Slim Fit Chino Pants",
    nameBn: "স্লিম ফিট চিনো প্যান্ট",
    brand: "Dhaka Threads",
    categorySlug: "men-pants",
    storeSlug: "dhaka-threads",
    price: 2190,
    stock: 19,
    photos: [PHOTO.shoes, PHOTO.curatedClothing],
    shortDescriptionEn: "Stretch cotton chinos with a clean taper and four pockets.",
    shortDescriptionBn: "স্ট্রেচ কটন চিনো, চার পকেট, ক্লিন টেপার।",
    descriptionEn:
      "Cotton twill with a little elastane so they move without sagging. Mid-rise waist, tapered leg, machine washable.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 520,
    variant: "apparel",
    attributes: [
      { label: "Fabric", value: "Cotton twill" },
      { label: "Fit", value: "Slim tapered" },
    ],
    keywords: "pants chinos trousers men pant প্যান্ট",
  },
  {
    slug: "floral-midi-dress",
    nameEn: "Floral Midi Dress",
    nameBn: "ফ্লোরাল মিডি ড্রেস",
    brand: "Dhaka Threads",
    categorySlug: "women-dresses",
    storeSlug: "dhaka-threads",
    price: 2990,
    compareAt: 3690,
    stock: 13,
    photos: [PHOTO.curatedClothing, PHOTO.clothingRail],
    shortDescriptionEn: "Lined cotton midi with a gathered waist and pockets.",
    shortDescriptionBn: "লাইনড কটন মিডি, গ্যাদার্ড কোমর, পকেটসহ।",
    descriptionEn:
      "A midi dress in mid-weight cotton with a full lining, gathered waist and deep side pockets. Falls below the knee.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 380,
    variant: "apparel",
    attributes: [
      { label: "Fabric", value: "Cotton, lined" },
      { label: "Length", value: "Midi" },
    ],
    keywords: "dress midi women floral ড্রেস",
  },
  {
    slug: "everyday-cotton-tops",
    nameEn: "Everyday Cotton Tops",
    nameBn: "এভরিডে কটন টপস",
    brand: "Dhaka Threads",
    categorySlug: "women-tops",
    storeSlug: "dhaka-threads",
    price: 990,
    stock: 37,
    photos: [PHOTO.clothingRail, PHOTO.curatedClothing],
    shortDescriptionEn: "Pack-friendly cotton tops with a relaxed shoulder.",
    shortDescriptionBn: "আরামদায়ক কাঁধের কটন টপস, সহজে ভাঁজ হয়।",
    descriptionEn:
      "Soft cotton tops with a relaxed drop shoulder and a straight hem. Cut to work under a panjabi jacket or on their own.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 180,
    variant: "apparel",
    attributes: [
      { label: "Fabric", value: "Cotton" },
      { label: "Fit", value: "Relaxed" },
    ],
    keywords: "tops blouse women cotton টপস",
  },
  {
    slug: "anan-phone-x2-128gb",
    nameEn: "ANAN Phone X2 128GB",
    nameBn: "আনান ফোন এক্স২ ১২৮জিবি",
    brand: "ANAN",
    categorySlug: "smartphones",
    storeSlug: "gadget-bazar",
    price: 24990,
    compareAt: 27990,
    stock: 14,
    photos: [PHOTO.electronics, PHOTO.camera],
    shortDescriptionEn: "6.5\" 120Hz AMOLED, 5000mAh, 33W charger in the box.",
    shortDescriptionBn: "৬.৫\" ১২০Hz AMOLED, ৫০০০mAh, বক্সে ৩৩W চার্জার।",
    descriptionEn:
      "A mid-range phone with a 6.5-inch 120Hz AMOLED panel, 5000mAh battery, 33W fast charging and 128GB storage. Official warranty handled by the store.",
    returnDays: 7,
    warrantyDays: 365,
    weightGrams: 195,
    variant: "single",
    attributes: [
      { label: "Display", value: "6.5\" AMOLED 120Hz" },
      { label: "Battery", value: "5000mAh" },
      { label: "Storage", value: "128GB" },
    ],
    keywords: "phone smartphone mobile android ফোন স্মার্টফোন",
  },
  {
    slug: "noise-cancel-earbuds-pro",
    nameEn: "Noise-Cancel Earbuds Pro",
    nameBn: "নয়েজ-ক্যানসেল ইয়ারবাডস প্রো",
    brand: "Sonic",
    categorySlug: "headphones-earbuds",
    storeSlug: "gadget-bazar",
    price: 3490,
    compareAt: 4490,
    stock: 31,
    photos: [PHOTO.earbuds, PHOTO.headphones],
    shortDescriptionEn: "Hybrid ANC, 28-hour case, USB-C and wireless charging.",
    shortDescriptionBn: "হাইব্রিড ANC, ২৮ ঘণ্টার কেস, USB-C ও ওয়্যারলেস চার্জিং।",
    descriptionEn:
      "Hybrid active noise cancellation with a transparency mode, 6 hours per charge and 28 hours with the case. IPX4, so sweat is fine.",
    returnDays: 7,
    warrantyDays: 180,
    weightGrams: 60,
    variant: "single",
    attributes: [
      { label: "Battery", value: "6h + 22h case" },
      { label: "Water resistance", value: "IPX4" },
    ],
    keywords: "earbuds headphones anc bluetooth ইয়ারবাড হেডফোন",
  },
  {
    slug: "fast-power-bank-20000",
    nameEn: "20,000mAh Fast Power Bank",
    nameBn: "২০,০০০mAh ফাস্ট পাওয়ার ব্যাংক",
    brand: "Sonic",
    categorySlug: "power-banks",
    storeSlug: "gadget-bazar",
    price: 2190,
    stock: 0,
    photos: [PHOTO.electronics],
    shortDescriptionEn: "22.5W output, two USB-A and one USB-C port, airline safe.",
    shortDescriptionBn: "২২.৫W আউটপুট, দুটি USB-A ও একটি USB-C পোর্ট।",
    descriptionEn:
      "A 20,000mAh pack with 22.5W fast output and pass-through charging. Under the 100Wh airline limit.",
    returnDays: 7,
    warrantyDays: 180,
    weightGrams: 430,
    variant: "single",
    attributes: [
      { label: "Capacity", value: "20,000mAh" },
      { label: "Output", value: "22.5W" },
    ],
    keywords: "power bank charger battery পাওয়ার ব্যাংক",
  },
  {
    slug: "thin-laptop-14-16gb",
    nameEn: "14\" Thin Laptop 16GB / 512GB",
    nameBn: "১৪\" থিন ল্যাপটপ ১৬জিবি / ৫১২জিবি",
    brand: "Nexon",
    categorySlug: "laptops",
    storeSlug: "gadget-bazar",
    price: 74900,
    stock: 6,
    photos: [PHOTO.laptop, PHOTO.laptopAlt],
    shortDescriptionEn: "1.3kg aluminium body, backlit keyboard, 10-hour battery.",
    shortDescriptionBn: "১.৩ কেজি অ্যালুমিনিয়াম বডি, ব্যাকলিট কীবোর্ড, ১০ ঘণ্টা ব্যাটারি।",
    descriptionEn:
      "A 14-inch laptop for study and office work: 16GB RAM, 512GB NVMe storage, backlit keyboard and a 65W USB-C charger. Windows licence included.",
    returnDays: 7,
    warrantyDays: 365,
    weightGrams: 1300,
    variant: "single",
    attributes: [
      { label: "RAM", value: "16GB" },
      { label: "Storage", value: "512GB NVMe" },
      { label: "Weight", value: "1.3kg" },
    ],
    keywords: "laptop notebook computer ল্যাপটপ",
  },
  {
    slug: "portable-bluetooth-speaker",
    nameEn: "Portable Bluetooth Speaker",
    nameBn: "পোর্টেবল ব্লুটুথ স্পিকার",
    brand: "Sonic",
    categorySlug: "speakers",
    storeSlug: "gadget-bazar",
    price: 2890,
    compareAt: 3500,
    stock: 18,
    photos: [PHOTO.headphones, PHOTO.electronics],
    shortDescriptionEn: "12W stereo, IPX6 splash resistant, 14-hour playtime.",
    shortDescriptionBn: "১২W স্টেরিও, IPX6 ওয়াটার রেজিস্ট্যান্ট, ১৪ ঘণ্টা প্লেটাইম।",
    descriptionEn:
      "A 12W stereo speaker with a passive bass radiator, IPX6 splash resistance and USB-C charging. Pairs two units for stereo.",
    returnDays: 7,
    warrantyDays: 180,
    weightGrams: 620,
    variant: "single",
    attributes: [
      { label: "Output", value: "12W stereo" },
      { label: "Playtime", value: "14 hours" },
    ],
    keywords: "speaker bluetooth audio স্পিকার",
  },
  {
    slug: "clear-shockproof-phone-case",
    nameEn: "Clear Shockproof Phone Case",
    nameBn: "ক্লিয়ার শকপ্রুফ ফোন কেস",
    brand: "Sonic",
    categorySlug: "mobile-covers",
    storeSlug: "gadget-bazar",
    price: 390,
    stock: 72,
    photos: [PHOTO.electronics],
    shortDescriptionEn: "Anti-yellow TPU with raised camera lip.",
    shortDescriptionBn: "অ্যান্টি-ইয়েলো TPU, ক্যামেরার চারপাশে উঁচু বর্ডার।",
    descriptionEn:
      "A clear TPU case with reinforced corners and a raised lip around the camera. Resists yellowing for at least a year.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 40,
    variant: "single",
    attributes: [
      { label: "Material", value: "TPU" },
      { label: "Compatibility", value: "ANAN Phone X2" },
    ],
    keywords: "phone case cover mobile কেস কভার",
  },
  {
    slug: "usb-c-fast-charger-65w",
    nameEn: "USB-C Fast Charger 65W",
    nameBn: "USB-C ফাস্ট চার্জার ৬৫W",
    brand: "Sonic",
    categorySlug: "chargers-cables",
    storeSlug: "gadget-bazar",
    price: 1890,
    stock: 44,
    photos: [PHOTO.electronics],
    shortDescriptionEn: "GaN charger with two USB-C and one USB-A port.",
    shortDescriptionBn: "GaN চার্জার, দুটি USB-C ও একটি USB-A পোর্ট।",
    descriptionEn:
      "A 65W GaN charger that powers a laptop and a phone together. Foldable pins, over-current protection, one-year warranty.",
    returnDays: 7,
    warrantyDays: 365,
    weightGrams: 120,
    variant: "single",
    attributes: [
      { label: "Output", value: "65W total" },
      { label: "Ports", value: "2× USB-C, 1× USB-A" },
    ],
    keywords: "charger usb-c fast gan চার্জার",
  },
  {
    slug: "vitamin-c-serum-30ml",
    nameEn: "Vitamin C Serum 30ml",
    nameBn: "ভিটামিন সি সিরাম ৩০ml",
    brand: "Glow Lab",
    categorySlug: "moisturisers",
    storeSlug: "glow-co",
    price: 1290,
    compareAt: 1590,
    stock: 48,
    photos: [PHOTO.skincare, PHOTO.beautyFlatlay],
    shortDescriptionEn: "10% stabilised vitamin C with hyaluronic acid.",
    shortDescriptionBn: "১০% স্ট্যাবিলাইজড ভিটামিন সি ও হায়ালুরোনিক অ্যাসিড।",
    descriptionEn:
      "A lightweight serum with 10% stabilised vitamin C and hyaluronic acid. Amber glass bottle, full ingredient list on the label.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 90,
    variant: "single",
    attributes: [
      { label: "Key actives", value: "10% vitamin C, HA" },
      { label: "Volume", value: "30ml" },
    ],
    keywords: "serum vitamin c skincare face সিরাম",
  },
  {
    slug: "matte-lip-set-3",
    nameEn: "Matte Lip Set (3 Shades)",
    nameBn: "ম্যাট লিপ সেট (৩ শেড)",
    brand: "Glow Lab",
    categorySlug: "lip-care",
    storeSlug: "glow-co",
    price: 890,
    stock: 33,
    photos: [PHOTO.beautyFlatlay],
    shortDescriptionEn: "Three transfer-resistant matte shades, 4.5g each.",
    shortDescriptionBn: "তিনটি ট্রান্সফার-রেজিস্ট্যান্ট ম্যাট শেড, প্রতিটি ৪.৫ গ্রাম।",
    descriptionEn:
      "Three matte lip colours that stay put through tea and lunch. Non-drying formula with shea butter.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 80,
    variant: "single",
    attributes: [
      { label: "Shades", value: "3 matte" },
      { label: "Weight", value: "4.5g each" },
    ],
    keywords: "lipstick matte makeup লিপস্টিক",
  },
  {
    slug: "gentle-face-wash-150ml",
    nameEn: "Gentle Face Wash 150ml",
    nameBn: "জেন্টল ফেস ওয়াশ ১৫০ml",
    brand: "Glow Lab",
    categorySlug: "cleansers",
    storeSlug: "glow-co",
    price: 490,
    compareAt: 650,
    stock: 0,
    photos: [PHOTO.skincare],
    shortDescriptionEn: "Sulphate-free gel cleanser for daily use.",
    shortDescriptionBn: "সালফেট-মুক্ত জেল ক্লিনজার, প্রতিদিন ব্যবহারের জন্য।",
    descriptionEn:
      "A sulphate-free gel cleanser that removes sunscreen without stripping. pH 5.5, fragrance-free.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 190,
    variant: "single",
    attributes: [
      { label: "Type", value: "Gel cleanser" },
      { label: "pH", value: "5.5" },
    ],
    keywords: "face wash cleanser skincare ফেসওয়াশ",
  },
  {
    slug: "oud-eau-de-parfum-50ml",
    nameEn: "Oud Eau de Parfum 50ml",
    nameBn: "উদ অউ দে পারফুম ৫০ml",
    brand: "Glow Lab",
    categorySlug: "fragrance",
    storeSlug: "glow-co",
    price: 3490,
    stock: 12,
    photos: [PHOTO.perfume, PHOTO.beautyFlatlay],
    shortDescriptionEn: "Warm oud and amber, 8-hour wear, alcohol-based.",
    shortDescriptionBn: "উষ্ণ উদ ও অ্যাম্বার, ৮ ঘণ্টা স্থায়িত্ব।",
    descriptionEn:
      "An oud-forward eau de parfum with amber and a little rose. Alcohol-based, so it projects rather than sits close to the skin.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 220,
    variant: "single",
    attributes: [
      { label: "Notes", value: "Oud, amber, rose" },
      { label: "Volume", value: "50ml" },
    ],
    keywords: "perfume fragrance attar পারফিউম",
  },
  {
    slug: "nonstick-cookware-set-5pc",
    nameEn: "Non-stick Cookware Set (5 pc)",
    nameBn: "নন-স্টিক কুকওয়্যার সেট (৫ পিস)",
    brand: "HomeRoot",
    categorySlug: "cookware",
    storeSlug: "homeroot",
    price: 5490,
    compareAt: 6990,
    stock: 10,
    photos: [PHOTO.kitchen, PHOTO.kitchenAlt],
    shortDescriptionEn: "Induction-ready pans with a PFOA-free coating.",
    shortDescriptionBn: "ইনডাকশন-রেডি প্যান, PFOA-মুক্ত কোটিং।",
    descriptionEn:
      "Five pieces: a frying pan, a wok, two saucepans and a lid set. Forged aluminium base works on induction and gas.",
    returnDays: 7,
    warrantyDays: 90,
    weightGrams: 3200,
    variant: "single",
    attributes: [
      { label: "Pieces", value: "5" },
      { label: "Base", value: "Induction ready" },
    ],
    keywords: "cookware pan kitchen nonstick রান্নার পাত্র",
  },
  {
    slug: "cotton-bedsheet-queen",
    nameEn: "Cotton Bedsheet — Queen",
    nameBn: "কটন বেডশিট — কুইন",
    brand: "HomeRoot",
    categorySlug: "bedding",
    storeSlug: "homeroot",
    price: 2490,
    stock: 26,
    photos: [PHOTO.interior, PHOTO.kitchenAlt],
    shortDescriptionEn: "300 thread count cotton with two pillow covers.",
    shortDescriptionBn: "৩০০ থ্রেড কাউন্ট কটন, দুটি বালিশের কভারসহ।",
    descriptionEn:
      "A queen-size cotton bedsheet with two matching pillow covers. Pre-washed so it softens from the first night.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 1100,
    variant: "single",
    attributes: [
      { label: "Size", value: "Queen (60×80 in)" },
      { label: "Thread count", value: "300" },
    ],
    keywords: "bedsheet bedding cotton চাদর বিছানা",
  },
  {
    slug: "ceramic-dinner-set-16pc",
    nameEn: "Ceramic Dinner Set (16 pc)",
    nameBn: "সিরামিক ডিনার সেট (১৬ পিস)",
    brand: "HomeRoot",
    categorySlug: "tableware",
    storeSlug: "homeroot",
    price: 3990,
    compareAt: 4890,
    stock: 15,
    photos: [PHOTO.kitchenAlt, PHOTO.kitchen],
    shortDescriptionEn: "Microwave and dishwasher safe, chip-resistant glaze.",
    shortDescriptionBn: "মাইক্রোওয়েভ ও ডিশওয়াশার সেফ, চিপ-রেজিস্ট্যান্ট গ্লেজ।",
    descriptionEn:
      "Four dinner plates, four side plates, four bowls and four mugs in glazed ceramic. Safe for microwave and dishwasher.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 7200,
    variant: "single",
    attributes: [
      { label: "Pieces", value: "16" },
      { label: "Material", value: "Glazed ceramic" },
    ],
    keywords: "dinner set plate bowl tableware ডিনার সেট",
  },
  {
    slug: "premium-miniket-rice-5kg",
    nameEn: "Premium Miniket Rice 5kg",
    nameBn: "প্রিমিয়াম মিনিকেট চাল ৫ কেজি",
    brand: "HomeRoot",
    categorySlug: "rice-lentils",
    storeSlug: "homeroot",
    price: 890,
    stock: 60,
    photos: [PHOTO.rice, PHOTO.produce],
    shortDescriptionEn: "Sorted, polished miniket rice in a resealable bag.",
    shortDescriptionBn: "বাছাই করা মিনিকেট চাল, রিসিলেবল ব্যাগে।",
    descriptionEn:
      "Five kilograms of sorted miniket rice, packed the week it ships. Resealable bag keeps moisture out.",
    returnDays: 3,
    warrantyDays: 0,
    weightGrams: 5000,
    variant: "single",
    attributes: [
      { label: "Weight", value: "5kg" },
      { label: "Type", value: "Miniket" },
    ],
    keywords: "rice miniket grocery চাল",
  },
  {
    slug: "sundarban-honey-500g",
    nameEn: "Sundarban Honey 500g",
    nameBn: "সুন্দরবনের মধু ৫০০ গ্রাম",
    brand: "HomeRoot",
    categorySlug: "honey-spreads",
    storeSlug: "homeroot",
    price: 750,
    compareAt: 900,
    stock: 23,
    photos: [PHOTO.produce, PHOTO.rice],
    shortDescriptionEn: "Raw honey from Sundarban cooperatives, glass jar.",
    shortDescriptionBn: "সুন্দরবনের সমবায় থেকে সংগৃহীত প্রাকৃতিক মধু, কাচের জার।",
    descriptionEn:
      "Raw, unheated honey collected by Sundarban cooperatives. Crystallises naturally in winter, which is expected, not spoilage.",
    returnDays: 3,
    warrantyDays: 0,
    weightGrams: 500,
    variant: "single",
    attributes: [
      { label: "Weight", value: "500g" },
      { label: "Processing", value: "Raw, unheated" },
    ],
    keywords: "honey sundarban grocery মধু",
  },
  {
    slug: "ceylon-tea-400g",
    nameEn: "Ceylon Tea 400g",
    nameBn: "সিলন চা ৪০০ গ্রাম",
    brand: "HomeRoot",
    categorySlug: "beverages",
    storeSlug: "homeroot",
    price: 620,
    stock: 39,
    photos: [PHOTO.produce],
    shortDescriptionEn: "Single-origin Ceylon leaf tea, 400g pouch.",
    shortDescriptionBn: "সিঙ্গেল-অরিজিন সিলন লিফ টি, ৪০০ গ্রাম পাউচ।",
    descriptionEn:
      "A bright Ceylon leaf tea that takes milk well. 400g foil pouch with a resealable zip.",
    returnDays: 3,
    warrantyDays: 0,
    weightGrams: 400,
    variant: "single",
    attributes: [
      { label: "Weight", value: "400g" },
      { label: "Origin", value: "Sri Lanka" },
    ],
    keywords: "tea ceylon beverage চা",
  },
  {
    slug: "the-quiet-city-novel",
    nameEn: "The Quiet City — Novel",
    nameBn: "দ্য কোয়ায়েট সিটি — উপন্যাস",
    brand: "Ananya Press",
    categorySlug: "fiction",
    storeSlug: "dhaka-threads",
    price: 450,
    compareAt: 550,
    stock: 14,
    photos: [PHOTO.book, PHOTO.bookAlt],
    shortDescriptionEn: "A Dhaka family story across three generations.",
    shortDescriptionBn: "ঢাকার একটি পরিবারের তিন প্রজন্মের গল্প।",
    descriptionEn:
      "Paperback, 312 pages. A family in Old Dhaka navigates a changing city across three generations.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 320,
    variant: "single",
    attributes: [
      { label: "Format", value: "Paperback" },
      { label: "Pages", value: "312" },
    ],
    keywords: "book novel fiction bangla বই উপন্যাস",
  },
  {
    slug: "hsc-physics-guide",
    nameEn: "HSC Physics Guide",
    nameBn: "এইচএসসি পদার্থবিজ্ঞান গাইড",
    brand: "Ananya Press",
    categorySlug: "academic",
    storeSlug: "dhaka-threads",
    price: 380,
    stock: 29,
    photos: [PHOTO.bookAlt, PHOTO.book],
    shortDescriptionEn: "Board-aligned HSC physics with solved past papers.",
    shortDescriptionBn: "বোর্ড-অনুযায়ী এইচএসসি পদার্থবিজ্ঞান, সমাধানসহ।",
    descriptionEn:
      "Covers the full HSC physics syllabus with worked examples and ten years of board questions with solutions.",
    returnDays: 7,
    warrantyDays: 0,
    weightGrams: 640,
    variant: "single",
    attributes: [
      { label: "Level", value: "HSC" },
      { label: "Pages", value: "488" },
    ],
    keywords: "hsc physics academic book গাইড পদার্থবিজ্ঞান",
  },
  {
    slug: "wireless-gaming-controller",
    nameEn: "Wireless Gaming Controller",
    nameBn: "ওয়্যারলেস গেমিং কন্ট্রোলার",
    brand: "Sonic",
    categorySlug: "controllers",
    storeSlug: "gadget-bazar",
    price: 4290,
    compareAt: 4990,
    stock: 16,
    photos: [PHOTO.gaming],
    shortDescriptionEn: "Bluetooth and 2.4GHz, hall-effect sticks, 20-hour battery.",
    shortDescriptionBn: "ব্লুটুথ ও 2.4GHz, হল-ইফেক্ট স্টিক, ২০ ঘণ্টা ব্যাটারি।",
    descriptionEn:
      "A controller with drift-resistant hall-effect sticks, Bluetooth and a 2.4GHz dongle. Works with PC and Android.",
    returnDays: 7,
    warrantyDays: 180,
    weightGrams: 280,
    variant: "single",
    attributes: [
      { label: "Connection", value: "Bluetooth / 2.4GHz" },
      { label: "Battery", value: "20 hours" },
    ],
    keywords: "controller gamepad gaming কন্ট্রোলার গেমিং",
  },
  {
    slug: "rgb-gaming-mouse",
    nameEn: "RGB Gaming Mouse",
    nameBn: "আরজিবি গেমিং মাউস",
    brand: "Sonic",
    categorySlug: "gaming-mouse",
    storeSlug: "gadget-bazar",
    price: 1890,
    stock: 24,
    photos: [PHOTO.gaming, PHOTO.laptopAlt],
    shortDescriptionEn: "16,000 DPI sensor, six programmable buttons.",
    shortDescriptionBn: "১৬,০০০ DPI সেন্সর, ছয়টি প্রোগ্রামেবল বাটন।",
    descriptionEn:
      "A lightweight wired mouse with a 16,000 DPI sensor, six programmable buttons and adjustable RGB.",
    returnDays: 7,
    warrantyDays: 180,
    weightGrams: 90,
    variant: "single",
    attributes: [
      { label: "Sensor", value: "16,000 DPI" },
      { label: "Buttons", value: "6 programmable" },
    ],
    keywords: "mouse gaming rgb মাউস",
  },
  {
    slug: "surround-gaming-headset",
    nameEn: "Surround Gaming Headset",
    nameBn: "সারাউন্ড গেমিং হেডসেট",
    brand: "Sonic",
    categorySlug: "gaming-headset",
    storeSlug: "gadget-bazar",
    price: 3490,
    compareAt: 3990,
    stock: 11,
    photos: [PHOTO.headphones, PHOTO.gaming],
    shortDescriptionEn: "Virtual 7.1, detachable mic, memory-foam cups.",
    shortDescriptionBn: "ভার্চুয়াল 7.1, খোলা যায় এমন মাইক, মেমোরি-ফোম কাপ।",
    descriptionEn:
      "A virtual 7.1 headset with a detachable noise-cancelling mic and memory-foam ear cups for long sessions.",
    returnDays: 7,
    warrantyDays: 180,
    weightGrams: 320,
    variant: "single",
    attributes: [
      { label: "Audio", value: "Virtual 7.1" },
      { label: "Mic", value: "Detachable" },
    ],
    keywords: "headset gaming headphone হেডসেট",
  },
  {
    slug: "chatgpt-plus-activation-card",
    nameEn: "ChatGPT Plus — 1 Month Activation Card",
    nameBn: "চ্যাটজিপিটি প্লাস — ১ মাসের অ্যাক্টিভেশন কার্ড",
    brand: "OpenAI",
    categorySlug: "chatgpt-subscription",
    storeSlug: "gadget-bazar",
    price: 2200,
    compareAt: 2500,
    stock: 40,
    photos: [PHOTO.ai],
    shortDescriptionEn: "Scratch card delivered by courier; redeem code activates one month.",
    shortDescriptionBn: "কুরিয়ারে ডেলিভারি হওয়া স্ক্র্যাচ কার্ড; কোড রিডিম করলে এক মাস চালু হবে।",
    descriptionEn:
      "A sealed activation card for one month of ChatGPT Plus. The code is printed inside a scratch panel and can be redeemed once. Delivery is physical so the card cannot be intercepted in transit.",
    returnDays: 3,
    warrantyDays: 0,
    weightGrams: 40,
    variant: "single",
    attributes: [
      { label: "Duration", value: "1 month" },
      { label: "Delivery", value: "Physical scratch card" },
    ],
    keywords: "chatgpt plus ai subscription card চ্যাটজিপিটি সাবস্ক্রিপশন",
  },
  {
    slug: "antivirus-1-year-key-card",
    nameEn: "Antivirus 1-Year Key Card",
    nameBn: "অ্যান্টিভাইরাস ১ বছরের কী কার্ড",
    brand: "ShieldSoft",
    categorySlug: "office-software",
    storeSlug: "gadget-bazar",
    price: 1290,
    stock: 55,
    photos: [PHOTO.laptopAlt, PHOTO.ai],
    shortDescriptionEn: "One-device licence, sealed key card, activation support included.",
    shortDescriptionBn: "এক ডিভাইসের লাইসেন্স, সিল করা কী কার্ড, অ্যাক্টিভেশন সাপোর্টসহ।",
    descriptionEn:
      "A one-year antivirus licence for one device, supplied as a sealed key card. The store helps with activation over chat if the code is rejected.",
    returnDays: 3,
    warrantyDays: 365,
    weightGrams: 40,
    variant: "single",
    attributes: [
      { label: "Licence", value: "1 year, 1 device" },
      { label: "Format", value: "Key card" },
    ],
    keywords: "antivirus software licence key অ্যান্টিভাইরাস সফটওয়্যার",
  },
  {
    slug: "anan-gift-card-1000",
    nameEn: "ANAN Gift Card — ৳1,000",
    nameBn: "আনান গিফট কার্ড — ৳১,০০০",
    brand: "ANAN",
    categorySlug: "store-gift-cards",
    storeSlug: "homeroot",
    price: 1000,
    stock: 100,
    photos: [PHOTO.gift],
    shortDescriptionEn: "Physical gift card, valid for one year on any ANAN order.",
    shortDescriptionBn: "ফিজিক্যাল গিফট কার্ড, এক বছরের জন্য যেকোনো আনান অর্ডারে ব্যবহারযোগ্য।",
    descriptionEn:
      "A physical ANAN gift card loaded with ৳1,000. Valid for one year from delivery on any product sold by an approved ANAN store. Balance checks are handled by customer support.",
    returnDays: 3,
    warrantyDays: 365,
    weightGrams: 30,
    variant: "single",
    attributes: [
      { label: "Value", value: "৳1,000" },
      { label: "Validity", value: "1 year" },
    ],
    keywords: "gift card voucher উপহার কার্ড গিফট ভাউচার",
  },
];

const demoColours = [
  { name: "Maroon", hex: "#7B1E3B" },
  { name: "Navy", hex: "#1F3A5F" },
  { name: "Sand", hex: "#D8C3A5" },
];
const demoSizes = ["S", "M", "L", "XL"];

/** Deterministic 8-digit product code so re-running the seed keeps the same code. */
function productCode(slug: string) {
  let hash = 0;
  for (const character of slug) hash = (hash * 31 + character.charCodeAt(0)) % 1_000_000;
  return `81${String(hash).padStart(6, "0")}`;
}

/** Deterministic 13-digit barcode; the unique index needs a stable value. */
function barcode(seed: string) {
  let hash = 0;
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) % 1_000_000_000;
  return `97${String(hash).padStart(9, "0")}0`;
}

async function seedStores() {
  for (const store of stores) {
    const user = await prisma.user.upsert({
      where: { phone: store.phone },
      update: {
        name: store.ownerName,
        role: "SELLER",
        isActive: true,
        phoneVerifiedAt: new Date(),
        normalizedPhone: store.phone.replace(/^0/, "+880"),
      },
      create: {
        phone: store.phone,
        normalizedPhone: store.phone.replace(/^0/, "+880"),
        name: store.ownerName,
        role: "SELLER",
        isActive: true,
        phoneVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    await prisma.sellerProfile.upsert({
      where: { userId: user.id },
      update: {
        storeName: store.storeName,
        storeSlug: store.storeSlug,
        status: "APPROVED",
        isPublished: true,
        tagline: store.tagline,
        description: store.description,
        businessCategory: store.businessCategory,
        city: store.city,
        themeColor: store.themeColor,
        logoUrl: photo(store.logoPhoto, store.storeSlug, 1),
        bannerUrl: photo(store.bannerPhoto, store.storeSlug, 2),
        contactEmail: `${store.storeSlug}@anan.example`,
        verifiedAt: new Date("2026-11-01T09:00:00.000Z"),
        commissionRateBps: 800,
      },
      create: {
        userId: user.id,
        storeName: store.storeName,
        storeSlug: store.storeSlug,
        status: "APPROVED",
        isPublished: true,
        tagline: store.tagline,
        description: store.description,
        businessCategory: store.businessCategory,
        city: store.city,
        themeColor: store.themeColor,
        logoUrl: photo(store.logoPhoto, store.storeSlug, 1),
        bannerUrl: photo(store.bannerPhoto, store.storeSlug, 2),
        contactEmail: `${store.storeSlug}@anan.example`,
        verifiedAt: new Date("2026-11-01T09:00:00.000Z"),
        commissionRateBps: 800,
      },
    });
  }
  console.log(`Seeded ${stores.length} approved demo stores.`);
}

async function seedCategoryMedia() {
  let updated = 0;
  for (const media of categoryMedia) {
    const result = await prisma.category.updateMany({
      where: { slug: media.slug },
      data: {
        imageUrl: photo(media.photo, `category-${media.slug}`, 1),
        icon: media.icon,
        descriptionEn: media.descriptionEn,
        seoTitle: `${media.slug.replace(/-/g, " ")} in Bangladesh`,
        seoDescription: media.descriptionEn,
      },
    });
    updated += result.count;
  }
  console.log(`Updated artwork for ${updated} mother categories.`);
}

async function seedProducts() {
  let count = 0;
  for (const [index, seed] of products.entries()) {
    const category = await prisma.category.findUnique({ where: { slug: seed.categorySlug }, select: { id: true } });
    const seller = await prisma.sellerProfile.findUnique({ where: { storeSlug: seed.storeSlug }, select: { id: true } });
    if (!category || !seller) {
      console.warn(`Skipping ${seed.slug}: missing category ${seed.categorySlug} or store ${seed.storeSlug}.`);
      continue;
    }

    const createdAt = new Date(Date.UTC(2026, 10, 30 - index, 10, 0, 0));
    const data = {
      sellerId: seller.id,
      categoryId: category.id,
      nameEn: seed.nameEn,
      nameBn: seed.nameBn,
      brand: seed.brand,
      shortDescriptionEn: seed.shortDescriptionEn,
      shortDescriptionBn: seed.shortDescriptionBn,
      descriptionEn: seed.descriptionEn,
      descriptionBn: null,
      tags: [seed.brand.toLowerCase(), seed.categorySlug, "anan-demo"],
      searchKeywords: seed.keywords,
      productType: "PHYSICAL" as const,
      visibility: "PUBLIC" as const,
      pricePaisa: BigInt(seed.price * 100),
      compareAtPricePaisa: seed.compareAt ? BigInt(seed.compareAt * 100) : null,
      stockOnHand: seed.stock,
      lowStockAlert: 5,
      weightGrams: seed.weightGrams,
      manufacturer: seed.brand,
      countryOfOrigin: "Bangladesh",
      warrantyDays: seed.warrantyDays,
      returnDays: seed.returnDays,
      returnEligible: true,
      attributes: seed.attributes,
      seoTitle: `${seed.nameEn} | ANAN`,
      seoDescription: seed.shortDescriptionEn,
      status: "APPROVED" as const,
      publishedAt: createdAt,
      reviewedAt: createdAt,
    };

    const product = await prisma.product.upsert({
      where: { slug: seed.slug },
      update: { ...data, productCode: productCode(seed.slug) },
      create: { slug: seed.slug, productCode: productCode(seed.slug), createdAt, ...data },
      select: { id: true },
    });

    await prisma.productImage.deleteMany({ where: { productId: product.id } });
    await prisma.productVariant.deleteMany({ where: { productId: product.id } });

    const photos = seed.photos.filter((entry): entry is string => Boolean(entry));
    await prisma.productImage.createMany({
      data: photos.map((photoId, position) => ({
        productId: product.id,
        storageKey: photo(photoId, seed.slug, position + 1),
        contentType: "image/jpeg",
        sizeBytes: 180_000,
        altText: `${seed.nameEn}${position === 0 ? "" : ` — view ${position + 1}`}`,
        sortOrder: position,
        isPrimary: position === 0,
        status: "APPROVED" as const,
      })),
    });

    if (seed.variant === "apparel") {
      const perVariantStock = Math.max(1, Math.floor(seed.stock / (demoColours.length * demoSizes.length)));
      let sortOrder = 0;
      for (const colour of demoColours) {
        for (const size of demoSizes) {
          const sku = `ANAN-${seed.slug.toUpperCase()}-${colour.name.slice(0, 3).toUpperCase()}-${size}`;
          await prisma.productVariant.create({
            data: {
              productId: product.id,
              colorName: colour.name,
              colorHex: colour.hex,
              size,
              sku,
              barcode: barcode(sku),
              stockOnHand: perVariantStock,
              sortOrder: sortOrder++,
            },
          });
        }
      }
    } else {
      const sku = `ANAN-${seed.slug.toUpperCase()}-STD`;
      await prisma.productVariant.create({
        data: {
          productId: product.id,
          colorName: "Standard",
          colorHex: "#282C3F",
          size: "One Size",
          sku,
          barcode: barcode(sku),
          stockOnHand: seed.stock,
          sortOrder: 0,
        },
      });
    }

    count += 1;
  }
  console.log(`Seeded ${count} approved products with images and variants.`);
}

export async function seedCatalog() {
  await seedStores();
  await seedCategoryMedia();
  await seedProducts();
}

if (require.main === module) {
  seedCatalog()
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => prisma.$disconnect());
}
