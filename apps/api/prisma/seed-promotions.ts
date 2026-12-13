import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const now = new Date();
const soon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
const past = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

async function main() {
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" }, select: { id: true } });

  const active = await prisma.discountCampaign.upsert({
    where: { id: "seed-promo-active" },
    update: {},
    create: {
      id: "seed-promo-active",
      name: "Welcome 10%",
      description: "10% off for all customers.",
      channel: "ALL",
      kind: "PERCENT",
      value: 10,
      minOrderPaisa: BigInt(50000),
      maxDiscountPaisa: BigInt(20000),
      priority: 10,
      stackable: false,
      autoApply: false,
      walletVisible: true,
      status: "ACTIVE",
      startsAt: past,
      endsAt: soon,
      totalUsageLimit: 1000,
      perCustomerLimit: 1,
      createdByUserId: admin?.id ?? null,
    },
  });

  await prisma.promoCode.upsert({
    where: { code: "WELCOME10" },
    update: {},
    create: {
      campaignId: active.id,
      code: "WELCOME10",
      title: "Welcome 10%",
      isActive: true,
      totalUsageLimit: 1000,
      perCustomerLimit: 1,
      endsAt: soon,
      createdByUserId: admin?.id ?? null,
    },
  });

  await prisma.discountCampaign.upsert({
    where: { id: "seed-promo-expired" },
    update: {},
    create: {
      id: "seed-promo-expired",
      name: "Old Eid Sale",
      channel: "PHYSICAL",
      kind: "FIXED",
      value: 5000,
      minOrderPaisa: BigInt(100000),
      priority: 5,
      autoApply: false,
      walletVisible: true,
      status: "ACTIVE",
      startsAt: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
      endsAt: past,
      createdByUserId: admin?.id ?? null,
    },
  });

  await prisma.discountCampaign.upsert({
    where: { id: "seed-promo-future" },
    update: {},
    create: {
      id: "seed-promo-future",
      name: "Upcoming Sale",
      channel: "ALL",
      kind: "PERCENT",
      value: 15,
      minOrderPaisa: BigInt(0),
      priority: 1,
      autoApply: true,
      walletVisible: false,
      status: "ACTIVE",
      startsAt: soon,
      endsAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      createdByUserId: admin?.id ?? null,
    },
  });

  const [campaigns, codes] = await Promise.all([
    prisma.discountCampaign.count(),
    prisma.promoCode.count(),
  ]);
  console.log(`Seeded promotions: campaigns ${campaigns}, codes ${codes}.`);
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());