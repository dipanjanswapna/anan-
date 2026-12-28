import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { moderationPriority } from "./social-moderation-queue";
import { SocialStudioService } from "./social-studio.service";

/**
 * Batch-7 slice 3 (KI-029 code side): report queue priority/SLA/filtering,
 * reason-required moderation actions, dual audit trail, reporter/creator
 * notifications, appeal intake rules and suspend safety. External AI
 * moderation stays advisory/manual; nothing here calls a provider.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;
const NOW = new Date("2026-12-28T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const liveAdminSession = {
  userId: "admin-1",
  user: {
    id: "admin-1",
    role: "ADMIN",
    isSuperAdmin: false,
    adminPermissions: [{ permission: ADMIN_PERMISSIONS.SOCIAL_MODERATION }],
  },
};

function adminAccess() {
  return {
    require: jest.fn(async () => ({
      id: "admin-1",
      role: "ADMIN",
      isSuperAdmin: false,
      permissions: [ADMIN_PERMISSIONS.SOCIAL_MODERATION],
      sessionId: "session-1",
    })),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeTx(extra: Record<string, unknown> = {}, session: unknown = liveAdminSession): any {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: {
      findFirst: jest.fn(async () => session),
      findMany: jest.fn(async () => [{ id: "victim-session-1" }]),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    socialModerationAction: { create: jest.fn(async () => ({})) },
    adminAuditLog: { create: jest.fn(async () => ({})) },
    socialNotification: { create: jest.fn(async (_args: any) => ({})), createMany: jest.fn(async () => ({ count: 0 })) },
    ...extra,
  };
}

function makeService(tx: unknown, prismaExtra: Record<string, unknown> = {}, socialAi: unknown = { configured: false }) {
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    customerSession: {
      findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1", user: { role: "CUSTOMER" } })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    ...prismaExtra,
  };
  return new SocialStudioService(prisma as never, {} as never, socialAi as never, adminAccess() as never);
}

describe("moderation queue priority (pure)", () => {
  it("violence/sexual-content reports are urgent with a 4h internal target", () => {
    const fresh = moderationPriority("VIOLENCE", hoursAgo(1), NOW, 1);
    expect(fresh.priorityLevel).toBe("URGENT");
    expect(fresh.slaTargetHours).toBe(4);
    expect(fresh.slaBreached).toBe(false);
    expect(moderationPriority("SEXUAL_CONTENT", hoursAgo(5), NOW, 1).slaBreached).toBe(true);
  });

  it("spam starts normal, ages into breach, repeat reports raise the score", () => {
    const fresh = moderationPriority("SPAM", hoursAgo(1), NOW, 1);
    expect(fresh.priorityLevel).toBe("NORMAL");
    expect(fresh.slaTargetHours).toBe(48);
    const old = moderationPriority("SPAM", hoursAgo(72), NOW, 1);
    expect(old.slaBreached).toBe(true);
    expect(old.priorityScore).toBeGreaterThan(fresh.priorityScore);
    expect(moderationPriority("SPAM", hoursAgo(1), NOW, 6).priorityScore).toBeGreaterThan(fresh.priorityScore);
    expect(moderationPriority("HARASSMENT", hoursAgo(1), NOW, 1).priorityLevel).toBe("HIGH");
  });
});

describe("post report review", () => {
  const reportRow = {
    id: "report-1", postId: "post-1", status: "OPEN", reporterUserId: "reporter-1",
    post: { creator: { userId: "creator-1" } },
  };

  it("HIDE_POST without a reason is refused and writes nothing", async () => {
    const tx = makeTx({
      socialPostReport: { findUnique: jest.fn(async () => reportRow), update: jest.fn(async () => ({})) },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const service = makeService(tx);
    await expect(service.reviewReport(TOKEN, "report-1", { action: "HIDE_POST", notes: "  " }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(tx.socialPost.updateMany).not.toHaveBeenCalled();
    expect(tx.socialPostReport.update).not.toHaveBeenCalled();
    expect(tx.socialModerationAction.create).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("HIDE_POST with a reason hides with notes, dual-audits and notifies reporter + creator", async () => {
    const tx = makeTx({
      socialPostReport: {
        findUnique: jest.fn(async () => reportRow),
        update: jest.fn(async () => ({ id: "report-1", status: "ACTION_TAKEN" })),
      },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const service = makeService(tx);
    await service.reviewReport(TOKEN, "report-1", { action: "HIDE_POST", notes: "Graphic violence in image." });
    expect(tx.socialPost.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "post-1", status: "PUBLISHED" },
      data: expect.objectContaining({ status: "HIDDEN", moderationNotes: "Graphic violence in image.", reviewedByUserId: "admin-1" }),
    }));
    expect(tx.socialModerationAction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "REPORT_HIDE_POST", targetType: "SocialPostReport", notes: "Graphic violence in image." }),
    }));
    expect(tx.adminAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: "SOCIAL_REPORT_HIDE_POST" }),
    }));
    const recipients = tx.socialNotification.create.mock.calls.map((c: any[]) => (c[0] as { data: { recipientUserId: string } }).data.recipientUserId);
    expect(recipients.sort()).toEqual(["creator-1", "reporter-1"]);
  });

  it("DISMISS notifies only the reporter, never the creator", async () => {
    const tx = makeTx({
      socialPostReport: {
        findUnique: jest.fn(async () => reportRow),
        update: jest.fn(async () => ({ id: "report-1", status: "DISMISSED" })),
      },
      socialPost: { updateMany: jest.fn(async () => ({ count: 0 })) },
    });
    const service = makeService(tx);
    await service.reviewReport(TOKEN, "report-1", { action: "DISMISS", notes: "No policy violation found." });
    expect(tx.socialPost.updateMany).not.toHaveBeenCalled();
    const recipients = tx.socialNotification.create.mock.calls.map((c: any[]) => (c[0] as { data: { recipientUserId: string } }).data.recipientUserId);
    expect(recipients).toEqual(["reporter-1"]);
  });

  it("queue filters by reason, sorts by priority and enriches age/SLA/open-count", async () => {
    const rows = [
      { id: "r-spam", reason: "SPAM", status: "OPEN", createdAt: hoursAgo(2), postId: "post-1", post: { id: "post-1", creator: { handle: "a" } } },
      { id: "r-violence", reason: "VIOLENCE", status: "OPEN", createdAt: hoursAgo(1), postId: "post-2", post: { id: "post-2", creator: { handle: "b" } } },
    ];
    const findMany = jest.fn(async () => rows);
    const service = makeService(makeTx(), {
      socialPostReport: {
        findMany,
        groupBy: jest.fn(async () => [{ postId: "post-2", _count: { _all: 4 } }]),
      },
    });
    jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask"] }).setSystemTime(NOW);
    try {
      const queue = await service.moderationReports(TOKEN, "OPEN", "VIOLENCE") as Array<Record<string, any>>;
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ status: "OPEN", reason: "VIOLENCE" }),
      }));
      expect(queue[0].id).toBe("r-violence");
      expect(queue[0].queue).toMatchObject({ priorityLevel: "URGENT", slaTargetHours: 4, openReportsForTarget: 4 });
      await expect(service.moderationReports(TOKEN, "OPEN", "NOPE")).rejects.toBeInstanceOf(BadRequestException);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("comment / user report review", () => {
  it("HIDE_COMMENT requires a reason, then dual-audits and notifies reporter + author", async () => {
    const row = {
      id: "cr-1", commentId: "comment-1", status: "OPEN", reporterUserId: "reporter-1",
      comment: { userId: "author-1", postId: "post-1" },
    };
    const tx = makeTx({
      socialCommentReport: { findUnique: jest.fn(async () => row), update: jest.fn(async () => ({ id: "cr-1", status: "ACTION_TAKEN" })) },
      socialPostComment: { update: jest.fn(async () => ({})) },
    });
    const service = makeService(tx);
    await expect(service.reviewCommentReport(TOKEN, "cr-1", { action: "HIDE_COMMENT" }))
      .rejects.toBeInstanceOf(BadRequestException);
    await service.reviewCommentReport(TOKEN, "cr-1", { action: "HIDE_COMMENT", notes: "Targeted harassment." });
    expect(tx.socialPostComment.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "HIDDEN", moderationNote: "Targeted harassment." }),
    }));
    expect(tx.socialModerationAction.create).toHaveBeenCalled();
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
    const recipients = tx.socialNotification.create.mock.calls.map((c: any[]) => (c[0] as { data: { recipientUserId: string } }).data.recipientUserId);
    expect(recipients.sort()).toEqual(["author-1", "reporter-1"]);
  });

  it("WARN requires a reason and actually reaches the warned user; account stays active", async () => {
    const row = { id: "ur-1", reporterUserId: "reporter-1", reportedUserId: "user-9", status: "OPEN" };
    const tx = makeTx({
      socialUserReport: { findUnique: jest.fn(async () => row), update: jest.fn(async () => ({ id: "ur-1", status: "ACTION_TAKEN" })) },
      user: { findUnique: jest.fn(async () => ({ id: "user-9", role: "CUSTOMER" })), update: jest.fn(async () => ({})) },
    });
    const service = makeService(tx);
    await expect(service.reviewUserReport(TOKEN, "ur-1", { action: "WARN" })).rejects.toBeInstanceOf(BadRequestException);
    await service.reviewUserReport(TOKEN, "ur-1", { action: "WARN", notes: "Repeated spam comments." });
    expect(tx.user.update).not.toHaveBeenCalled();
    const warned = tx.socialNotification.create.mock.calls
      .map((c: any[]) => (c[0] as { data: { recipientUserId: string; message: string } }).data)
      .find((d: any) => d.recipientUserId === "user-9");
    expect(warned?.message).toContain("warning");
    expect(warned?.message).toContain("Repeated spam comments.");
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
  });

  it("SUSPEND via user report refuses ADMIN/STAFF targets", async () => {
    const row = { id: "ur-2", reporterUserId: "reporter-1", reportedUserId: "admin-2", status: "OPEN" };
    const tx = makeTx({
      socialUserReport: { findUnique: jest.fn(async () => row), update: jest.fn(async () => ({})) },
      user: { findUnique: jest.fn(async () => ({ id: "admin-2", role: "ADMIN" })), update: jest.fn(async () => ({})) },
    });
    const service = makeService(tx);
    await expect(service.reviewUserReport(TOKEN, "ur-2", { action: "SUSPEND", notes: "Abuse." }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.socialUserReport.update).not.toHaveBeenCalled();
  });

  it("direct suspend deactivates, revokes sessions and dual-audits; staff targets refused", async () => {
    const tx = makeTx({
      user: {
        findUnique: jest.fn(async (args: { where: { id: string } }) =>
          args.where.id === "staff-1" ? { id: "staff-1", role: "STAFF" } : { id: args.where.id, role: "SELLER" }),
        update: jest.fn(async () => ({ id: "user-9", isActive: false })),
      },
    });
    const service = makeService(tx);
    await expect(service.adminSuspendUser(TOKEN, "staff-1", { suspended: true, notes: "Abuse." }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.adminSuspendUser(TOKEN, "user-9", { suspended: true }))
      .rejects.toBeInstanceOf(BadRequestException);
    await service.adminSuspendUser(TOKEN, "user-9", { suspended: true, notes: "Scam listings." });
    expect(tx.user.update).toHaveBeenCalledWith(expect.objectContaining({ data: { isActive: false } }));
    expect(tx.customerSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: "user-9", revokedAt: null }),
    }));
    expect(tx.socialModerationAction.create).toHaveBeenCalled();
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
  });
});

describe("post review + appeals", () => {
  it("REJECT requires a reason and notifies the creator", async () => {
    const tx = makeTx({
      socialPost: {
        findUnique: jest.fn(async () => ({ status: "PENDING_REVIEW", mediaUrl: "https://cdn.example/social/approved/x.jpg", creatorProfileId: "cp-1", creator: { userId: "creator-1" } })),
        updateMany: jest.fn(async () => ({ count: 1 })),
        findUniqueOrThrow: jest.fn(async () => ({ id: "post-1", status: "REJECTED" })),
      },
      creatorFollow: { findMany: jest.fn(async () => []) },
    });
    const service = makeService(tx);
    await expect(service.reviewPost(TOKEN, "post-1", { action: "REJECT" })).rejects.toBeInstanceOf(BadRequestException);
    await service.reviewPost(TOKEN, "post-1", { action: "REJECT", notes: "Misleading product claim." });
    const note = tx.socialNotification.create.mock.calls
      .map((c: any[]) => (c[0] as { data: { recipientUserId: string; message: string } }).data)
      .find((d: any) => d.recipientUserId === "creator-1");
    expect(note?.message).toContain("Misleading product claim.");
  });

  it("appeal intake: only own adverse decisions, non-empty message, duplicate refused", async () => {
    const bucket = { deleteMany: jest.fn(async () => ({ count: 0 })), upsert: jest.fn(async () => ({ count: 1 })) };
    const tx = makeTx({
      socialRateLimitBucket: bucket,
      socialAppeal: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: "appeal-1", status: "OPEN" })),
      },
    }, { userId: "user-1" });
    const service = makeService(tx, {
      socialPost: {
        findFirst: jest.fn(async (args: { where: { id: string } }) =>
          args.where.id === "mine-hidden" ? { id: "mine-hidden", status: "HIDDEN" }
            : args.where.id === "mine-live" ? { id: "mine-live", status: "PUBLISHED" } : null),
      },
      socialAppeal: { findFirst: jest.fn(async () => null) },
    });
    await expect(service.createAppeal(TOKEN, { targetType: "POST", targetId: "mine-live", message: "Please review this decision." }))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(service.createAppeal(TOKEN, { targetType: "POST", targetId: "someone-elses", message: "Please review this decision." }))
      .rejects.toBeInstanceOf(NotFoundException);
    await expect(service.createAppeal(TOKEN, { targetType: "POST", targetId: "mine-hidden", message: "   " }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createAppeal(TOKEN, { targetType: "ACCOUNT", targetId: "other-user", message: "Please review this decision." }))
      .rejects.toBeInstanceOf(NotFoundException);
    await expect(service.createAppeal(TOKEN, { targetType: "POST", targetId: "mine-hidden", message: "This is my own product photo." }))
      .resolves.toMatchObject({ id: "appeal-1" });
    expect(bucket.upsert).toHaveBeenCalled();
  });

  it("appeal review: REJECT needs a reason; APPROVE restores only adverse state and notifies appellant", async () => {
    const row = { id: "appeal-1", userId: "creator-1", targetType: "POST", targetId: "post-1", status: "OPEN" };
    const tx = makeTx({
      socialAppeal: { findUnique: jest.fn(async () => row), update: jest.fn(async () => ({ id: "appeal-1", status: "APPROVED" })) },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
      socialPostComment: { updateMany: jest.fn(async () => ({ count: 0 })) },
      user: { updateMany: jest.fn(async () => ({ count: 0 })) },
    });
    const service = makeService(tx);
    await expect(service.reviewAppeal(TOKEN, "appeal-1", { action: "REJECT" })).rejects.toBeInstanceOf(BadRequestException);
    await service.reviewAppeal(TOKEN, "appeal-1", { action: "APPROVE", notes: "Original photo confirmed." });
    expect(tx.socialPost.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "post-1", status: { in: ["REJECTED", "HIDDEN"] } }),
    }));
    expect(tx.socialModerationAction.create).toHaveBeenCalled();
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
    const recipients = tx.socialNotification.create.mock.calls.map((c: any[]) => (c[0] as { data: { recipientUserId: string } }).data.recipientUserId);
    expect(recipients).toEqual(["creator-1"]);
  });
});

describe("overview + permission refusal", () => {
  it("overview reports manual mode when AI is unconfigured, plus SLA health", async () => {
    const count = jest.fn(async () => 0);
    const aggregate = jest.fn(async () => ({ _min: { createdAt: hoursAgo(50) } }));
    const table = { count, aggregate };
    const service = makeService(makeTx(), {
      socialPost: { count: jest.fn(async () => 2) },
      socialPostReport: table, socialCommentReport: table, socialUserReport: table,
      socialAppeal: { count: jest.fn(async () => 1) },
      creatorProfile: { count: jest.fn(async () => 3) },
      socialModerationAction: { findMany: jest.fn(async () => []) },
    }, { configured: false });
    jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask"] }).setSystemTime(NOW);
    try {
      const overview = await service.adminOverview(TOKEN) as Record<string, any>;
      expect(overview.moderationAssistant).toMatchObject({ configured: false, mode: "MANUAL" });
      expect(overview.queueHealth.oldestOpenReportAgeHours).toBe(50);
      expect(typeof overview.queueHealth.slaBreachedReports).toBe("number");
    } finally {
      jest.useRealTimers();
    }
  });

  it("missing SOCIAL_MODERATION permission refuses the queue", async () => {
    const prisma = { $transaction: jest.fn() };
    const service = new SocialStudioService(prisma as never, {} as never, { configured: false } as never, {
      require: jest.fn(async () => { throw new ForbiddenException("Missing permission."); }),
    } as never);
    await expect(service.moderationReports(TOKEN)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
