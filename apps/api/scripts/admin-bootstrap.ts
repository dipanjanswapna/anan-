#!/usr/bin/env node
import "reflect-metadata";
import { createInterface, type Interface } from "node:readline";
import { PrismaClient } from "@prisma/client";
import type { ConfigService } from "@nestjs/config";
import { AdminBootstrapService } from "../src/modules/auth/admin-bootstrap.service";
import { OtpDeliveryService } from "../src/modules/auth/otp-delivery.service";
import { OtpService } from "../src/modules/auth/otp.service";

/**
 * One-time production bootstrap for the first Super Admin.
 *
 *   pnpm admin:bootstrap
 *
 * Run it on the server only, with NODE_ENV=production and
 * ALLOW_INITIAL_ADMIN_SEED=true set for this single run. The command:
 * - asks for email, phone, name, then sends a 6-digit SMS code to the phone;
 * - reads the code and the password (twice) without echoing them;
 * - never accepts a password as a command-line argument;
 * - creates the account only if no super admin exists yet, inside one
 *   transaction behind a database lock, and writes an audit row.
 *
 * After success, remove ALLOW_INITIAL_ADMIN_SEED=true. There is no public
 * endpoint for this, and no default or hardcoded password exists.
 */

type Flags = { email?: string; phone?: string; name?: string; help: boolean };

function parseFlags(argv: string[]): Flags {
  const flags: Flags = { help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--password" || arg === "-p") {
      throw new Error("Passwords are never accepted as command-line arguments. Run the command and type it when asked.");
    }
    const next = () => argv[(index += 1)];
    if (arg === "--email") flags.email = next();
    else if (arg === "--phone") flags.phone = next();
    else if (arg === "--name") flags.name = next();
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
  }
  return flags;
}

let rl: Interface | null = null;

function ask(question: string, hidden = false): Promise<string> {
  if (!rl || !process.stdin.isTTY) {
    return Promise.reject(new Error("This command needs an interactive terminal so secrets are never echoed or passed as arguments."));
  }
  return new Promise((resolve, reject) => {
    const target = rl as unknown as { _writeToOutput?: (value: string) => void };
    const original = target._writeToOutput;
    if (hidden && original) {
      target._writeToOutput = (value: string) => {
        if (value.includes("\n")) original.call(rl, value);
      };
    }
    rl!.question(question, (answer) => {
      if (hidden && original) target._writeToOutput = original;
      resolve(answer.trim());
    });
    void reject;
  });
}

async function askPasswordTwice(): Promise<string> {
  const first = await ask("Super admin password (not shown, at least 12 characters): ", true);
  const second = await ask("Repeat the password: ", true);
  if (first !== second) throw new Error("The two passwords do not match.");
  return first;
}

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.help) {
    console.log(
      [
        "Usage: pnpm admin:bootstrap [--email you@site.com] [--phone 01712345678] [--name \"Your Name\"]",
        "",
        "Production only. Set NODE_ENV=production and ALLOW_INITIAL_ADMIN_SEED=true on the",
        "server for this one run, then remove the flag. The password is typed, never passed",
        "as an argument. A 6-digit SMS code proves the mobile number before anything is created.",
      ].join("\n"),
    );
    return;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("This command needs an interactive terminal so secrets are never echoed or passed as arguments.");
  }

  const prisma = new PrismaClient();
  const config = { get: (key: string) => process.env[key] } as unknown as ConfigService;
  const delivery = new OtpDeliveryService(config);
  const otp = new OtpService(prisma as never, config, delivery);
  const bootstrap = new AdminBootstrapService(prisma as never, config, otp);

  rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  try {
    const email = flags.email ?? (await ask("Founder admin email: "));
    const phone = flags.phone ?? (await ask("Founder mobile number (can receive SMS): "));
    const name = flags.name ?? (await ask("Name (press Enter for ANAN Founder): "));

    console.log("Sending a 6-digit code to your mobile number…");
    const sent = await bootstrap.requestPhoneCode(phone);
    console.log(sent.message);

    const code = await ask("6-digit SMS code: ", true);
    const password = await askPasswordTwice();

    const result = await bootstrap.bootstrap({
      email,
      phone,
      password,
      name: name || undefined,
      phoneOtpCode: code,
    });
    console.log(result.message);
  } finally {
    rl?.close();
    rl = null;
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(`Super admin bootstrap failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
