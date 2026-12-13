/* eslint-disable @typescript-eslint/no-explicit-any */
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { AdminAccessService } from "./admin-access.service";
import { ADMIN_PERMISSIONS } from "./admin-permissions";

/**
 * The single admin guard (issue 9): every admin service must resolve its
 * actor through AdminAccessService, so the session + permission policy lives
 * in exactly one place. These tests pin the allowed and refused paths.
 */

const TOKEN = "Bearer " + "a".repeat(48);

function serviceWith(session: unknown) {
  const prisma: any = {
    customerSession: {
      findFirst: async ({ where }: any) => {
        // Honour the role filter the real query uses: the role-filtered
        // lookup refuses non-admin sessions, the unfiltered one resolves
        // their role so the guard can answer 403 instead of 401.
        if (!session) return null;
        const required = where?.user?.role as any;
        if (required && typeof required === "object" && "in" in required) {
          if (!required.in.includes((session as any).user.role)) return null;
        } else if (required && required !== (session as any).user.role) {
          return null;
        }
        return session;
      },
      updateMany: async () => ({ count: 1 }),
    },
  };
  return new AdminAccessService(prisma);
}

function sessionFor(role: string, permissions: string[] = [], isSuperAdmin = false) {
  return {
    id: "session-1",
    user: {
      id: "u1",
      role,
      isSuperAdmin,
      adminPermissions: permissions.map((permission) => ({ permission })),
    },
  };
}

describe("AdminAccessService.require", () => {
  it("lets a super admin through with no permission rows", async () => {
    const actor = await serviceWith(sessionFor("ADMIN", [], true)).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
    expect(actor.id).toBe("u1");
  });

  it("lets STAFF through with the canonical permission row", async () => {
    const actor = await serviceWith(sessionFor("STAFF", ["payments:manage"])).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
    expect(actor.role).toBe("STAFF");
  });

  it("lets STAFF through with a legacy alias row", async () => {
    const actor = await serviceWith(sessionFor("STAFF", ["PAYMENTS_REVIEW"])).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
    expect(actor.id).toBe("u1");
  });

  it("refuses STAFF without the row", async () => {
    await expect(serviceWith(sessionFor("STAFF")).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a different permission as a substitute", async () => {
    await expect(serviceWith(sessionFor("STAFF", ["catalog:manage"])).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("lets a plain ADMIN through with no rows (full console access)", async () => {
    const actor = await serviceWith(sessionFor("ADMIN")).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE);
    expect(actor.role).toBe("ADMIN");
  });

  it("refuses a revoked/expired/unknown session", async () => {
    await expect(serviceWith(null).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("refuses an authenticated non-admin session with 403, not 401", async () => {
    await expect(serviceWith(sessionFor("CUSTOMER")).require(TOKEN, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(serviceWith(sessionFor("SELLER")).anyAdmin(TOKEN)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a malformed Authorization header", async () => {
    await expect(serviceWith(sessionFor("ADMIN", [], true)).require(undefined, ADMIN_PERMISSIONS.PAYMENTS_MANAGE)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe("AdminAccessService.anyOf", () => {
  it("passes with any one of the listed permissions", async () => {
    const actor = await serviceWith(sessionFor("STAFF", ["CMS_PUBLISH"])).anyOf(
      TOKEN,
      ADMIN_PERMISSIONS.CONTENT_MANAGE,
      ADMIN_PERMISSIONS.PAYMENTS_MANAGE,
    );
    expect(actor.id).toBe("u1");
  });

  it("refuses when none of the listed permissions is granted", async () => {
    await expect(
      serviceWith(sessionFor("STAFF", ["catalog:manage"])).anyOf(TOKEN, ADMIN_PERMISSIONS.CONTENT_MANAGE),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("AdminAccessService.anyAdmin", () => {
  it("resolves any active admin/staff session without a permission", async () => {
    const actor = await serviceWith(sessionFor("STAFF")).anyAdmin(TOKEN);
    expect(actor.role).toBe("STAFF");
  });

  it("refuses when there is no active session", async () => {
    await expect(serviceWith(null).anyAdmin(TOKEN)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
