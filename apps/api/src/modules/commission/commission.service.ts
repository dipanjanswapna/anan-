import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { StoreAuth } from "../stores/store-auth.service";

const POLICY_ID = "platform";
const MIN_RATE_BPS = 0;
const MAX_RATE_BPS = 5000;

const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;

/**
 * ANAN's commission settings. The platform default applies to newly approved
 * sellers; each store keeps its own rate. A delivered order keeps the rate it
 * was snapshotted with, so a change here never rewrites past earnings.
 */
@Injectable()
export class CommissionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: StoreAuth,
  ) {}

  private policy() {
    return this.prisma.commissionPolicy.upsert({
      where: { id: POLICY_ID },
      create: { id: POLICY_ID },
      update: {},
    });
  }

  private checkRate(rateBps: number) {
    if (!Number.isInteger(rateBps) || rateBps < MIN_RATE_BPS || rateBps > MAX_RATE_BPS) {
      throw new BadRequestException("Commission must be 0 to 5000 basis points (0% to 50%).");
    }
  }

  async overview(authorization?: string) {
    await this.auth.admin(authorization);
    const [policy, stores, changes, commissionRows] = await Promise.all([
      this.policy(),
      this.prisma.sellerProfile.findMany({
        orderBy: { storeName: "asc" },
        take: 500,
        select: {
          id: true,
          storeName: true,
          storeSlug: true,
          status: true,
          commissionRateBps: true,
          _count: { select: { products: true } },
        },
      }),
      this.prisma.storeCommissionChange.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      this.prisma.sellerLedgerEntry.groupBy({
        by: ["sellerId"],
        where: { kind: "COMMISSION" },
        _sum: { amountPaisa: true },
      }),
    ]);

    const earned = new Map(commissionRows.map((row) => [row.sellerId, -(row._sum.amountPaisa ?? 0n)]));
    let totalCommissionPaisa = 0n;
    for (const amount of earned.values()) totalCommissionPaisa += amount;

    return {
      policy: {
        defaultRateBps: policy.defaultRateBps,
        updatedAt: policy.updatedAt,
        minRateBps: MIN_RATE_BPS,
        maxRateBps: MAX_RATE_BPS,
      },
      stores: stores.map((store) => ({
        id: store.id,
        storeName: store.storeName,
        storeSlug: store.storeSlug,
        status: store.status,
        commissionRateBps: store.commissionRateBps,
        products: store._count.products,
        earnedCommissionPaisa: (earned.get(store.id) ?? 0n).toString(),
      })),
      changes: changes.map((change) => ({
        id: change.id,
        scope: change.scope,
        sellerProfileId: change.sellerProfileId,
        storeName: change.storeName,
        oldRateBps: change.oldRateBps,
        newRateBps: change.newRateBps,
        reason: change.reason,
        createdAt: change.createdAt,
      })),
      totalCommissionPaisa: totalCommissionPaisa.toString(),
    };
  }

  async setDefault(
    authorization: string | undefined,
    input: { rateBps: number; reason?: string; applyToStores?: boolean; moveZeroRateStores?: boolean },
  ) {
    const actor = await this.auth.admin(authorization);
    this.checkRate(input.rateBps);
    const reason = input.reason?.trim() || null;

    return this.prisma.$transaction(async (tx) => {
      const policy = await tx.commissionPolicy.upsert({ where: { id: POLICY_ID }, create: { id: POLICY_ID }, update: {} });
      const oldRateBps = policy.defaultRateBps;
      const changed = oldRateBps !== input.rateBps;

      if (changed) {
        await tx.commissionPolicy.update({
          where: { id: POLICY_ID },
          data: { defaultRateBps: input.rateBps, updatedByUserId: actor.userId },
        });
        await tx.storeCommissionChange.create({
          data: {
            scope: "DEFAULT",
            storeName: "All stores (default)",
            oldRateBps,
            newRateBps: input.rateBps,
            reason,
            actorUserId: actor.userId,
          },
        });
      }

      let movedStores = 0;
      if (input.applyToStores || input.moveZeroRateStores) {
        const rateFilters: Array<{ commissionRateBps: number }> = [];
        if (input.applyToStores) rateFilters.push({ commissionRateBps: oldRateBps });
        if (input.moveZeroRateStores) rateFilters.push({ commissionRateBps: 0 });
        const affected = (await tx.sellerProfile.findMany({
          where: { OR: rateFilters },
          select: { id: true, storeName: true, commissionRateBps: true },
        })).filter((store) => store.commissionRateBps !== input.rateBps);

        if (affected.length) {
          await tx.sellerProfile.updateMany({
            where: { id: { in: affected.map((store) => store.id) } },
            data: { commissionRateBps: input.rateBps },
          });
          await tx.storeCommissionChange.createMany({
            data: affected.map((store) => ({
              scope: "STORE" as const,
              sellerProfileId: store.id,
              storeName: store.storeName,
              oldRateBps: store.commissionRateBps,
              newRateBps: input.rateBps,
              reason: reason ? `${reason} (default change)` : "Default commission change",
              actorUserId: actor.userId,
            })),
          });
          await tx.sellerNotification.createMany({
            data: affected.map((store) => ({
              sellerProfileId: store.id,
              type: "COMMISSION_RATE_CHANGED",
              title: "Commission rate changed",
              message: `ANAN commission moved from ${percent(store.commissionRateBps)} to ${percent(input.rateBps)}. Orders delivered before today keep the old rate.${reason ? ` Reason: ${reason}` : ""}`,
            })),
          });
          movedStores = affected.length;
        }
      }

      const parts: string[] = [];
      if (changed) parts.push(`Default commission is now ${percent(input.rateBps)}`);
      if (movedStores) parts.push(`${movedStores} store(s) moved to it`);
      return {
        defaultRateBps: input.rateBps,
        changed,
        movedStores,
        message: parts.length
          ? `${parts.join(" and ")}. Past delivered orders keep their saved rate.`
          : "Nothing changed: the default already uses that rate and no store needs moving.",
      };
    });
  }

  async setStore(
    authorization: string | undefined,
    storeId: string,
    input: { rateBps: number; reason?: string },
  ) {
    const actor = await this.auth.admin(authorization);
    this.checkRate(input.rateBps);
    const reason = input.reason?.trim() || null;

    return this.prisma.$transaction(async (tx) => {
      const store = await tx.sellerProfile.findUnique({
        where: { id: storeId },
        select: { id: true, storeName: true, commissionRateBps: true },
      });
      if (!store) throw new NotFoundException("Store not found.");
      if (store.commissionRateBps === input.rateBps) {
        return { store: { id: store.id, storeName: store.storeName, commissionRateBps: store.commissionRateBps }, changed: false, message: "This store already uses that commission rate." };
      }
      const updated = await tx.sellerProfile.update({
        where: { id: store.id },
        data: { commissionRateBps: input.rateBps },
        select: { id: true, storeName: true, commissionRateBps: true },
      });
      await tx.storeCommissionChange.create({
        data: {
          scope: "STORE",
          sellerProfileId: store.id,
          storeName: store.storeName,
          oldRateBps: store.commissionRateBps,
          newRateBps: input.rateBps,
          reason,
          actorUserId: actor.userId,
        },
      });
      await tx.sellerNotification.create({
        data: {
          sellerProfileId: store.id,
          type: "COMMISSION_RATE_CHANGED",
          title: "Commission rate changed",
          message: `ANAN commission moved from ${percent(store.commissionRateBps)} to ${percent(input.rateBps)}. Orders delivered before today keep the old rate.${reason ? ` Reason: ${reason}` : ""}`,
        },
      });
      return {
        store: updated,
        changed: true,
        message: `${store.storeName} now pays ${percent(input.rateBps)}%. Past delivered orders keep their saved rate.`,
      };
    });
  }
}
