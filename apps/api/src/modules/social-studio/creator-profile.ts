import { PrismaService } from "../../database/prisma.service";

/**
 * Every ANAN account is a creator.
 *
 * There is no separate "become a creator" step and no Creator Studio gate:
 * the first time an account touches a social write (or opens its own social
 * profile) we mint a public creator identity for it. Handles are derived from
 * the account name, e-mail or phone and kept unique.
 */

export type CreatorIdentity = {
  id: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type CreatorIdentityRecord = {
  id: string;
  userId: string;
  handle: string;
  displayName: string;
  verifiedAt: Date | null;
};

const profileSelect = { id: true, userId: true, handle: true, displayName: true, verifiedAt: true } as const;

const HANDLE_MAX = 24;

/** Turn an account into a handle-shaped slug: lowercase a-z0-9 and underscores. */
export function handleSeed(user: CreatorIdentity): string {
  const name = (user.name ?? "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "");
  const emailLocal = (user.email ?? "").split("@")[0] ?? "";
  const phoneDigits = (user.phone ?? "").replace(/\D/g, "").slice(-4);
  const source = name.trim() || emailLocal.trim() || (phoneDigits ? `anan_${phoneDigits}` : "anan_member");

  let base = source
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, HANDLE_MAX);

  if (!base) base = "anan_member";
  if (!/^[a-z0-9]/.test(base)) base = `u_${base}`.slice(0, HANDLE_MAX);
  if (base.length < 3) base = `${base}_anan`.slice(0, HANDLE_MAX);
  return base;
}

export function displayNameFor(user: CreatorIdentity): string {
  const name = user.name?.trim();
  if (name) return name.slice(0, 80);
  const seed = handleSeed(user);
  return seed
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
    .slice(0, 80) || "ANAN member";
}

/** Deterministic candidate list: `name`, `name_2`, `name_3`, … */
export function candidateHandles(base: string, attempts = 25): string[] {
  return Array.from({ length: attempts }, (_, index) => {
    if (index === 0) return base;
    const suffix = `_${index + 1}`;
    return `${base.slice(0, HANDLE_MAX - suffix.length)}${suffix}`;
  });
}

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002";

/**
 * Return the account's creator identity, creating it on first use.
 * Idempotent and safe under concurrent requests: a unique-handle collision
 * moves to the next candidate, and a concurrent create for the same user is
 * resolved by re-reading the row.
 */
export async function ensureCreatorProfile(
  prisma: PrismaService,
  user: CreatorIdentity,
): Promise<CreatorIdentityRecord> {
  const existing = await prisma.creatorProfile.findUnique({ where: { userId: user.id }, select: profileSelect });
  if (existing) return existing;

  const displayName = displayNameFor(user);
  for (const handle of candidateHandles(handleSeed(user))) {
    try {
      return await prisma.creatorProfile.create({
        data: { userId: user.id, handle, displayName },
        select: profileSelect,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const created = await prisma.creatorProfile.findUnique({ where: { userId: user.id }, select: profileSelect });
      if (created) return created;
      // Otherwise the handle belongs to somebody else: try the next suffix.
    }
  }
  throw new Error("Could not allocate a unique creator handle for this account.");
}
