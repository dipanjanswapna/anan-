import { PathaoAccountsService } from "./pathao-accounts.service";

function serviceWith(rows: Array<{ kind: string; providerId: number; parentId: number | null; name: string }>) {
  const calls: Array<Record<string, unknown>> = [];
  const prisma = {
    pathaoLocationCache: {
      findMany: jest.fn(async (args: Record<string, unknown>) => {
        calls.push(args);
        const where = args.where as { kind?: string; parentId?: number };
        return rows
          .filter((row) => (where.kind ? row.kind === where.kind : true))
          .filter((row) => (where.parentId != null ? row.parentId === where.parentId : true))
          .sort((a, b) => a.name.localeCompare(b.name));
      }),
    },
  };
  const service = new PathaoAccountsService(prisma as never, {} as never, {} as never);
  return { service, prisma, calls };
}

const rows = [
  { kind: "CITY", providerId: 1, parentId: null, name: "Dhaka" },
  { kind: "CITY", providerId: 2, parentId: null, name: "Chattogram" },
  { kind: "ZONE", providerId: 10, parentId: 1, name: "Mirpur" },
  { kind: "ZONE", providerId: 11, parentId: 1, name: "Gulshan" },
  { kind: "ZONE", providerId: 20, parentId: 2, name: "Pahartali" },
  { kind: "AREA", providerId: 100, parentId: 10, name: "Mirpur 10" },
];

describe("Pathao location cache API", () => {
  it("returns every cached city sorted by name", async () => {
    const { service, calls } = serviceWith(rows);
    const result = await service.locations("city");
    expect(result.locations.map((row) => row.name)).toEqual(["Chattogram", "Dhaka"]);
    expect(calls[0].where).toEqual({ kind: "CITY" });
    expect(calls[0].take).toBe(2000);
  });

  it("filters zones by parent city", async () => {
    const { service } = serviceWith(rows);
    const result = await service.locations("ZONE", 1);
    expect(result.locations.map((row) => row.name)).toEqual(["Gulshan", "Mirpur"]);
  });

  it("filters areas by parent zone and keeps provider ids", async () => {
    const { service } = serviceWith(rows);
    const result = await service.locations("AREA", 10);
    expect(result.locations).toEqual([{ id: undefined, kind: "AREA", providerId: 100, parentId: 10, name: "Mirpur 10" }]);
  });

  it("returns all kinds when no kind is given", async () => {
    const { service } = serviceWith(rows);
    const result = await service.locations();
    expect(result.locations).toHaveLength(rows.length);
  });
});
