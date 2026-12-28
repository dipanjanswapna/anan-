import { NotFoundException } from "@nestjs/common";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { ChatService } from "./chat.service";
import { MediaSweepService } from "../media/media-sweep.service";

/**
 * KI-091: chat attachments used to write only to local disk, so they were
 * lost on a Render deploy/restart. They now go through the shared
 * MediaSweepService object driver, but stay private: the only URL handed
 * out is the access-checked /api/chat/attachments/<id> route, never a
 * public object URL, and reads fetch bytes with server credentials.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;
const BODY = Buffer.from("private chat bytes", "utf8");

const DRIVER_ENV = [
  "AWS_S3_BUCKET",
  "AWS_REGION",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "SUPABASE_URL",
  "SUPABASE_MEDIA_BUCKET",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
] as const;

function prismaMock(attachmentRow?: Record<string, unknown>) {
  const created: Array<Record<string, unknown>> = [];
  const tx = {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => ({ userId: "user-1" })) },
    user: { findUnique: jest.fn(async () => ({ chatBlockedAt: null })) },
    chatAttachment: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return {
          id: "att-1",
          fileName: data.fileName,
          mimeType: data.mimeType,
          sizeBytes: data.sizeBytes,
          kind: data.kind,
        };
      }),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
    customerSession: {
      findFirst: jest.fn(async () => ({
        id: "session-1",
        user: { id: "user-1", name: "User", role: "CUSTOMER", chatBlockedAt: null, sellerProfile: null },
      })),
      update: jest.fn(async () => ({})),
    },
    chatAttachment: { findUnique: jest.fn(async () => attachmentRow ?? null) },
    conversationParticipant: { findUnique: jest.fn(async () => null) },
  };
  return { prisma, created };
}

function uploadInput() {
  return {
    fileName: "notes.txt",
    contentType: "text/plain",
    sizeBytes: BODY.length,
    dataBase64: BODY.toString("base64"),
  } as never;
}

describe("chat attachment object storage (KI-091)", () => {
  it("non-local mode writes via putObject, not local disk, and exposes no public URL", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "anan-chat-remote-"));
    try {
      const { prisma, created } = prismaMock();
      const driver = {
        putObject: jest.fn(async () => undefined),
        getObject: jest.fn(async () => BODY),
        deleteObject: jest.fn(async () => undefined),
      };
      const service = new ChatService(prisma as never, undefined, driver as never);

      const result = await service.uploadAttachment(TOKEN, uploadInput());

      expect(driver.putObject).toHaveBeenCalledTimes(1);
      const [storageKey, body, contentType, options] = driver.putObject.mock.calls[0] as unknown as [
        string,
        Buffer,
        string,
        { cacheControl?: string },
      ];
      expect(storageKey).toMatch(/^chat\/user-1\/[0-9a-f-]+\.txt$/);
      expect(body.equals(BODY)).toBe(true);
      expect(contentType).toBe("text/plain");
      expect(options).toEqual({ cacheControl: "private, no-store", visibility: "private" });
      expect(created[0].storageKey).toBe(storageKey);
      expect(await readdir(dir)).toEqual([]);
      // Private semantics: only the access-checked route, no storage key,
      // no absolute/public object URL.
      expect(result.attachment.url).toBe("/api/chat/attachments/att-1");
      expect(result.attachment.url).not.toContain(storageKey);
      expect(JSON.stringify(result)).not.toMatch(/https?:\/\//);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("read path fetches via getObject only after the access check", async () => {
    const row = {
      id: "att-1",
      uploaderUserId: "user-1",
      storageKey: "chat/user-1/abc.txt",
      fileName: "notes.txt",
      mimeType: "text/plain",
      kind: "FILE",
      message: null,
    };
    const { prisma } = prismaMock(row);
    const driver = {
      putObject: jest.fn(async () => undefined),
      getObject: jest.fn(async () => BODY),
      deleteObject: jest.fn(async () => undefined),
    };
    const service = new ChatService(prisma as never, undefined, driver as never);

    const read = await service.attachmentForParticipant(TOKEN, "att-1");
    expect(read.buffer.equals(BODY)).toBe(true);
    expect(driver.getObject).toHaveBeenCalledWith("chat/user-1/abc.txt", { visibility: "private" });

    // Another user's unattached upload stays hidden and is never fetched.
    const { prisma: otherPrisma } = prismaMock({ ...row, uploaderUserId: "user-2" });
    const other = new ChatService(otherPrisma as never, undefined, driver as never);
    driver.getObject.mockClear();
    await expect(other.attachmentForParticipant(TOKEN, "att-1")).rejects.toBeInstanceOf(NotFoundException);
    expect(driver.getObject).not.toHaveBeenCalled();
  });

  it("local mode is unchanged: file lands under MEDIA_LOCAL_DIR and reads back", async () => {
    const savedEnv = Object.fromEntries(DRIVER_ENV.map((key) => [key, process.env[key]]));
    for (const key of DRIVER_ENV) delete process.env[key];
    const dir = await mkdtemp(path.join(tmpdir(), "anan-chat-local-"));
    try {
      const { prisma, created } = prismaMock();
      const localDriver = new MediaSweepService(null, {
        get: (key: string) => (key === "MEDIA_LOCAL_DIR" ? dir : undefined),
      } as never);
      const service = new ChatService(prisma as never, undefined, localDriver as never);

      const result = await service.uploadAttachment(TOKEN, uploadInput());
      expect(result.attachment.url).toBe("/api/chat/attachments/att-1");
      const storageKey = created[0].storageKey as string;
      expect(await readdir(path.join(dir, "chat", "user-1"))).toEqual([path.basename(storageKey)]);

      const { prisma: readPrisma } = prismaMock({
        id: "att-1",
        uploaderUserId: "user-1",
        storageKey,
        fileName: "notes.txt",
        mimeType: "text/plain",
        kind: "FILE",
        message: null,
      });
      const reader = new ChatService(readPrisma as never, undefined, localDriver as never);
      const read = await reader.attachmentForParticipant(TOKEN, "att-1");
      expect(read.buffer.equals(BODY)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
      for (const key of DRIVER_ENV) {
        if (savedEnv[key] === undefined) delete process.env[key];
        else process.env[key] = savedEnv[key];
      }
    }
  });

  it("a refused recording transaction deletes the orphaned object", async () => {
    const { prisma } = prismaMock();
    let calls = 0;
    (prisma.$transaction as jest.Mock).mockImplementation(async (fn: (client: unknown) => Promise<unknown>) => {
      calls += 1;
      if (calls === 1) {
        // recheckChatWrite passes
        return fn({
          $executeRaw: async () => [{ locked: true }],
          customerSession: { findFirst: async () => ({ userId: "user-1" }) },
          user: { findUnique: async () => ({ chatBlockedAt: null }) },
        });
      }
      throw new Error("session revoked");
    });
    const driver = {
      putObject: jest.fn(async () => undefined),
      getObject: jest.fn(async () => null),
      deleteObject: jest.fn(async () => undefined),
    };
    const service = new ChatService(prisma as never, undefined, driver as never);

    await expect(service.uploadAttachment(TOKEN, uploadInput())).rejects.toThrow("session revoked");
    expect(driver.putObject).toHaveBeenCalledTimes(1);
    const [storageKey] = driver.putObject.mock.calls[0] as unknown as [string];
    expect(driver.deleteObject).toHaveBeenCalledWith(storageKey, { visibility: "private" });
  });
});
