import { ForbiddenException } from "@nestjs/common";
import { CourierPermissionsService } from "./courier-permissions.service";
import { RedxHttp, redxBaseUrl } from "./redx/redx-http";
import { DeliverySystemService } from "./delivery-system.service";

/**
 * Governance switch + RedX OpenAPI client + fee preview.
 * All provider traffic is mocked; no real token is used or asserted on
 * beyond the header shape with a dummy value.
 */

function permissionsWith(rows: Record<string, any>) {
  const prisma = {
    courierPermission: {
      findUnique: jest.fn(async ({ where }: any) => rows[where.key] ?? null),
      findMany: jest.fn(async () => Object.entries(rows).map(([key, v]) => ({ key, ...v }))),
    },
  };
  return new CourierPermissionsService(prisma as never);
}

describe("seller own-integration governance switch", () => {
  it("defaults: own integration off, fee section visible (PR140 defaults)", async () => {
    const svc = permissionsWith({});
    const state = await svc.ownIntegrationEnabled("seller-1");
    expect(state.enabled).toBe(false);
    expect(state.explicitlyOff).toBe(false);
    expect(state.feeSectionVisible).toBe(true);
  });

  it("global ON enables; per-seller false disables only that seller", async () => {
    const svc = permissionsWith({
      GLOBAL: { allowSellerOwnCredentials: true, allowSellerCourierConnection: true },
      "SELLER:seller-2": { allowSellerOwnCredentials: false },
    });
    expect((await svc.ownIntegrationEnabled("seller-1")).enabled).toBe(true);
    const off = await svc.ownIntegrationEnabled("seller-2");
    expect(off.enabled).toBe(false);
    expect(off.explicitlyOff).toBe(true);
    expect(off.feeSectionVisible).toBe(false);
  });

  it("global OFF cannot be overridden per seller; assert refuses with code", async () => {
    const svc = permissionsWith({
      GLOBAL: { allowSellerOwnCredentials: false, allowSellerCourierConnection: false },
      "SELLER:seller-1": { allowSellerOwnCredentials: true },
    });
    const state = await svc.ownIntegrationEnabled("seller-1");
    expect(state.enabled).toBe(false);
    expect(state.explicitlyOff).toBe(true);
    await expect(svc.assertOwnIntegration("seller-1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.assertOwnIntegration("seller-1")).rejects.toMatchObject({
      response: { code: "SELLER_OWN_INTEGRATION_DISABLED" },
    });
  });
});

describe("RedX OpenAPI client (mocked)", () => {
  const calls: Array<{ url: string; init: any }> = [];
  const fetchImpl = jest.fn(async (url: string, init: any) => {
    calls.push({ url, init });
    const body = url.includes("/areas")
      ? { areas: [{ id: 12, name: "Mirpur", post_code: 1216 }] }
      : url.includes("/pickup/store")
        ? { pickup_store: { id: 777, name: "Shop" } }
        : url.includes("/parcel/track")
          ? { tracking: [{ status: "delivered", message_en: "Delivered", message_bn: "ডেলিভারি হয়েছে" }] }
          : { ok: true };
    return { ok: true, status: 200, json: async () => body };
  });

  it("uses sandbox/production base URLs and API-ACCESS-TOKEN header", async () => {
    expect(redxBaseUrl("sandbox")).toBe("https://sandbox.redx.com.bd/v1.0.0-beta");
    expect(redxBaseUrl("production")).toBe("https://openapi.redx.com.bd/v1.0.0-beta");
    const http = new RedxHttp(); http.fetchImpl = fetchImpl as never;
    const areas = await http.areas("sandbox", "dummy-token", { postCode: "1216" });
    expect(areas.ok).toBe(true);
    expect(calls[0].url).toBe("https://sandbox.redx.com.bd/v1.0.0-beta/areas?post_code=1216");
    expect(calls[0].init.headers["API-ACCESS-TOKEN"]).toBe("Bearer dummy-token");
  });

  it("creates pickup store with area_id and tracks with EN/BN messages", async () => {
    const http = new RedxHttp(); http.fetchImpl = fetchImpl as never;
    const created = await http.createPickupStore("production", "dummy-token", {
      name: "Shop", phone: "01712345678", address: "Mirpur 10", areaId: 12,
    });
    expect(created.data.pickup_store.id).toBe(777);
    const createCall = calls.find((c) => c.url.endsWith("/pickup/store"));
    expect(JSON.parse(createCall!.init.body)).toMatchObject({ area_id: 12, name: "Shop" });
    const tracked = await http.trackParcel("production", "dummy-token", "RDX-1");
    expect(tracked.data.tracking[0].message_bn).toBe("ডেলিভারি হয়েছে");
  });

  it("refuses without a token and never calls the provider", async () => {
    const http = new RedxHttp(); http.fetchImpl = fetchImpl as never;
    const before = calls.length;
    const result = await http.listPickupStores("sandbox", "  ");
    expect(result.ok).toBe(false);
    expect(calls.length).toBe(before);
  });
});

describe("fee preview determination chain", () => {
  function system() {
    const prisma = {
      deliveryChargePolicy: { findUnique: jest.fn(async () => null) },
      deliveryRate: { findFirst: jest.fn(async () => null) },
      sellerDeliverySetting: { findUnique: jest.fn(async () => null) },
    };
    const delivery = {
      staffActor: jest.fn(async () => ({ userId: "admin-1" })),
      sellerContext: jest.fn(async () => ({ seller: { id: "seller-1" } })),
    };
    return new DeliverySystemService(prisma as never, delivery as never, {} as never);
  }

  it("platform rate inside Dhaka 1kg: customer pays zone base", async () => {
    const { preview } = await system().feePreview("token", "admin", {
      zone: "INSIDE_DHAKA", weightGrams: 1000, orderValuePaisa: "50000", paymentMethod: "COD",
    });
    expect(preview.customerPaysPaisa).toBe("6000");
    expect(preview.sellerBearsPaisa).toBe("0");
    expect(preview.chain.map((c: any) => c.step)).toEqual([
      "ADMIN_POLICY", "SELLER_MODE", "ZONE_WEIGHT", "FREE_PROMO", "FINAL",
    ]);
  });

  it("seller always-free draft: customer pays 0, seller bears the fee", async () => {
    const { preview } = await system().feePreview("token", "seller", {
      zone: "OUTSIDE_DHAKA", weightGrams: 1000, orderValuePaisa: "50000", paymentMethod: "PREPAID",
      draftSellerSetting: { mode: "FREE" },
    });
    expect(preview.customerPaysPaisa).toBe("0");
    expect(BigInt(preview.sellerBearsPaisa)).toBeGreaterThan(0n);
  });

  it("invalid zone is a field error, not a banner", async () => {
    await expect(system().feePreview("token", "admin", { zone: "MARS" })).rejects.toMatchObject({
      response: { fieldErrors: [{ field: "zone" }] },
    });
  });
});
