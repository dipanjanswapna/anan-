import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { PrismaService } from "../../database/prisma.service";
import { MediaSweepService } from "./media-sweep.service";

/**
 * Boot regression guard: `prisma: PrismaService | null` (null only for
 * manual object-driver construction) erases the design:type metadata Nest
 * uses for DI, so the API crashed at startup with
 * UnknownDependenciesException even though unit tests constructing the
 * service by hand stayed green. Nest must be able to resolve it.
 */
describe("MediaSweepService dependency injection", () => {
  it("resolves through Nest DI with PrismaService + ConfigService", async () => {
    const prisma = { marker: "prisma" };
    const moduleRef = await Test.createTestingModule({
      providers: [
        MediaSweepService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: new ConfigService() },
      ],
    }).compile();
    const service = moduleRef.get(MediaSweepService);
    expect(service).toBeInstanceOf(MediaSweepService);
    expect((service as unknown as { prisma: unknown }).prisma).toBe(prisma);
    await moduleRef.close();
  });
});
