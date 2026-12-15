#!/usr/bin/env node
/**
 * Database connection budget check.
 *
 *   node scripts/db-connection-budget.mjs
 *
 * Production PostgreSQL has a fixed connection limit. Every API replica, the
 * media worker, the migration job and an operator session each take some of
 * those connections. This script adds them up and refuses to pass when the
 * plan would exhaust the database.
 *
 * Environment:
 *   DATABASE_URL              optional; its `connection_limit` is read if present
 *   API_REPLICAS              default 2
 *   API_CONNECTION_LIMIT      default 10 (Prisma pool per API process)
 *   WORKER_CONNECTIONS        default 5
 *   MIGRATION_CONNECTIONS     default 1
 *   DB_MAX_CONNECTIONS        default 100 (PostgreSQL max_connections)
 *   DB_RESERVED_CONNECTIONS   default 5 (admin/monitoring headroom)
 */

import { URL } from "node:url";

export function connectionLimitFromUrl(databaseUrl) {
  if (!databaseUrl) return null;
  try {
    const url = new URL(databaseUrl.replace(/^postgresql:/i, "http:").replace(/^postgres:/i, "http:"));
    const value = url.searchParams.get("connection_limit");
    return value ? Number(value) : null;
  } catch {
    const match = /[?&]connection_limit=(\d+)/i.exec(databaseUrl);
    return match ? Number(match[1]) : null;
  }
}

export function budget(input) {
  const apiLimit = input.apiConnectionLimit ?? 10;
  const replicas = input.apiReplicas ?? 2;
  const worker = input.workerConnections ?? 5;
  const migration = input.migrationConnections ?? 1;
  const reserved = input.reservedConnections ?? 5;
  const max = input.dbMaxConnections ?? 100;
  const apiTotal = replicas * apiLimit;
  const used = apiTotal + worker + migration + reserved;
  const headroom = max - used;
  return {
    apiTotal,
    used,
    max,
    headroom,
    ok: headroom >= 0,
    recommendation: headroom < 0
      ? `Reduce API_REPLICAS or API_CONNECTION_LIMIT, or raise DB_MAX_CONNECTIONS. Needed: ${-headroom} more connections.`
      : headroom < 10
        ? "Headroom is thin; leave room for a second migration or an operator session."
        : "Connection budget fits.",
  };
}

function config() {
  const fromUrl = connectionLimitFromUrl(process.env.DATABASE_URL);
  return {
    apiReplicas: Number(process.env.API_REPLICAS ?? 2),
    apiConnectionLimit: Number(process.env.API_CONNECTION_LIMIT ?? fromUrl ?? 10),
    workerConnections: Number(process.env.WORKER_CONNECTIONS ?? 5),
    migrationConnections: Number(process.env.MIGRATION_CONNECTIONS ?? 1),
    reservedConnections: Number(process.env.DB_RESERVED_CONNECTIONS ?? 5),
    dbMaxConnections: Number(process.env.DB_MAX_CONNECTIONS ?? 100),
  };
}

function main() {
  const result = budget(config());
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    console.error(result.recommendation);
    return 1;
  }
  if (result.headroom < 10) console.warn(result.recommendation);
  else console.log(result.recommendation);
  return 0;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  process.exit(main());
}
