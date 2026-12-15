import { Logger } from "@nestjs/common";

/**
 * Shared scheduler for every background worker.
 *
 * A plain `setInterval` plus `clearInterval` cuts a job in half on shutdown:
 * the container sends SIGTERM, Nest closes the modules, Prisma disconnects, and
 * a half-finished job (stock restored but the order not cancelled, a provider
 * call sent but the row not marked, a payout row written but the summary not
 * updated) fails in the middle with nobody watching. The same cut happens on a
 * rolling deploy, which makes it a routine event, not an edge case.
 *
 * `WorkerRunner` fixes that:
 * - one run at a time; a tick that arrives while a run is busy is skipped;
 * - `stop()` refuses new runs, clears the timer, and **waits** for the run in
 *   flight to finish before the module is torn down;
 * - a run that ignores the grace period is reported, so a stuck worker is
 *   visible in the log instead of being silently killed;
 * - the timer never keeps the process alive (`unref`).
 *
 * Work that can outlive the process (a provider call, a lease) still needs its
 * own recovery path; this runner only guarantees that a clean shutdown does not
 * create the incomplete job.
 */
export class WorkerRunner {
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<void> | null = null;
  private stopping = false;
  private started = false;

  constructor(
    private readonly name: string,
    private readonly logger: Logger,
    private readonly graceMs = 20_000,
  ) {}

  get isStopping(): boolean {
    return this.stopping;
  }

  get isRunning(): boolean {
    return this.inFlight !== null;
  }

  /**
   * Starts the periodic run. `runNow` runs once immediately (a restart then
   * finishes work the previous process left behind).
   */
  start(run: () => Promise<unknown>, intervalMs: number, options: { runNow?: boolean } = {}): void {
    if (this.started || this.stopping) return;
    this.started = true;
    const safeInterval = Math.max(1_000, Math.floor(intervalMs));
    this.timer = setInterval(() => void this.execute(run), safeInterval);
    this.timer.unref?.();
    if (options.runNow) void this.execute(run);
  }

  /** Runs the job now, unless a run is already in flight or shutdown started. */
  async execute(run: () => Promise<unknown>): Promise<void> {
    if (this.stopping || this.inFlight) return;
    const task = (async () => {
      try {
        await run();
      } catch (error) {
        this.logger.error(
          `${this.name} run failed; the next poll retries.`,
          error instanceof Error ? (error.stack ?? error.message) : String(error),
        );
      }
    })();
    this.inFlight = task;
    try {
      await task;
    } finally {
      if (this.inFlight === task) this.inFlight = null;
    }
  }

  /**
   * Stops the timer and waits for the current run. Resolves even when the run
   * overruns the grace period, so shutdown is never blocked forever.
   */
  async stop(graceMs: number = this.graceMs): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const current = this.inFlight;
    if (!current) return;
    let timer: NodeJS.Timeout | undefined;
    const grace = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), Math.max(0, graceMs));
      timer.unref?.();
    });
    const outcome = await Promise.race([current, grace]);
    if (timer) clearTimeout(timer);
    if (outcome === "timeout") {
      this.logger.warn(
        `${this.name} did not finish within ${graceMs}ms of shutdown; the next start recovers the unfinished work.`,
      );
    }
  }
}
