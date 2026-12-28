import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { SocialMediaStorageService } from "./social-media-storage.service";
import { SocialStudioService } from "./social-studio.service";

/**
 * Social-studio write session guards: the upfront context check passes, then
 * the session is revoked (or the admin permission removed) before the writing
 * transaction / external call. The in-transaction guard (or the pre-call
 * re-check) must refuse before any write mock is touched; a live session
 * still writes. One representative per class: user write, creator write,
 * admin moderation write, external-call re-check, optional-auth engagement,
 * and media upload.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function txRunner(tx: unknown) {
  return jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx));
}

/** Guard-session answers in call order; the last answer repeats. */
function guardSessions(answers: Array<unknown>) {
  let call = 0;
  return jest.fn(async (_args?: unknown) => answers[Math.min(call++, answers.length - 1)]);
}

const liveUserSession = { userId: "user-1" };
const liveAdminSession = {
  userId: "admin-1",
  user: {
    id: "admin-1",
    role: "ADMIN",
    isSuperAdmin: false,
    adminPermissions: [{ permission: ADMIN_PERMISSIONS.SOCIAL_MODERATION }],
  },
};
const permissionRemovedSession = {
  userId: "admin-1",
  user: { id: "admin-1", role: "STAFF", isSuperAdmin: false, adminPermissions: [] },
};

function makeTx<T extends Record<string, unknown>>(answers: Array<unknown>, extra: T) {
  return {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: guardSessions(answers) },
    ...extra,
  };
}

/** Upfront (pre-guard) session lookup for CUSTOMER/SELLER routes. */
function upfrontUserSession(role: "CUSTOMER" | "SELLER" = "CUSTOMER") {
  return {
    findFirst: jest.fn(async () => ({ id: "session-1", userId: "user-1", user: { role } })),
    updateMany: jest.fn(async () => ({ count: 1 })),
  };
}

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

describe("social-studio write session guards", () => {
  it("user write (preference) refuses a revoked session, writes nothing", async () => {
    const tx = makeTx([null], { user: { update: jest.fn(async () => ({})) } });
    const prisma = { $transaction: txRunner(tx), customerSession: upfrontUserSession() };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never);
    await expect(service.updateSocialPreference(TOKEN, { theme: "dark" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.user.update).not.toHaveBeenCalled();
    // The guard mirrors the upfront CUSTOMER/SELLER check: it re-checks as
    // the captured role, never as any live session.
    const guardWhere = (tx.customerSession.findFirst.mock.calls[0][0] as { where: { user: { role: string } } }).where;
    expect(guardWhere.user.role).toBe("CUSTOMER");
  });

  it("user write (preference) allowed path still writes", async () => {
    const tx = makeTx([liveUserSession], { user: { update: jest.fn(async () => ({})) } });
    const prisma = { $transaction: txRunner(tx), customerSession: upfrontUserSession("SELLER") };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never);
    await expect(service.updateSocialPreference(TOKEN, { theme: "dark" })).resolves.toEqual({ theme: "dark" });
    expect(tx.user.update).toHaveBeenCalled();
    const guardWhere = (tx.customerSession.findFirst.mock.calls[0][0] as { where: { user: { role: string } } }).where;
    expect(guardWhere.user.role).toBe("SELLER");
  });

  it("creator write (archive post) refuses a revoked session before provisioning or writing", async () => {
    const tx = makeTx([null], {
      creatorProfile: {
        findUnique: jest.fn(async () => ({ id: "creator-1", userId: "user-1", handle: "user", displayName: "User", verifiedAt: null })),
        create: jest.fn(async () => ({})),
      },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontUserSession(),
      user: { findUnique: jest.fn(async () => ({ id: "user-1", name: "User", phone: null, email: null })) },
    };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never);
    await expect(service.archivePost(TOKEN, "post-1", true)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.creatorProfile.create).not.toHaveBeenCalled();
    expect(tx.socialPost.updateMany).not.toHaveBeenCalled();
  });

  it("creator write (archive post) allowed path still writes", async () => {
    const tx = makeTx([liveUserSession], {
      creatorProfile: {
        findUnique: jest.fn(async () => ({ id: "creator-1", userId: "user-1", handle: "user", displayName: "User", verifiedAt: null })),
        create: jest.fn(async () => ({})),
      },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontUserSession(),
      user: { findUnique: jest.fn(async () => ({ id: "user-1", name: "User", phone: null, email: null })) },
    };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never);
    await expect(service.archivePost(TOKEN, "post-1", true)).resolves.toEqual({ id: "post-1", archived: true });
    expect(tx.socialPost.updateMany).toHaveBeenCalled();
  });

  it("creator write provisions a first-use profile behind the guard, skipping taken handles", async () => {
    const tx = makeTx([liveUserSession], {
      creatorProfile: {
        findUnique: jest.fn(async () => null),
        findMany: jest.fn(async () => [{ handle: "user" }]),
        create: jest.fn(async (args: { data: { handle: string } }) => ({
          id: "creator-1",
          userId: "user-1",
          handle: args.data.handle,
          displayName: "User",
          verifiedAt: null,
        })),
      },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontUserSession(),
      user: { findUnique: jest.fn(async () => ({ id: "user-1", name: "User", phone: null, email: null })) },
    };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never);
    await expect(service.archivePost(TOKEN, "post-1", true)).resolves.toEqual({ id: "post-1", archived: true });
    expect(tx.creatorProfile.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ handle: "user_2" }) }),
    );
    expect(tx.socialPost.updateMany).toHaveBeenCalled();
  });

  it("admin moderation write (review report) refuses a revoked admin session, writes nothing", async () => {
    const tx = makeTx([null], {
      socialPostReport: {
        findUnique: jest.fn(async () => ({ id: "report-1", postId: "post-1", status: "OPEN" })),
        update: jest.fn(async () => ({})),
      },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = { $transaction: txRunner(tx) };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never, adminAccess() as never);
    await expect(service.reviewReport(TOKEN, "report-1", { action: "HIDE_POST" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tx.socialPostReport.update).not.toHaveBeenCalled();
    expect(tx.socialPost.updateMany).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("admin moderation write refuses when SOCIAL_MODERATION was removed mid-request", async () => {
    const tx = makeTx([permissionRemovedSession], {
      socialPostReport: {
        findUnique: jest.fn(async () => ({ id: "report-1", postId: "post-1", status: "OPEN" })),
        update: jest.fn(async () => ({})),
      },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = { $transaction: txRunner(tx) };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never, adminAccess() as never);
    await expect(service.reviewReport(TOKEN, "report-1", { action: "DISMISS" })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.socialPostReport.update).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("admin moderation write (review report) allowed path still writes", async () => {
    const tx = makeTx([liveAdminSession], {
      socialPostReport: {
        findUnique: jest.fn(async () => ({ id: "report-1", postId: "post-1", status: "OPEN", reporterUserId: "reporter-1", post: { creator: { userId: "creator-1" } } })),
        update: jest.fn(async () => ({ id: "report-1", status: "DISMISSED", reviewNotes: "No violation.", reviewedAt: new Date() })),
      },
      socialPost: { updateMany: jest.fn(async () => ({ count: 1 })) },
      socialModerationAction: { create: jest.fn(async () => ({})) },
      socialNotification: { create: jest.fn(async () => ({})) },
      adminAuditLog: { create: jest.fn(async () => ({})) },
    });
    const prisma = { $transaction: txRunner(tx) };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never, adminAccess() as never);
    await expect(service.reviewReport(TOKEN, "report-1", { action: "DISMISS", notes: "No violation." })).resolves.toMatchObject({
      id: "report-1",
      status: "DISMISSED",
    });
    expect(tx.socialPostReport.update).toHaveBeenCalled();
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
  });

  it("external AI caption call is not spent for a session revoked after the rate-limit write", async () => {
    // First guard (rate-limit bucket transaction) passes; the re-check
    // immediately before the provider call sees the revoked session.
    const tx = makeTx([liveUserSession, null], {
      socialRateLimitBucket: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        upsert: jest.fn(async () => ({ count: 1 })),
      },
    });
    const prisma = { $transaction: txRunner(tx), customerSession: upfrontUserSession() };
    const socialAi = { configured: true, captionSuggestions: jest.fn(async () => ({ captions: ["hi"] })) };
    const service = new SocialStudioService(prisma as never, {} as never, socialAi as never);
    await expect(service.captionSuggestions(TOKEN, { topic: "shoes" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(socialAi.captionSuggestions).not.toHaveBeenCalled();
  });

  it("external AI caption allowed path still calls the provider and returns suggestions", async () => {
    const tx = makeTx([liveUserSession], {
      socialRateLimitBucket: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        upsert: jest.fn(async () => ({ count: 1 })),
      },
    });
    const prisma = { $transaction: txRunner(tx), customerSession: upfrontUserSession() };
    const socialAi = { configured: true, captionSuggestions: jest.fn(async () => ({ captions: ["hi"] })) };
    const service = new SocialStudioService(prisma as never, {} as never, socialAi as never);
    await expect(service.captionSuggestions(TOKEN, { topic: "shoes" })).resolves.toMatchObject({
      captions: ["hi"],
    });
    expect(socialAi.captionSuggestions).toHaveBeenCalled();
  });

  it("admin media processing worker is not called for a revoked admin session", async () => {
    const tx = makeTx([null], {});
    const prisma = {
      $transaction: txRunner(tx),
      socialPost: {
        findUnique: jest.fn(async () => ({
          id: "post-1",
          status: "PENDING_REVIEW",
          mediaType: "IMAGE",
          mediaUrl: "https://cdn.example/social/quarantine/creator-1/abc.jpg",
        })),
      },
    };
    const media = { processQuarantinedMedia: jest.fn(async () => ({})) };
    const service = new SocialStudioService(prisma as never, media as never, {} as never, adminAccess() as never);
    await expect(service.processPostMedia(TOKEN, "post-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(media.processQuarantinedMedia).not.toHaveBeenCalled();
  });

  it("optional-auth share refuses attribution to a session revoked mid-request", async () => {
    // Rate-limit guard passes, then the session is revoked before the share
    // transaction: no share/notification rows may be recorded for it.
    const tx = makeTx([liveUserSession, null], {
      socialRateLimitBucket: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        upsert: jest.fn(async () => ({ count: 1 })),
      },
      socialPost: { update: jest.fn(async () => ({ shareCount: 2 })) },
      socialShare: { create: jest.fn(async () => ({})) },
      socialNotification: { create: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontUserSession(),
      socialPost: {
        findFirst: jest.fn(async () => ({
          id: "post-1",
          mediaUrl: "/api/social/media/m1",
          mediaType: "IMAGE",
          creator: { userId: "creator-user-1" },
        })),
      },
    };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never);
    await expect(service.recordShare(TOKEN, "post-1")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.socialShare.create).not.toHaveBeenCalled();
    expect(tx.socialPost.update).not.toHaveBeenCalled();
  });

  it("anonymous share still writes with no session to guard", async () => {
    const tx = makeTx([null], {
      socialPost: { update: jest.fn(async () => ({ shareCount: 2 })) },
      socialShare: { create: jest.fn(async () => ({})) },
      socialNotification: { create: jest.fn(async () => ({})) },
    });
    const prisma = {
      $transaction: txRunner(tx),
      socialPost: {
        findFirst: jest.fn(async () => ({
          id: "post-1",
          mediaUrl: "/api/social/media/m1",
          mediaType: "IMAGE",
          creator: { userId: "creator-user-1" },
        })),
      },
    };
    const service = new SocialStudioService(prisma as never, {} as never, {} as never);
    await expect(service.recordShare(undefined, "post-1")).resolves.toMatchObject({ shareCount: 2 });
    expect(tx.socialShare.create).toHaveBeenCalledWith({
      data: { postId: "post-1", userId: null, channel: "LINK" },
    });
    expect(tx.customerSession.findFirst).not.toHaveBeenCalled();
  });

  it("media prepare refuses to issue an upload for a revoked session", async () => {
    const tx = makeTx([null], {});
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontUserSession(),
      creatorProfile: { findUnique: jest.fn(async () => ({ id: "creator-1" })) },
    };
    const config = { get: jest.fn(() => undefined) };
    const media = new SocialMediaStorageService(prisma as never, config as never);
    await expect(
      media.prepare(TOKEN, { mediaType: "IMAGE", contentType: "image/jpeg", sizeBytes: 100 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("media prepare allowed path still issues the local upload mode", async () => {
    const tx = makeTx([liveUserSession], {});
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontUserSession(),
      creatorProfile: { findUnique: jest.fn(async () => ({ id: "creator-1" })) },
    };
    const config = { get: jest.fn(() => undefined) };
    const media = new SocialMediaStorageService(prisma as never, config as never);
    await expect(
      media.prepare(TOKEN, { mediaType: "IMAGE", contentType: "image/jpeg", sizeBytes: 100 }),
    ).resolves.toMatchObject({ mode: "LOCAL" });
  });

  it("media complete does not call storage verification for a revoked session", async () => {
    const tx = makeTx([null], { socialPost: { create: jest.fn(async () => ({})) } });
    const prisma = {
      $transaction: txRunner(tx),
      customerSession: upfrontUserSession(),
      creatorProfile: { findUnique: jest.fn(async () => ({ id: "creator-1" })) },
    };
    const values: Record<string, string> = {
      AWS_REGION: "auto",
      AWS_S3_BUCKET: "bucket",
      AWS_ACCESS_KEY_ID: "key-id",
      AWS_SECRET_ACCESS_KEY: "secret",
    };
    const config = { get: jest.fn((key: string) => values[key]) };
    const fetchSpy = jest.spyOn(global, "fetch").mockRejectedValue(new Error("must not be called"));
    try {
      const media = new SocialMediaStorageService(prisma as never, config as never);
      await expect(
        media.complete(TOKEN, {
          storageKey: "social/quarantine/creator-1/123e4567-e89b-12d3-a456-426614174000.jpg",
          mediaType: "IMAGE",
          contentType: "image/jpeg",
          sizeBytes: 100,
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(tx.socialPost.create).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
