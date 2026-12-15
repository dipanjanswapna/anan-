import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const types = [
  {
    code: "AI_SUBSCRIPTION",
    nameEn: "AI Subscriptions & Tools",
    nameBn: "এআই সাবস্ক্রিপশন ও টুলস",
    description: "Authorised AI subscription, licence and credit products. Never shared accounts or customer passwords.",
    defaultDeliveryMode: "MANUAL",
    inputSchema: [
      { key: "accountEmail", label: "Account / delivery email", type: "email", required: true, help: "The email the authorised provider should deliver or activate the plan for." },
      { key: "activationNote", label: "Activation note", type: "textarea", required: false, placeholder: "Anything the authorised provider needs. Never enter a password." },
    ],
    sortOrder: 1,
  },
  {
    code: "GAME_TOPUP",
    nameEn: "Gaming Top-up",
    nameBn: "গেমিং টপ-আপ",
    description: "Player ID based diamonds, UC, coins and game credits.",
    defaultDeliveryMode: "PROVIDER_API",
    inputSchema: [
      { key: "playerId", label: "Player ID", type: "text", required: true, placeholder: "e.g. 123456789" },
      { key: "serverId", label: "Server / zone ID", type: "text", required: false, placeholder: "If the game uses one" },
      { key: "region", label: "Region", type: "select", required: true, options: ["Bangladesh", "India", "Singapore", "Global"] },
    ],
    sortOrder: 2,
  },
  {
    code: "GIFT_CARD",
    nameEn: "Gift Cards & Wallet Codes",
    nameBn: "গিফট কার্ড ও ওয়ালেট কোড",
    description: "Secure, encrypted region-locked gift card and wallet codes.",
    defaultDeliveryMode: "CODE_POOL",
    inputSchema: [
      { key: "region", label: "Card region", type: "select", required: true, options: ["Bangladesh", "India", "United States", "United Kingdom", "Global"] },
    ],
    sortOrder: 3,
  },
  {
    code: "SOFTWARE_LICENSE",
    nameEn: "Software & Licences",
    nameBn: "সফটওয়্যার ও লাইসেন্স",
    description: "Genuine software licences and activation keys from authorised channels.",
    defaultDeliveryMode: "CODE_POOL",
    inputSchema: [
      { key: "platform", label: "Platform", type: "text", required: false, placeholder: "Windows, macOS, Android…" },
    ],
    sortOrder: 4,
  },
  {
    code: "CLOUD_SERVICE",
    nameEn: "Cloud & Developer Services",
    nameBn: "ক্লাউড ও ডেভেলপার সার্ভিস",
    description: "Hosting, domain, cloud credit and developer tool packages.",
    defaultDeliveryMode: "MANUAL",
    inputSchema: [
      { key: "domain", label: "Domain / project name", type: "text", required: false },
      { key: "region", label: "Preferred region", type: "text", required: false },
      { key: "requirements", label: "Configuration notes", type: "textarea", required: false },
    ],
    sortOrder: 5,
  },
  {
    code: "DIGITAL_DOWNLOAD",
    nameEn: "Digital Downloads & Content",
    nameBn: "ডিজিটাল ডাউনলোড ও কনটেন্ট",
    description: "E-books, templates, graphics, fonts and downloadable resources.",
    defaultDeliveryMode: "INSTANT_DOWNLOAD",
    inputSchema: [],
    sortOrder: 6,
  },
] as const;

async function main() {
  for (const type of types) {
    await prisma.digitalProductType.upsert({
      where: { code: type.code },
      update: { nameEn: type.nameEn, nameBn: type.nameBn, description: type.description, defaultDeliveryMode: type.defaultDeliveryMode, inputSchema: type.inputSchema as unknown as object, sortOrder: type.sortOrder },
      create: {
        code: type.code,
        nameEn: type.nameEn,
        nameBn: type.nameBn,
        description: type.description,
        defaultDeliveryMode: type.defaultDeliveryMode,
        inputSchema: type.inputSchema as unknown as object,
        sortOrder: type.sortOrder,
      },
    });
  }
  await prisma.digitalSupplier.upsert({
    where: { key: "manual" },
    update: {},
    create: { key: "manual", name: "ANAN Manual Supplier", kind: "MANUAL", contactNote: "Use for Admin-assisted fulfilment while no authorised provider API is connected." },
  });
  console.log(`Seeded ${types.length} digital product types and the manual supplier.`);
}

export { main };

// Run directly when invoked as the entry point (e.g. `tsx prisma/seed-digital.ts`).
// `seed-all.ts` imports `main` instead; without this guard the import starts a
// second seed pass that races the orchestrated one on a fresh database.
if (require.main === module) {
  main()
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => prisma.$disconnect());
}
