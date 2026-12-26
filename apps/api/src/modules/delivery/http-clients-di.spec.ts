import { Test } from "@nestjs/testing";
import { PathaoHttp } from "./pathao/pathao-http";
import { SteadfastHttp } from "./steadfast/steadfast-http";

/**
 * Regression test for the Nest 11 boot failure: both HTTP clients take an
 * optional numeric timeout in their constructor. Without @Optional(), the Nest
 * injector treats the emitted `Object` design type as a provider token and the
 * API refuses to start (the digital provider boot check caught this).
 */
describe("delivery HTTP clients dependency injection", () => {
  it("resolves PathaoHttp and SteadfastHttp without a provider token for their timeout", async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [PathaoHttp, SteadfastHttp],
    }).compile();

    expect(moduleRef.get(PathaoHttp)).toBeInstanceOf(PathaoHttp);
    expect(moduleRef.get(SteadfastHttp)).toBeInstanceOf(SteadfastHttp);

    await moduleRef.close();
  });
});
