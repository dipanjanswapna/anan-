import { CatalogService } from "./catalog.service";
import { CatalogQueryDto } from "./dto/catalog-query.dto";

/**
 * Search pagination consistency (KI-062).
 *
 * A shopper must never see the same product twice, or miss one, because the
 * catalogue changed between two page requests. The cursor page starts strictly
 * after the last row of the previous page, so an insert above the window and a
 * delete at the boundary change nothing.
 *
 * The fake below applies the same `where`, `orderBy`, `skip` and `take` that
 * Prisma would, for the shapes this code path builds. Assertions are about the
 * rows the shopper receives, not about the query object.
 */

type Row = {
  id: string;
  nameEn: string;
  createdAt: Date;
  pricePaisa: bigint;
  compareAtPricePaisa: bigint | null;
  categoryId: string;
  status: string;
  visibility: string;
  images: never[];
};

const row = (id: string, day: number, price = 100n): Row => ({
  id,
  nameEn: `Product ${id}`,
  createdAt: new Date(`2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`),
  pricePaisa: price,
  compareAtPricePaisa: null,
  categoryId: "cat1",
  status: "APPROVED",
  visibility: "PUBLIC",
  images: [],
});

function matches(where: any, item: Row): boolean {
  if (!where) return true;
  if (where.AND && !where.AND.every((part: any) => matches(part, item))) return false;
  if (where.OR && !where.OR.some((part: any) => matches(part, item))) return false;
  if (where.categoryId?.in && !where.categoryId.in.includes(item.categoryId)) return false;
  if (where.createdAt) {
    const value = where.createdAt as { lt?: Date };
    if (value.lt && !(item.createdAt < value.lt)) return false;
  }
  if (where.id) {
    const value = where.id as { lt?: string; gt?: string };
    if (value.lt !== undefined && !(item.id < value.lt)) return false;
    if (value.gt !== undefined && !(item.id > value.gt)) return false;
  }
  return true;
}

function fakePrisma(rows: Row[]) {
  const calls: Array<{ skip?: number; take?: number; where: any }> = [];
  const prisma = {
    category: {
      findMany: async () => [{ id: "cat1", slug: "fashion", parentId: null }],
    },
    product: {
      findMany: async (args: { where?: any; orderBy?: any; skip?: number; take?: number }) => {
        calls.push({ skip: args.skip, take: args.take, where: args.where });
        const filtered = rows.filter((item) => matches(args.where, item));
        const order = Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy ?? {}];
        filtered.sort((left, right) => {
          for (const clause of order) {
            const [field, direction] = Object.entries(clause)[0] as [string, "asc" | "desc"];
            const a = (left as any)[field];
            const b = (right as any)[field];
            if (a === b) continue;
            const result = a > b ? 1 : -1;
            return direction === "desc" ? -result : result;
          }
          return 0;
        });
        const start = args.skip ?? 0;
        return filtered.slice(start, start + (args.take ?? 12));
      },
      count: async (args: { where?: any }) => rows.filter((item) => matches(args.where, item)).length,
    },
    $transaction: async (operations: Array<Promise<unknown>>) => Promise.all(operations),
  };
  return { prisma, calls };
}

function service(rows: Row[]) {
  const { prisma, calls } = fakePrisma(rows);
  return { catalog: new CatalogService(prisma as never), calls };
}

async function page(catalog: CatalogService, query: Partial<CatalogQueryDto>) {
  const dto = Object.assign(new CatalogQueryDto(), query);
  const result = await catalog.getProducts(dto);
  return {
    ids: result.items.map((item: any) => item.id),
    nextCursor: (result.pagination as { nextCursor: string | null }).nextCursor,
    total: result.pagination.total,
  };
}

describe("catalogue paging", () => {
  it("gives the next page without a repeat when a product is added on top", async () => {
    const rows = [row("p1", 1), row("p2", 2), row("p3", 3), row("p4", 4), row("p5", 5)];
    const { catalog } = service(rows);

    const first = await page(catalog, { limit: 2 });
    expect(first.ids).toEqual(["p5", "p4"]);
    expect(first.nextCursor).toBeTruthy();

    // A new product lands at the top of the catalogue between the two requests.
    rows.push(row("p6", 6));

    const second = await page(catalog, { limit: 2, cursor: first.nextCursor! });
    expect(second.ids).toEqual(["p3", "p2"]);
    expect([...first.ids, ...second.ids]).toHaveLength(new Set([...first.ids, ...second.ids]).size);
  });

  it("keeps the page boundary when the cursor row is deleted", async () => {
    const rows = [row("p1", 1), row("p2", 2), row("p3", 3), row("p4", 4), row("p5", 5)];
    const { catalog } = service(rows);

    const first = await page(catalog, { limit: 2 });
    expect(first.ids).toEqual(["p5", "p4"]);

    // The product at the page boundary is taken down.
    rows.splice(rows.findIndex((item) => item.id === "p4"), 1);

    const second = await page(catalog, { limit: 2, cursor: first.nextCursor! });
    expect(second.ids).toEqual(["p3", "p2"]);
  });

  it("walks the whole catalogue once, with no gap and no repeat", async () => {
    const rows = [
      row("p1", 1),
      row("p2", 2),
      row("p3", 3),
      row("p4", 4),
      row("p5", 5),
      row("p6", 6),
      row("p7", 7),
    ];
    const { catalog } = service(rows);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const result = await page(catalog, { limit: 3, ...(cursor ? { cursor } : {}) });
      seen.push(...result.ids);
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(["p7", "p6", "p5", "p4", "p3", "p2", "p1"]);
    expect(seen).toHaveLength(new Set(seen).size);
  });

  it("keeps offset paging for a client that sends no cursor", async () => {
    const rows = [row("p1", 1), row("p2", 2), row("p3", 3), row("p4", 4)];
    const { catalog, calls } = service(rows);
    const result = await page(catalog, { limit: 2, page: 2 });
    expect(result.ids).toEqual(["p2", "p1"]);
    expect(calls[0].skip).toBe(2);
    expect(result.nextCursor).toBeNull();
  });

  it("does not use skip once a cursor is present", async () => {
    const rows = [row("p1", 1), row("p2", 2), row("p3", 3), row("p4", 4)];
    const { catalog, calls } = service(rows);
    const first = await page(catalog, { limit: 2 });
    calls.length = 0;
    await page(catalog, { limit: 2, cursor: first.nextCursor! });
    expect(calls[0].skip).toBeUndefined();
    expect(calls[0].take).toBe(3);
  });

  it("ignores a cursor from another sort instead of dropping rows", async () => {
    const rows = [row("p1", 1), row("p2", 2), row("p3", 3)];
    const { catalog } = service(rows);
    const first = await page(catalog, { limit: 2 });
    const result = await page(catalog, { limit: 2, cursor: first.nextCursor!, sort: "price_desc" });
    expect(result.ids).toEqual(["p3", "p2"]);
  });
});
