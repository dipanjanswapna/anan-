import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { AdminToolsService } from "./admin-tools.service";

/**
 * Batch-5: admin-tools writes re-check CATALOG_MANAGE immediately before
 * the external Python-tools call and record the outcome row inside a
 * transaction behind the session lock. The upfront check passes, then the
 * revoke / permission removal lands.
 */

type TxKind = "revoked" | "admin" | "adminNoPerm";

function txSession(kind: TxKind) {
  if (kind === "revoked") return null;
  return {
    id: "session-1",
    userId: "admin-1",
    user: {
      id: "admin-1",
      // STAFF: access depends on the permission rows (ADMIN always passes).
      role: "STAFF",
      isSuperAdmin: false,
      adminPermissions: kind === "admin" ? [{ permission: ADMIN_PERMISSIONS.CATALOG_MANAGE }] : [],
    },
  };
}

function makeService(kinds: TxKind | TxKind[]) {
  const queue = Array.isArray(kinds) ? [...kinds] : null;
  const tx = {
    $executeRaw: jest.fn(async () => 1),
    customerSession: {
      findFirst: jest.fn(async () => txSession(queue ? (queue.shift() ?? "admin") : (kinds as TxKind))),
    },
    adminToolRun: {
      create: jest.fn(async () => ({ id: "run-1", createdAt: new Date() })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
  };
  const config = {
    get: jest.fn((key: string) => (key === "ANAN_ADMIN_TOOLS_URL" ? "http://tools.example" : "tools-token")),
  };
  const service = new AdminToolsService(config as never, prisma as never);
  return { service, tx, prisma };
}

const fetchMock = jest.fn(async () => ({
  ok: true,
  json: async () => ({ jobId: "a".repeat(32) }),
  text: async () => "",
}));

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = fetchMock as never;
});

describe("admin-tools runAndRecord session guards", () => {
  it("never invokes the tool or records a run when the session was revoked", async () => {
    const { service, tx } = makeService("revoked");
    const invoke = jest.fn(async () => ({ ok: true }));
    await expect(service.runAndRecord("quality", "admin-1", "product-1", invoke, "session-1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(invoke).not.toHaveBeenCalled();
    expect(tx.adminToolRun.create).not.toHaveBeenCalled();
  });

  it("never invokes the tool when CATALOG_MANAGE was removed", async () => {
    const { service, tx } = makeService("adminNoPerm");
    const invoke = jest.fn(async () => ({ ok: true }));
    await expect(service.runAndRecord("quality", "admin-1", "product-1", invoke, "session-1")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(invoke).not.toHaveBeenCalled();
    expect(tx.adminToolRun.create).not.toHaveBeenCalled();
  });

  it("allowed path invokes the tool and records the SUCCESS run guarded", async () => {
    const { service, tx } = makeService("admin");
    const invoke = jest.fn(async () => ({ ok: true, serviceVersion: "1" }));
    await expect(service.runAndRecord("quality", "admin-1", "product-1", invoke, "session-1")).resolves.toMatchObject({
      ok: true,
      runId: "run-1",
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(tx.adminToolRun.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "SUCCESS", tool: "quality" }) }),
    );
  });

  it("records nothing when the session is revoked while the tool runs", async () => {
    // First transaction is the pre-call re-check (live); the outcome-record
    // transaction then sees the revoked session.
    const { service, tx } = makeService(["admin", "revoked"]);
    const invoke = jest.fn(async () => ({ ok: true }));
    await expect(service.runAndRecord("quality", "admin-1", "product-1", invoke, "session-1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(tx.adminToolRun.create).not.toHaveBeenCalled();
  });

  it("allowed tool failure records FAILED guarded and rethrows the tool error", async () => {
    const { service, tx } = makeService("admin");
    const invoke = jest.fn(async () => {
      throw new Error("python down");
    });
    await expect(service.runAndRecord("quality", "admin-1", null, invoke, "session-1")).rejects.toThrow("python down");
    expect(tx.adminToolRun.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "FAILED", error: "python down" }) }),
    );
  });
});

describe("admin-tools image job session guards", () => {
  it("submitImageJob never reaches the tools service when revoked; allowed path submits", async () => {
    const bad = makeService("revoked");
    await expect(bad.service.submitImageJob("inspect", "https://img.example/x.jpg", undefined, "session-1")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(fetchMock).not.toHaveBeenCalled();

    const good = makeService("admin");
    await expect(
      good.service.submitImageJob("inspect", "https://img.example/x.jpg", undefined, "session-1"),
    ).resolves.toMatchObject({ jobId: "a".repeat(32) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("recordJob and finishJob write nothing when the permission was removed; allowed paths write", async () => {
    const bad = makeService("adminNoPerm");
    await expect(bad.service.recordJob("image-inspect", "admin-1", null, "a".repeat(32), "session-1")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      bad.service.finishJob("image-inspect", "a".repeat(32), {}, { status: "done", result: {} }, "session-1"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(bad.tx.adminToolRun.create).not.toHaveBeenCalled();
    expect(bad.tx.adminToolRun.updateMany).not.toHaveBeenCalled();

    const good = makeService("admin");
    await good.service.recordJob("image-inspect", "admin-1", null, "a".repeat(32), "session-1");
    await good.service.finishJob("image-inspect", "a".repeat(32), {}, { status: "done", result: {} }, "session-1");
    expect(good.tx.adminToolRun.create).toHaveBeenCalled();
    expect(good.tx.adminToolRun.updateMany).toHaveBeenCalled();
  });
});
