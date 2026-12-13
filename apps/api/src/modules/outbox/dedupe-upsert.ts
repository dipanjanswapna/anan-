import { isUniqueViolation } from "../delivery/courier-providers";

/**
 * Idempotent "insert if absent" for dedupe-keyed rows.
 *
 * Prisma's `upsert` is read-then-write, so under concurrency two replicas can
 * both miss the read and race the insert; one then fails with P2002 even
 * though the row it wanted now exists. At-least-once handlers rely on this
 * helper so a racing duplicate is treated as "already done", not as a
 * failure that burns the retry budget and can dead-letter a good event.
 *
 * The retry is bounded (one extra attempt): on P2002 the row either exists
 * (second upsert takes the update branch) or the conflict was transient
 * contention that has cleared. Any other error propagates unchanged.
 */
export async function upsertByDedupeKey<T extends { dedupeKey: string }>(
  write: () => Promise<T>,
): Promise<T | null> {
  try {
    return await write();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  try {
    return await write();
  } catch (error) {
    // A second P2002 means another writer keeps winning the race; the row
    // exists by definition of the unique constraint. Report "already
    // present" instead of failing the dispatch.
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}
