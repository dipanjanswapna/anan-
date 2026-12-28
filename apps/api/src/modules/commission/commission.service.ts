import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { parsePlatformDateTime } from "../../database/platform-time";
import { StoreAuth } from "../stores/store-auth.service";
import { RateNoticeEmailService } from "./rate-notice-email.service";
import { effectiveCommissionRate } from "../finance/commission-rate";
import { lockAdminSessionForWrite, recheckAdminSessionForWrite } from "../customers/customer-session";

const POLICY_ID = "platform";
const MIN_RATE_BPS = 0;
const MAX_RATE_BPS = 5000;
const SCHEDULE_LOCK_ID = 92420261211n;
const APPLY_NOW_WINDOW_MS = 60_000;
/** After this many failed sends the sweep stops and alerts the Admin. */
const REMINDER_MAX_ATTEMPTS = 3;

const percent = (bps: number) => `${(bps / 100).toFixed(2)}%`;

type PendingEmail = { sellerProfileId: string; oldRateBps: number; newRateBps: number; reason: string | null };
type Tx = Prisma.TransactionClient;

/**
 * ANAN's commission settings. The platform default applies to newly approved
 * sellers; each store keeps its own rate. A delivered order keeps the rate it
 * was snapshotted with, so a change here never rewrites past earnings.
 *
 * A change can be future-dated. The schedule row is applied by
 * `CommissionScheduleWorker`, not at checkout time.
 */
@Injectable()
export class CommissionService {
  private readonly logger = new Logger(CommissionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: StoreAuth,
    private readonly email: RateNoticeEmailService,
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

  /** A date far enough ahead becomes a schedule. Anything else applies now. */
  private futureDate(value?: string) {
    if (!value) return null;
    // A typed date is Dhaka wall-clock time, not the server's zone (KI-073).
    const date = parsePlatformDateTime(value);
    if (!date) throw new BadRequestException("Choose a valid effective date.");
    return date.getTime() > Date.now() + APPLY_NOW_WINDOW_MS ? date : null;
  }

  private async emailNotice(id: string) {
    const store = await this.prisma.sellerProfile.findUnique({
      where: { id },
      select: { storeName: true, user: { select: { email: true } } },
    });
    return store;
  }

  private async sendEmails(notices: PendingEmail[]) {
    for (const notice of notices) {
      const store = await this.emailNotice(notice.sellerProfileId);
      if (!store?.user.email) continue;
      await this.email.send({
        email: store.user.email,
        storeName: store.storeName,
        oldRateBps: notice.oldRateBps,
        newRateBps: notice.newRateBps,
        reason: notice.reason,
      });
    }
  }

  async overview(authorization?: string) {
    await this.auth.admin(authorization);
    const [policy, stores, changes, commissionRows, scheduled] = await Promise.all([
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
      this.prisma.commissionSchedule.findMany({
        where: { appliedAt: null, effectiveAt: { gt: new Date() } },
        orderBy: { effectiveAt: "asc" },
        take: 40,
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
        // What checkout will actually charge: a 0 store rate follows the
        // platform default. Shown so a drifted store is obvious in the panel.
        effectiveRateBps: effectiveCommissionRate(store.commissionRateBps, policy.defaultRateBps),
        followsDefault: store.commissionRateBps === 0,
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
      scheduled: scheduled.map((row) => ({
        id: row.id,
        scope: row.scope,
        sellerProfileId: row.sellerProfileId,
        storeName: stores.find((store) => store.id === row.sellerProfileId)?.storeName ?? "All stores (default)",
        rateBps: row.rateBps,
        effectiveAt: row.effectiveAt,
        reason: row.reason,
        reminderAttempts: row.reminderAttempts,
        reminderFailed: row.reminderAttempts >= REMINDER_MAX_ATTEMPTS,
      })),
      reminderMaxAttempts: REMINDER_MAX_ATTEMPTS,
      totalCommissionPaisa: totalCommissionPaisa.toString(),
    };
  }

  async setDefault(
    authorization: string | undefined,
    input: { rateBps: number; reason?: string; applyToStores?: boolean; moveZeroRateStores?: boolean; effectiveAt?: string },
  ) {
    const actor = await this.auth.admin(authorization);
    this.checkRate(input.rateBps);
    const reason = input.reason?.trim() || null;
    const effectiveAt = this.futureDate(input.effectiveAt);

    if (effectiveAt) {
      const schedule = await this.prisma.$transaction(async (tx) => {
        await lockAdminSessionForWrite(tx, actor.sessionId);
        return tx.commissionSchedule.create({
          data: { scope: "DEFAULT", rateBps: input.rateBps, effectiveAt, reason, createdByUserId: actor.userId },
        });
      });
      return {
        scheduled: true,
        effectiveAt: schedule.effectiveAt,
        defaultRateBps: input.rateBps,
        message: `Default commission will change to ${percent(input.rateBps)} on ${schedule.effectiveAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
      };
    }

    const pending: PendingEmail[] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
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
          pending.push(...affected.map((store) => ({
            sellerProfileId: store.id,
            oldRateBps: store.commissionRateBps,
            newRateBps: input.rateBps,
            reason,
          })));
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

    await this.sendEmails(pending);
    return result;
  }

  async setStore(
    authorization: string | undefined,
    storeId: string,
    input: { rateBps: number; reason?: string; effectiveAt?: string },
  ) {
    const actor = await this.auth.admin(authorization);
    this.checkRate(input.rateBps);
    const reason = input.reason?.trim() || null;
    const effectiveAt = this.futureDate(input.effectiveAt);

    const store = await this.prisma.sellerProfile.findUnique({
      where: { id: storeId },
      select: { id: true, storeName: true, commissionRateBps: true },
    });
    if (!store) throw new NotFoundException("Store not found.");

    if (effectiveAt) {
      const schedule = await this.prisma.$transaction(async (tx) => {
        await lockAdminSessionForWrite(tx, actor.sessionId);
        return tx.commissionSchedule.create({
        data: {
          scope: "STORE",
          sellerProfileId: store.id,
          rateBps: input.rateBps,
          effectiveAt,
          reason,
          createdByUserId: actor.userId,
        },
        });
      });
      return {
        scheduled: true,
        effectiveAt: schedule.effectiveAt,
        store: { id: store.id, storeName: store.storeName, commissionRateBps: store.commissionRateBps },
        message: `${store.storeName} will pay ${percent(input.rateBps)} from ${schedule.effectiveAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
      };
    }

    if (store.commissionRateBps === input.rateBps) {
      return { store: { id: store.id, storeName: store.storeName, commissionRateBps: store.commissionRateBps }, changed: false, message: "This store already uses that commission rate." };
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      const saved = await tx.sellerProfile.update({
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
      return saved;
    });

    await this.sendEmails([{ sellerProfileId: store.id, oldRateBps: store.commissionRateBps, newRateBps: input.rateBps, reason }]);
    return {
      store: updated,
      changed: true,
      message: `${store.storeName} now pays ${percent(input.rateBps)}%. Past delivered orders keep their saved rate.`,
    };
  }

  private async applyDue(tx: Tx, schedule: { id: string; scope: "DEFAULT" | "STORE"; sellerProfileId: string | null; rateBps: number; reason: string | null; effectiveAt: Date }) {
    const now = new Date();
    const claimed = await tx.commissionSchedule.updateMany({
      where: { id: schedule.id, appliedAt: null, effectiveAt: { lte: now } },
      data: { appliedAt: now },
    });
    if (!claimed.count) return false;

    if (schedule.scope === "DEFAULT") {
      const policy = await tx.commissionPolicy.upsert({ where: { id: POLICY_ID }, create: { id: POLICY_ID }, update: {} });
      if (policy.defaultRateBps === schedule.rateBps) return true;
      await tx.commissionPolicy.update({ where: { id: POLICY_ID }, data: { defaultRateBps: schedule.rateBps } });
      await tx.storeCommissionChange.create({
        data: {
          scope: "DEFAULT",
          storeName: "All stores (default)",
          oldRateBps: policy.defaultRateBps,
          newRateBps: schedule.rateBps,
          reason: schedule.reason ? `${schedule.reason} (scheduled)` : "Scheduled default change",
        },
      });
      return true;
    }

    const store = schedule.sellerProfileId
      ? await tx.sellerProfile.findUnique({ where: { id: schedule.sellerProfileId }, select: { id: true, storeName: true, commissionRateBps: true } })
      : null;
    if (!store || !schedule.sellerProfileId) return true;
    if (store.commissionRateBps === schedule.rateBps) return true;

    await tx.sellerProfile.update({ where: { id: store.id }, data: { commissionRateBps: schedule.rateBps } });
    await tx.storeCommissionChange.create({
      data: {
        scope: "STORE",
        sellerProfileId: store.id,
        storeName: store.storeName,
        oldRateBps: store.commissionRateBps,
        newRateBps: schedule.rateBps,
        reason: schedule.reason ? `${schedule.reason} (scheduled)` : "Scheduled commission change",
      },
    });
    await tx.sellerNotification.create({
      data: {
        sellerProfileId: store.id,
        type: "COMMISSION_RATE_CHANGED",
        title: "Scheduled commission rate applied",
        message: `ANAN commission moved from ${percent(store.commissionRateBps)} to ${percent(schedule.rateBps)}. Orders delivered before today keep the old rate.${schedule.reason ? ` Reason: ${schedule.reason}` : ""}`,
      },
    });
    return { sellerProfileId: store.id, oldRateBps: store.commissionRateBps, newRateBps: schedule.rateBps, reason: schedule.reason };
  }

  /** Cancel a schedule that has not started yet. Applied rows stay as history. */
  async cancelSchedule(authorization: string | undefined, id: string) {
    const actor = await this.auth.admin(authorization);
    const removed = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId);
      return tx.commissionSchedule.deleteMany({ where: { id, appliedAt: null } });
    });
    if (!removed.count) throw new NotFoundException("This scheduled change is already applied or does not exist.");
    return { cancelled: true, message: "Scheduled commission change cancelled. The current rate stays in place." };
  }

  /** Admin-only check that the email path works. Never fails the request. */
  async testEmail(authorization: string | undefined, to?: string) {
    const actor = await this.auth.admin(authorization);
    const admin = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { email: true } });
    const address = to?.trim() || admin?.email || "";
    if (!address) throw new BadRequestException("Your admin account has no email. Enter an address to test.");
    if (!this.email.enabled()) {
      return { sent: false, to: address, message: "Email is not configured. Set RESEND_API_KEY and EMAIL_FROM, then try again." };
    }
    await recheckAdminSessionForWrite(this.prisma, actor.sessionId);
    const result = await this.email.send({
      email: address,
      storeName: "ANAN test store",
      oldRateBps: 1000,
      newRateBps: 1200,
      reason: "Test email from Commission settings",
    });
    return {
      sent: result.sent,
      to: address,
      message: result.sent
        ? `Test email sent to ${address}.`
        : `The email provider refused the test (${result.reason}). Check the key and sender domain.`,
    };
  }

  /** Worker entry point. Safe across replicas: one advisory lock per sweep. */
  async runDueSchedules(limit = 25) {
    const pending: PendingEmail[] = [];
    const reminders: Array<{ id: string; sellerProfileId: string; rateBps: number; effectiveAt: Date; reason: string | null; reminderAttempts: number }> = [];
    const applied = await this.prisma.$transaction(async (tx) => {
      const locks = await tx.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(${SCHEDULE_LOCK_ID}) AS locked
      `;
      if (!locks[0]?.locked) return 0;

      const due = await tx.commissionSchedule.findMany({
        where: { appliedAt: null, effectiveAt: { lte: new Date() } },
        orderBy: { effectiveAt: "asc" },
        take: limit,
        select: { id: true, scope: true, sellerProfileId: true, rateBps: true, reason: true, effectiveAt: true },
      });
      let count = 0;
      for (const row of due) {
        const outcome = await this.applyDue(tx, row);
        if (outcome) {
          count += 1;
          if (typeof outcome === "object") pending.push(outcome);
        }
      }

      // Remind the seller one day before a store schedule starts. A row that
      // already used up its attempts is skipped: the Admin was alerted instead.
      const soon = await tx.commissionSchedule.findMany({
        where: {
          scope: "STORE",
          appliedAt: null,
          reminderSentAt: null,
          reminderAttempts: { lt: REMINDER_MAX_ATTEMPTS },
          sellerProfileId: { not: null },
          effectiveAt: { gt: new Date(), lte: new Date(Date.now() + 24 * 60 * 60 * 1000) },
        },
        take: limit,
        select: { id: true, sellerProfileId: true, rateBps: true, effectiveAt: true, reason: true, reminderAttempts: true },
      });
      for (const row of soon) {
        const claimed = await tx.commissionSchedule.updateMany({ where: { id: row.id, reminderSentAt: null }, data: { reminderSentAt: new Date() } });
        if (claimed.count && row.sellerProfileId) {
          reminders.push({
            id: row.id,
            sellerProfileId: row.sellerProfileId,
            rateBps: row.rateBps,
            effectiveAt: row.effectiveAt,
            reason: row.reason,
            reminderAttempts: row.reminderAttempts,
          });
        }
      }
      return count;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5_000, timeout: 30_000 });

    if (applied) {
      this.logger.log(`Applied ${applied} scheduled commission rate change(s).`);
      await this.sendEmails(pending);
    }
    let remindersSent = 0;
    for (const reminder of reminders) {
      const store = await this.prisma.sellerProfile.findUnique({ where: { id: reminder.sellerProfileId }, select: { storeName: true, user: { select: { email: true } } } });
      const result = store?.user.email
        ? await this.email.sendReminder({ email: store.user.email, storeName: store.storeName, rateBps: reminder.rateBps, effectiveAt: reminder.effectiveAt, reason: reminder.reason })
        : { sent: false as const, reason: "no-email" };
      if (result.sent) {
        remindersSent += 1;
      } else {
        // The claim was only a lease: clear it so a later sweep retries. A
        // reminder must never look sent when the seller got no email. Each
        // failure counts, and the last one alerts the Admin once.
        const attempts = reminder.reminderAttempts + 1;
        await this.prisma.commissionSchedule.updateMany({
          where: { id: reminder.id, reminderSentAt: { not: null } },
          data: { reminderSentAt: null, reminderAttempts: attempts },
        });
        if (attempts >= REMINDER_MAX_ATTEMPTS) {
          await this.prisma.adminNotification.createMany({
            data: [{
              type: "COMMISSION_REMINDER_FAILED",
              title: "Commission reminder email failed",
              message: `The reminder for ${store?.storeName ?? "a store"} was not sent after ${attempts} attempts (${result.reason}). Tell the seller directly before the rate starts.`,
              targetType: "COMMISSION_SCHEDULE",
              targetId: reminder.id,
              dedupeKey: `commission-reminder-failed:${reminder.id}`,
            }],
            skipDuplicates: true,
          });
        }
      }
    }
    return { applied, reminders: remindersSent };
  }
}
