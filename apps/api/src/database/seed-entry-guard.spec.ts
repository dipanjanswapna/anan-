import { readFileSync } from "node:fs";
import * as path from "node:path";

/**
 * Seed entry guard (priority audit, "Fresh database seed").
 *
 * `prisma db seed` runs `seed-all.ts`, which imports `main` from each seed
 * module. A module that also calls `main()` at import time starts a second seed
 * pass in parallel with the orchestrated one. On a fresh database that is a
 * race: two writers insert the same unique rows, and the digital seed can run
 * before the catalogue it references exists.
 *
 * `seed.ts` was fixed for this once; `seed-digital.ts` still had the bug. This
 * test keeps every seed module honest.
 */

const SEED_DIR = path.join(__dirname, "../../prisma");

const SEED_MODULES = [
  "seed.ts",
  "seed-catalog.ts",
  "seed-social.ts",
  "seed-digital.ts",
  "seed-admin.ts",
];

describe("seed modules", () => {
  it.each(SEED_MODULES)("%s does not start a seed pass on import", (file) => {
    const source = readFileSync(path.join(SEED_DIR, file), "utf8");
    // A module may run itself, but only behind an entry-point check.
    const guarded =
      source.includes("require.main === module") || source.includes("process.argv[1]");
    expect({ file, guarded }).toEqual({ file, guarded: true });
  });

  it("seed-all.ts imports main instead of running the modules", () => {
    const source = readFileSync(path.join(SEED_DIR, "seed-all.ts"), "utf8");
    expect(source).toContain("import { main as seedDigital } from \"./seed-digital.ts\"");
    // The orchestrator is the entry point, so it does call main() once.
    expect(source.match(/^main\(\)/gm) ?? []).toHaveLength(1);
  });
});
