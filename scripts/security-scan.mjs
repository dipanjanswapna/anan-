#!/usr/bin/env node
import { execSync } from "node:child_process";
import fs from "node:fs";

const blocked = [
  /AKIA[0-9A-Z]{16}/,
  /sk-[A-Za-z0-9]{20,}/,
  /-----BEGIN (RSA |EC |)PRIVATE KEY-----/,
];

const files = execSync("git ls-files", { encoding: "utf8" }).trim().split("\n").filter(Boolean)
  .filter((file) => !/\.(spec|test)\./.test(file) && !file.includes("/test/") && !file.endsWith(".md"));
let findings = 0;
for (const file of files) {
  if (file.includes(".env.example")) continue;
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
  for (const pattern of blocked) {
    if (pattern.test(text)) {
      console.error(`[security-scan] possible secret in ${file}: ${pattern}`);
      findings += 1;
    }
  }
}
if (findings) {
  console.error(`[security-scan] ${findings} finding(s).`);
  process.exit(1);
}
console.log("[security-scan] no obvious secrets found.");