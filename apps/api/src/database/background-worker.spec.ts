import { Logger } from "@nestjs/common";
import { WorkerRunner } from "./background-worker";

/**
 * Worker shutdown during processing (Item 9, item 12).
 *
 * `clearInterval` alone cut a running job in half when the process stopped:
 * stock restored but the order not cancelled, a provider call sent but the row
 * not marked. The runner must wait for the run in flight and refuse new work.
 */

const logger = () =>
  ({ log: jest.fn(), warn: jest.fn(), error: jest.fn() }) as unknown as Logger;

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("WorkerRunner shutdown", () => {
  it("waits for the run in flight before stop resolves", async () => {
    const logs = logger();
    const runner = new WorkerRunner("test", logs, 5_000);
    let finished = false;
    let release!: () => void;

    const run = async () => {
      await new Promise<void>((resolve) => {
        release = () => {
          finished = true;
          resolve();
        };
      });
    };

    runner.start(run, 60_000, { runNow: true });
    await tick();
    expect(runner.isRunning).toBe(true);

    const stopping = runner.stop();
    await tick();
    // stop() is still open: the job has not completed.
    expect(finished).toBe(false);

    release();
    await stopping;
    expect(finished).toBe(true);
    expect(runner.isRunning).toBe(false);
  });

  it("refuses a new run once shutdown started", async () => {
    const logs = logger();
    const runner = new WorkerRunner("test", logs, 5_000);
    const job = jest.fn(async () => undefined);

    await runner.stop();
    await runner.execute(job);
    expect(job).not.toHaveBeenCalled();
    expect(runner.isStopping).toBe(true);
  });

  it("does not start two runs at the same time", async () => {
    const logs = logger();
    const runner = new WorkerRunner("test", logs, 5_000);
    const job = jest.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    await Promise.all([runner.execute(job), runner.execute(job)]);
    expect(job).toHaveBeenCalledTimes(1);
  });

  it("reports a run that overruns the grace period instead of hanging shutdown", async () => {
    const logs = logger();
    const runner = new WorkerRunner("test", logs, 20);
    runner.start(async () => new Promise<void>(() => undefined), 60_000, { runNow: true });
    await tick();

    await expect(runner.stop()).resolves.toBeUndefined();
    expect((logs.warn as jest.Mock).mock.calls[0][0]).toContain("did not finish");
    // Let the abandoned promise settle so Jest exits cleanly.
    runner.execute = async () => undefined;
  });

  it("keeps a failed run from stopping the schedule", async () => {
    const logs = logger();
    const runner = new WorkerRunner("test", logs, 5_000);
    const failing = jest.fn(async () => {
      throw new Error("boom");
    });

    await runner.execute(failing);
    expect(logs.error).toHaveBeenCalled();
    expect(runner.isRunning).toBe(false);
    expect(runner.isStopping).toBe(false);
  });
});
