#!/usr/bin/env node
/**
 * Disk and media storage check.
 *
 *   node scripts/storage-check.mjs
 *
 * Reports free disk space and the size of the local media directory. Fails
 * when free space is below the configured floor.
 */

import { readdirSync, statSync, statfsSync } from "node:fs";
import path from "node:path";

export function directorySizeBytes(root) {
  let total = 0;
  function walk(dir) {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, name.name);
      if (name.isDirectory()) walk(full);
      else if (name.isFile()) total += statSync(full).size;
    }
  }
  try {
    walk(root);
  } catch {
    return 0;
  }
  return total;
}

export function evaluateStorage(freeBytes, minFreeBytes) {
  const freeMb = freeBytes / (1024 * 1024);
  const minMb = minFreeBytes / (1024 * 1024);
  return {
    ok: freeBytes >= minFreeBytes,
    freeMb,
    minMb,
    message: freeBytes >= minFreeBytes
      ? `${freeMb.toFixed(0)} MB free (floor ${minMb.toFixed(0)} MB).`
      : `Only ${freeMb.toFixed(0)} MB free; floor is ${minMb.toFixed(0)} MB.`,
  };
}

function main() {
  const mediaDir = process.env.MEDIA_LOCAL_DIR || path.resolve(process.cwd(), ".media");
  const diskPath = process.env.OPS_DISK_PATH || mediaDir;
  const minFreeMb = Number(process.env.STORAGE_MIN_FREE_MB || 1024);
  const stats = statfsSync(diskPath);
  const freeBytes = stats.bavail * stats.bsize;
  const result = evaluateStorage(freeBytes, minFreeMb * 1024 * 1024);
  const mediaBytes = directorySizeBytes(mediaDir);
  console.log(JSON.stringify({ diskPath, mediaDir, mediaBytes, ...result }, null, 2));
  if (!result.ok) {
    console.error(result.message);
    return 1;
  }
  console.log(result.message);
  return 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(main());
}
