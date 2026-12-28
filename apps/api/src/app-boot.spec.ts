import { Test } from "@nestjs/testing";
import { AppModule } from "./app.module";
import { PrismaService } from "./database/prisma.service";

/**
 * Boot-smoke guard (batch-7): compile the whole AppModule graph through
 * Nest DI with only PrismaService stubbed (no live database). A provider
 * whose constructor metadata Nest cannot resolve — e.g. the batch-5
 * `PrismaService | null` union that erased design:type and crashed the
 * API at startup while hand-constructed unit tests stayed green — fails
 * here instead of in production. onModuleInit hooks (workers, Prisma
 * $connect) are not run by compile(), so no timers or DB connections
 * start; this proves DI resolution, not runtime behaviour.
 */
describe("AppModule boot (DI resolution)", () => {
  it("compiles the full module graph with Prisma stubbed", async () => {
    const prismaStub = new Proxy(
      {},
      {
        get: (_target, prop) => {
          if (prop === "then") return undefined;
          return () => Promise.resolve(null);
        },
      },
    );
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaStub)
      .compile();
    expect(moduleRef).toBeDefined();
    await moduleRef.close();
  }, 60000);
});
