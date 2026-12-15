import { ConflictException } from "@nestjs/common";
import { ProductImagesService } from "./product-images.service";

const token = "a".repeat(40);

describe("ProductImagesService picture management", () => {
  function setup(options: { status?: string; imageCount?: number; isPrimary?: boolean } = {}) {
    const tx = {
      productImage: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
        findFirst: jest.fn().mockResolvedValue({ id: "img-2" }),
      },
    };
    const prisma = {
      customerSession: {
        findFirst: jest.fn().mockResolvedValue({ id: "session-1", user: { sellerProfile: { id: "seller-1" } } }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: "p1",
          status: options.status ?? "APPROVED",
          _count: { images: options.imageCount ?? 2 },
        }),
      },
      productImage: {
        findFirst: jest.fn().mockResolvedValue({ id: "img-1", isPrimary: options.isPrimary ?? true }),
        findMany: jest.fn().mockResolvedValue([
          { id: "img-2", productId: "p1", storageKey: "products/p1/b.jpg", isPrimary: true, sortOrder: 1 },
          { id: "img-1", productId: "p1", storageKey: "products/p1/a.jpg", isPrimary: false, sortOrder: 0 },
        ]),
      },
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const access = { require: jest.fn().mockResolvedValue({ id: "admin-1" }) };
    const service = new ProductImagesService(prisma as never, { get: jest.fn() } as never, access as never);
    return { prisma, tx, access, service };
  }

  it("sets one picture as the default and returns the refreshed list", async () => {
    const { service, tx, prisma } = setup();
    const result = await service.setPrimaryImage(`Bearer ${token}`, "p1", "img-1");
    expect(prisma.product.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "p1", sellerId: "seller-1" } }));
    expect(tx.productImage.updateMany).toHaveBeenCalledWith({ where: { productId: "p1", isPrimary: true }, data: { isPrimary: false } });
    expect(tx.productImage.update).toHaveBeenCalledWith({ where: { id: "img-1" }, data: { isPrimary: true } });
    expect(result.message).toBe("Default picture updated.");
    expect(result.images[0]).toMatchObject({ id: "img-2", isPrimary: true, publicUrl: expect.stringContaining("products/p1/b.jpg") });
  });

  it("deletes the default picture and promotes the next picture", async () => {
    const { service, tx, prisma } = setup();
    const result = await service.removeImage(`Bearer ${token}`, "p1", "img-1");
    expect(prisma.productImage.findFirst).toHaveBeenCalledWith({ where: { id: "img-1", productId: "p1" }, select: { id: true, isPrimary: true } });
    expect(tx.productImage.delete).toHaveBeenCalledWith({ where: { id: "img-1" } });
    expect(tx.productImage.update).toHaveBeenCalledWith({ where: { id: "img-2" }, data: { isPrimary: true } });
    expect(result.message).toBe("Picture removed.");
  });

  it("refuses to remove the only picture of a live or submitted listing", async () => {
    const { service, tx } = setup({ status: "APPROVED", imageCount: 1 });
    await expect(service.removeImage(`Bearer ${token}`, "p1", "img-1")).rejects.toBeInstanceOf(ConflictException);
    expect(tx.productImage.delete).not.toHaveBeenCalled();
  });

  it("lets an Admin change any product picture after the admin access check", async () => {
    const { service, access, prisma } = setup();
    await service.setPrimaryImage(`Bearer ${token}`, "p1", "img-1", true);
    expect(access.require).toHaveBeenCalled();
    expect(prisma.product.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "p1" } }));
  });
});
