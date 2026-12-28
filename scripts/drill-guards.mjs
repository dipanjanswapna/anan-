/**
 * Pure guard logic shared by the drill scripts (KI-001/KI-002/KI-091):
 *   scripts/db-backup-restore-drill.mjs
 *   scripts/media-bucket-inventory.mjs
 *   scripts/load-smoke.mjs
 *
 * Rules enforced here, before any script touches a network or a database:
 * - A restore target that looks like production is always refused. There is
 *   deliberately no override flag: drills restore into scratch databases.
 * - A restore target identical to the source (same host + database) is
 *   refused, and executing requires --confirm-target <database name>.
 * - Load smoke targets localhost by default; any remote host needs
 *   --allow-remote, and a production-looking host additionally needs
 *   --allow-production. Concurrency/duration/requests are hard-bounded.
 * - Nothing here returns or prints credentials: database URLs are reduced to
 *   host + database name only.
 */

export const LOAD_LIMITS = { maxConcurrency: 50, maxDurationSeconds: 300, maxRequests: 20000 };

const PRODUCTION_HOST_PATTERNS = [
  /^anan-api\.onrender\.com$/i,
  /^anan-web\.vercel\.app$/i,
  /(^|[.-])prod(uction)?([.-]|$)/i,
];

const MANAGED_DB_HOST_PATTERNS = [
  /\.supabase\.co$/i,
  /\.pooler\.supabase\.com$/i,
  /\.render\.com$/i,
  /\.amazonaws\.com$/i,
  /\.neon\.tech$/i,
  /\.railway\.app$/i,
];

/** Reduce a PostgreSQL URL to { host, port, database } — never credentials. */
export function parseDbTarget(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) return null;
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!url.hostname || !database) return null;
  return { host: url.hostname.toLowerCase(), port: url.port || "5432", database };
}

export function looksLikeProductionHost(hostname) {
  const host = String(hostname ?? "").toLowerCase();
  return PRODUCTION_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

/**
 * A restore target is production-looking when its host is a known production
 * host, a managed-cloud database host, or its database name says prod.
 * Localhost / docker service names / explicit drill|scratch|staging|test
 * names are the only shapes a drill target should have.
 */
export function looksLikeProductionDbTarget(target) {
  if (!target) return true; // unparseable = refuse
  if (looksLikeProductionHost(target.host)) return true;
  if (MANAGED_DB_HOST_PATTERNS.some((pattern) => pattern.test(target.host))) return true;
  if (/(^|[_-])prod(uction)?([_-]|$)/i.test(target.database)) return true;
  return false;
}

/**
 * Decide whether the backup/restore drill may run. Returns
 * { ok, errors[], source, target } with host/database only, no credentials.
 */
export function evaluateRestoreDrill({ sourceUrl, drillUrl, execute, confirmTarget }) {
  const errors = [];
  const source = parseDbTarget(sourceUrl);
  const target = parseDbTarget(drillUrl);
  if (!source) errors.push("SOURCE_DATABASE_URL is missing or not a PostgreSQL URL.");
  if (!target) errors.push("DRILL_DATABASE_URL is missing or not a PostgreSQL URL.");
  if (source && target) {
    if (source.host === target.host && source.port === target.port && source.database === target.database) {
      errors.push("DRILL_DATABASE_URL is the same database as SOURCE_DATABASE_URL; refusing to overwrite the source.");
    }
    if (looksLikeProductionDbTarget(target)) {
      errors.push(
        `DRILL_DATABASE_URL target ${target.host}/${target.database} looks like production or a managed cloud database. Drills restore only into a scratch database; there is no override.`,
      );
    }
  }
  if (execute && target && confirmTarget !== target.database) {
    errors.push(
      `Executing requires --confirm-target ${target.database} (the exact drill database name) so the destructive restore target is typed by hand.`,
    );
  }
  return { ok: errors.length === 0, errors, source, target };
}

/** Decide whether a load-smoke run may target this URL with these bounds. */
export function evaluateLoadTarget({ url, concurrency, durationSeconds, requests, allowRemote, allowProduction }) {
  const errors = [];
  let parsed = null;
  try {
    parsed = new URL(url);
  } catch {
    errors.push(`--url is not a valid URL: ${url}`);
  }
  if (parsed) {
    if (!/^https?:$/.test(parsed.protocol)) errors.push("--url must be http(s).");
    const host = parsed.hostname.toLowerCase();
    const isLocal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host);
    if (!isLocal && !allowRemote) {
      errors.push(`Refusing remote host ${host} without --allow-remote. Default target is localhost.`);
    }
    if (looksLikeProductionHost(host) && !allowProduction) {
      errors.push(`Refusing production-looking host ${host} without --allow-production.`);
    }
  }
  if (!(concurrency >= 1 && concurrency <= LOAD_LIMITS.maxConcurrency)) {
    errors.push(`--concurrency must be 1..${LOAD_LIMITS.maxConcurrency}.`);
  }
  if (durationSeconds != null && !(durationSeconds >= 1 && durationSeconds <= LOAD_LIMITS.maxDurationSeconds)) {
    errors.push(`--duration-seconds must be 1..${LOAD_LIMITS.maxDurationSeconds}.`);
  }
  if (requests != null && !(requests >= 1 && requests <= LOAD_LIMITS.maxRequests)) {
    errors.push(`--requests must be 1..${LOAD_LIMITS.maxRequests}.`);
  }
  return { ok: errors.length === 0, errors };
}

/** Count objects/bytes by top-level prefix. Keys themselves are not kept. */
export function summarizeInventory(objects) {
  const byPrefix = {};
  let totalBytes = 0;
  for (const object of objects) {
    const prefix = String(object.key ?? "").split("/")[0] || "(root)";
    byPrefix[prefix] ??= { objects: 0, bytes: 0 };
    byPrefix[prefix].objects += 1;
    byPrefix[prefix].bytes += Number(object.sizeBytes ?? 0);
    totalBytes += Number(object.sizeBytes ?? 0);
  }
  return { totalObjects: objects.length, totalBytes, byPrefix };
}

/** Parse one S3 ListObjectsV2 XML page into { objects, nextToken }. */
export function parseS3ListXml(xml) {
  const objects = [];
  for (const match of String(xml).matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const block = match[1];
    const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1] ?? "";
    const size = Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1] ?? 0);
    objects.push({
      key: key
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&"),
      sizeBytes: size,
    });
  }
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const nextToken = truncated
    ? (/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null)
    : null;
  return { objects, nextToken };
}
