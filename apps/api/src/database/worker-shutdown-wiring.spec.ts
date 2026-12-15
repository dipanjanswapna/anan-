import { Logger } from "@nestjs/common";
import { CommissionScheduleWorker } from "../modules/commission/commission-schedule.worker";
import { CmsScheduleWorker } from "../modules/cms/cms-schedule.worker";

/**
 * Worker shutdown during processing — the wiring, not just the runner.
 *
 * Before this change every worker's `onModuleDestroy` was a bare
 * `clearInterval`, so Nest closed the module while the run in flight was still
 * talking to the database. Replacing it with `runner.stop()` makes the destroy
 * hook wait. These tests fail on the old code because the hook returned
 * `undefined` and resolved at once.
 */

const quietLogger = () => {
  const logger = new Logger("test");
  jest.spyOn(logger, "log").mockImplementation(() => undefined);
  jest.spyOn(logger, "warn").mockImplementation(() => undefined);
  jest.spyOn(logger, "error").mockImplementation(() => undefined);
  return logger;
};

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("worker shutdown wiring", () => {
  it("keeps the commission worker alive until its running sweep finishes", async () => {
    let finished = false;
    let release!: () => void;
    const commission = {
      runDueSchedules: () =>
        new Promise<void>((resolve) => {
          release = () => {
            finished = true;
            resolve();
          };
        }),
    };
    const worker = new CommissionScheduleWorker(commission as never);
    (worker as unknown as { logger: Logger }).logger = quietLogger();

    worker.onModuleInit();
    await tick();
    expect(finished).toBe(false);

    const stopping = worker.onModuleDestroy();
    expect(stopping).toBeInstanceOf(Promise);
    await tick();
    expect(finished).toBe(false);

    release();
    await stopping;
    expect(finished).toBe(true);
  });

  it("keeps the CMS worker alive until its running sweep finishes", async () => {
    let finished = false;
    let release!: () => void;
    const cms = {
      flushSchedules: () =>
        new Promise<{ published: number; archived: number; failed: string[] }>((resolve) => {
          release = () => {
            finished = true;
            resolve({ published: 0, archived: 0, failed: [] });
          };
        }),
    };
    const worker = new CmsScheduleWorker(cms as never);
    (worker as unknown as { logger: Logger }).logger = quietLogger();

    worker.onModuleInit();
    await tick();

    const stopping = worker.onModuleDestroy();
    await tick();
    expect(finished).toBe(false);

    release();
    await stopping;
    expect(finished).toBe(true);
  });

  it("accepts a second destroy call", async () => {
    const commission = { runDueSchedules: async () => undefined };
    const worker = new CommissionScheduleWorker(commission as never);
    (worker as unknown as { logger: Logger }).logger = quietLogger();
    worker.onModuleInit();
    await worker.onModuleDestroy();
    await expect(Promise.resolve(worker.onModuleDestroy())).resolves.toBeUndefined();
  });
});
