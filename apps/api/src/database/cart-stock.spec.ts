/**
 * Stock decrement vs concurrent checkout (Item 9): every cart line must
 * reserve stock with a conditional updateMany (count must be 1), so a
 * second buyer is refused and no oversell happens.
 */
import { BadRequestException } from "@nestjs/common";
import { reserveCartStock } from "./cart-stock";

type VariantRow = { productId: string; stockOnHand: number };
type ProductRow = { status: string; stockOnHand: number; sellerStatus: string; categoryActive: boolean };

function makeStockTx({ variants, products }: { variants: Record<string, VariantRow>; products: Record<string, ProductRow> }) {
  const tx = {
    productVariant: {
      updateMany: jest.fn(async ({ where, data }: { where: { id: string; productId: string; stockOnHand: { gte: number } }; data: { stockOnHand: { decrement: number } } }) => {
        const row = variants[where.id];
        if (!row || row.productId !== where.productId || row.stockOnHand < where.stockOnHand.gte) return { count: 0 };
        row.stockOnHand -= data.stockOnHand.decrement;
        return { count: 1 };
      }),
    },
    product: {
      updateMany: jest.fn(async ({ where, data }: { where: { id: string; status: string; stockOnHand: { gte: number } }; data: { stockOnHand: { decrement: number } } }) => {
        const row = products[where.id];
        if (!row || row.status !== where.status || row.stockOnHand < where.stockOnHand.gte) return { count: 0 };
        row.stockOnHand -= data.stockOnHand.decrement;
        return { count: 1 };
      }),
    },
  };
  return tx;
}

describe("stock decrement vs concurrent checkout", () => {
  it("a variant line reserves from the variant row and the product row", async () => {
    const variants = { v1: { productId: "p1", stockOnHand: 5 } };
    const products = { p1: { status: "APPROVED", stockOnHand: 10, sellerStatus: "APPROVED", categoryActive: true } };
    const tx = makeStockTx({ variants, products });
    const cart = [{ productId: "p1", variantId: "v1", quantity: 2 }];
    await expect(reserveCartStock(tx as never, cart)).resolves.toBeUndefined();
    expect(variants.v1.stockOnHand).toBe(3);
    expect(products.p1.stockOnHand).toBe(8);
    expect(tx.productVariant.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "v1", stockOnHand: { gte: 2 } }) }));
    expect(tx.product.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "p1", stockOnHand: { gte: 2 } }) }));
  });

  it("refuses a variant line when the variant stock is short", async () => {
    const variants = { v1: { productId: "p1", stockOnHand: 1 } };
    const products = { p1: { status: "APPROVED", stockOnHand: 10, sellerStatus: "APPROVED", categoryActive: true } };
    const tx = makeStockTx({ variants, products });
    const cart = [{ productId: "p1", variantId: "v1", quantity: 2 }];
    await expect(reserveCartStock(tx as never, cart)).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.product.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a second line when the product stock is short", async () => {
    const variants = {};
    const products = { p1: { status: "APPROVED", stockOnHand: 1, sellerStatus: "APPROVED", categoryActive: true } };
    const tx = makeStockTx({ variants, products });
    const cart = [{ productId: "p1", variantId: null, quantity: 1 }, { productId: "p1", variantId: null, quantity: 1 }];
    await expect(reserveCartStock(tx as never, cart)).rejects.toBeInstanceOf(BadRequestException);
    expect(products.p1.stockOnHand).toBe(0);
  });

  it("refuses a non-variant line when the product stock is short", async () => {
    const variants = {};
    const products = { p1: { status: "APPROVED", stockOnHand: 3, sellerStatus: "APPROVED", categoryActive: true } };
    const tx = makeStockTx({ variants, products });
    const cart = [{ productId: "p1", variantId: null, quantity: 5 }];
    await expect(reserveCartStock(tx as never, cart)).rejects.toBeInstanceOf(BadRequestException);
    expect(products.p1.stockOnHand).toBe(3);
  });
});
