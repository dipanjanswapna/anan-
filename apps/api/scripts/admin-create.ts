#!/usr/bin/env node
import "reflect-metadata";
import { createInterface, type Interface } from "node:readline";
import { PrismaClient } from "@prisma/client";
import type { ConfigService } from "@nestjs/config";
import { AdminProvisioningService } from "../src/modules/auth/admin-provisioning.service";

/**
 * Authorized administrator provisioning.
 *
 *   pnpm admin:create                      first run: bootstrap the super admin
 *   pnpm admin:create --actor you@site.com  later runs: a super admin authorizes
 *
 * The password is typed twice and never echoed, stored or printed. Every
 * failure exits non-zero with a short reason and no secrets.
 */

type Flags = { email?: string; name?: string; actor?: string; bootstrap: boolean; help: boolean };

function parseFlags(argv: string[]): Flags {
  const flags: Flags = { bootstrap: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => argv[(index += 1)];
    if (arg === "--email") flags.email = next();
    else if (arg === "--name") flags.name = next();
    else if (arg === "--actor") flags.actor = next();
    else if (arg === "--bootstrap") flags.bootstrap = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
  }
  return flags;
}

/**
 * One readline interface for the whole run. A fresh interface per question
 * drops lines that were already buffered, which breaks piped/automated input.
 */
let rl: Interface | null = null;
let interactive = false;
let pipedLines: string[] = [];

function ask(question: string, hidden = false): Promise<string> {
  if (!interactive) {
    // Piped input (tests, automation): consume the next buffered line.
    const line = (pipedLines.shift() ?? "").trim();
    process.stdout.write(`${question}${hidden ? "\n" : `${line}\n`}`);
    return Promise.resolve(line);
  }
  return new Promise((resolve, reject) => {
    if (!rl) {
      reject(new Error("Input is not available."));
      return;
    }
    const target = rl as unknown as { _writeToOutput?: (value: string) => void };
    const original = target._writeToOutput;
    if (hidden && original) {
      // Hide the typed characters, but keep the trailing newline visible.
      target._writeToOutput = (value: string) => {
        if (value.includes("\n")) original.call(rl, value);
      };
    }
    rl.question(question, (answer) => {
      if (hidden && original) target._writeToOutput = original;
      resolve(answer.trim());
    });
  });
}

async function askPassword(): Promise<string> {
  const first = await ask("Password (not shown, at least 12 characters): ", true);
  const second = await ask("Repeat the password: ", true);
  if (first !== second) throw new Error("The two passwords do not match.");
  return first;
}

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.help) {
    console.log(
      [
        "Usage: pnpm admin:create [--bootstrap] [--email you@site.com] [--name \"Your Name\"] [--actor owner@site.com]",
        "",
        "First super admin:  pnpm admin:create --bootstrap",
        "Later admins:       pnpm admin:create --actor owner@site.com",
        "",
        "Production also needs ALLOW_INITIAL_ADMIN_SEED=true for the bootstrap run.",
      ].join("\n"),
    );
    return;
  }

  const prisma = new PrismaClient();
  const config = { get: (key: string) => process.env[key] } as unknown as ConfigService;
  const service = new AdminProvisioningService(prisma, config);
  interactive = Boolean(process.stdin.isTTY);
  if (interactive) {
    rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  } else {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    pipedLines = Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
  }

  try {
    const superAdmin = await prisma.user.findFirst({
      where: { role: "ADMIN", isSuperAdmin: true },
      select: { id: true, email: true },
    });

    if (!superAdmin) {
      if (!flags.bootstrap) {
        throw new Error("No super admin exists yet. Run `pnpm admin:create --bootstrap` to create the first one.");
      }
      const email = flags.email ?? (await ask("Founder admin email: "));
      const name = flags.name ?? (await ask("Name (press Enter for ANAN Founder): "));
      const password = await askPassword();
      const result = await service.provisionInitialAdmin({
        email,
        password,
        name: name || undefined,
      });
      console.log(result.message);
      return;
    }

    if (!flags.actor) {
      throw new Error("An existing super admin must authorize this. Pass --actor <super-admin-email>.");
    }
    const actorPassword = await ask("Super admin password (not shown): ", true);
    const actor = await service.authorizeActor(flags.actor, actorPassword);
    const email = flags.email ?? (await ask("New admin email: "));
    const name = flags.name ?? (await ask("Name (press Enter for ANAN Administrator): "));
    const password = await askPassword();
    const result = await service.createAdmin({
      actorUserId: actor.id,
      email,
      password,
      name: name || undefined,
    });
    console.log(result.message);
  } finally {
    rl?.close();
    rl = null;
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(`Admin provisioning failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
