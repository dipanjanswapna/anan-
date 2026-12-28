import { ConflictException, ForbiddenException, Injectable, Optional, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { AdminAccessService } from "../auth/admin-access.service";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { lockAdminSessionForWrite } from "../customers/customer-session";
import {
  BulkCategoryActionDto,
  CreateCategoryAttributeDto,
  ReorderCategoryDto,
  CreateCategoryDto,
  UpdateCategoryAttributeDto,
  UpdateCategoryDto,
} from "./dto/category.dto";

const CATALOG_PERMISSION = "CATALOG_MANAGE";
const MAX_DEPTH = 3;

type CategoryRow = Prisma.CategoryGetPayload<{
  select: {
    id: true;
    nameEn: true;
    nameBn: true;
    slug: true;
    descriptionEn: true;
    descriptionBn: true;
    imageUrl: true;
    icon: true;
    seoTitle: true;
    seoDescription: true;
    isActive: true;
    archivedAt: true;
    parentId: true;
    sortOrder: true;
    createdAt: true;
    updatedAt: true;
    _count: { select: { products: true; children: true; attributes: true } };
  };
}>;

const VERSION_SELECT = {
  id: true,
  nameEn: true,
  nameBn: true,
  slug: true,
  descriptionEn: true,
  descriptionBn: true,
  imageUrl: true,
  bannerUrl: true,
  icon: true,
  seoTitle: true,
  seoDescription: true,
  isActive: true,
  archivedAt: true,
  parentId: true,
  sortOrder: true,
} satisfies Prisma.CategorySelect;

type CategorySnapshot = Prisma.CategoryGetPayload<{ select: typeof VERSION_SELECT }>;

function snapshotDiff(before: CategorySnapshot | null, after: CategorySnapshot | null) {
  const changed: Record<string, { from: unknown; to: unknown }> = {};
  if (!before || !after) return changed;
  for (const key of Object.keys(VERSION_SELECT) as (keyof CategorySnapshot)[]) {
    const from = before[key] instanceof Date ? (before[key] as Date).toISOString() : before[key];
    const to = after[key] instanceof Date ? (after[key] as Date).toISOString() : after[key];
    if (from !== to) changed[key] = { from, to };
  }
  return changed;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  private async adminContext(authorization?: string) {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.CATALOG_MANAGE);
    return { userId: actor.id, sessionId: actor.sessionId };
  }

  private async rows() {
    return this.prisma.category.findMany({
      orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
      select: {
        id: true,
        nameEn: true,
        nameBn: true,
        slug: true,
        descriptionEn: true,
        descriptionBn: true,
        imageUrl: true,
        icon: true,
        seoTitle: true,
        seoDescription: true,
        isActive: true,
        archivedAt: true,
        parentId: true,
        sortOrder: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { products: true, children: true, attributes: true } },
      },
    });
  }

  /** Depth-first display order with level, full path and descendant product totals. */
  private shape(categories: CategoryRow[], productCounts: Map<string, number>) {
    const byId = new Map(categories.map((category) => [category.id, category]));
    const children = new Map<string | null, CategoryRow[]>();
    for (const category of categories) {
      const parent = category.parentId && byId.has(category.parentId) ? category.parentId : null;
      const bucket = children.get(parent) ?? [];
      bucket.push(category);
      children.set(parent, bucket);
    }
    for (const bucket of children.values()) {
      bucket.sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn));
    }

    const pathFor = (category: CategoryRow) => {
      const trail: { id: string; nameEn: string; slug: string }[] = [];
      let cursor: CategoryRow | undefined = category;
      const seen = new Set<string>();
      while (cursor && !seen.has(cursor.id)) {
        seen.add(cursor.id);
        trail.unshift({ id: cursor.id, nameEn: cursor.nameEn, slug: cursor.slug });
        cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
      }
      return trail;
    };

    const totals = new Map<string, number>();
    const aggregate = (id: string): number => {
      const cached = totals.get(id);
      if (cached !== undefined) return cached;
      let total = productCounts.get(id) ?? 0;
      for (const child of children.get(id) ?? []) total += aggregate(child.id);
      totals.set(id, total);
      return total;
    };

    const ordered: Array<CategoryRow & { level: number; path: { id: string; nameEn: string; slug: string }[]; productCount: number }> = [];
    const visited = new Set<string>();
    const walk = (parentId: string | null, level: number) => {
      for (const category of children.get(parentId) ?? []) {
        if (visited.has(category.id)) continue;
        visited.add(category.id);
        const path = pathFor(category);
        ordered.push({ ...category, level, path, productCount: aggregate(category.id) });
        walk(category.id, level + 1);
      }
    };
    walk(null, 1);
    for (const category of categories) {
      if (visited.has(category.id)) continue;
      const path = pathFor(category);
      ordered.push({ ...category, level: path.length || 1, path, productCount: aggregate(category.id) });
    }

    return ordered.map((category) => ({
      ...category,
      archivedAt: category.archivedAt?.toISOString() ?? null,
      createdAt: category.createdAt.toISOString(),
      updatedAt: category.updatedAt.toISOString(),
      ownProductCount: productCounts.get(category.id) ?? 0,
      childCount: category._count.children,
      attributeCount: category._count.attributes,
    }));
  }

  async overview(authorization?: string) {
    await this.adminContext(authorization);
    const [categories, productCounts, attributes, audit] = await Promise.all([
      this.rows(),
      this.prisma.product.groupBy({ by: ["categoryId"], _count: { _all: true } }),
      this.prisma.categoryAttribute.findMany({
        orderBy: [{ sortOrder: "asc" }, { labelEn: "asc" }],
        select: {
          id: true,
          categoryId: true,
          key: true,
          labelEn: true,
          labelBn: true,
          type: true,
          isRequired: true,
          isFilterable: true,
          isVisible: true,
          isActive: true,
          sortOrder: true,
          options: { orderBy: { sortOrder: "asc" }, select: { id: true, value: true, labelEn: true, labelBn: true, sortOrder: true } },
          category: { select: { id: true, nameEn: true, slug: true, parentId: true } },
        },
      }),
      this.prisma.categoryAuditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          categoryId: true,
          action: true,
          summary: true,
          createdAt: true,
          category: { select: { nameEn: true } },
          actor: { select: { name: true, email: true } },
        },
      }),
    ]);

    const shaped = this.shape(
      categories,
      new Map(productCounts.map((row) => [row.categoryId, row._count._all])),
    );
    const categoriesById = new Map(shaped.map((category) => [category.id, category]));
    const active = shaped.filter((category) => category.isActive && !category.archivedAt);
    return {
      categories: shaped,
      attributes: attributes.map((attribute) => ({
        ...attribute,
        categoryPath: categoriesById.get(attribute.categoryId)?.path ?? [],
      })),
      audit: audit.map((entry) => ({
        ...entry,
        createdAt: entry.createdAt.toISOString(),
        actorName: entry.actor?.name || entry.actor?.email || "ANAN Admin",
      })),
      stats: {
        mothers: shaped.filter((category) => category.level === 1).length,
        categories: shaped.filter((category) => category.level === 2).length,
        subcategories: shaped.filter((category) => category.level === 3).length,
        attributes: attributes.length,
        active: active.length,
        inactive: shaped.filter((category) => !category.isActive && !category.archivedAt).length,
        archived: shaped.filter((category) => Boolean(category.archivedAt)).length,
        products: shaped.reduce((sum, category) => sum + category.ownProductCount, 0),
      },
    };
  }

  private async findCategory(id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      select: { id: true, nameEn: true, slug: true, parentId: true, isActive: true, archivedAt: true, sortOrder: true },
    });
    if (!category) throw new NotFoundException("Category not found.");
    return category;
  }

  private async allRows() {
    return this.prisma.category.findMany({ select: { id: true, nameEn: true, slug: true, parentId: true, sortOrder: true, isActive: true, archivedAt: true } });
  }

  private levelOf(categories: { id: string; parentId: string | null }[], id: string) {
    const byId = new Map(categories.map((category) => [category.id, category]));
    let level = 1;
    let cursor = byId.get(id);
    const seen = new Set<string>();
    while (cursor?.parentId && !seen.has(cursor.parentId)) {
      seen.add(cursor.parentId);
      cursor = byId.get(cursor.parentId);
      level += 1;
    }
    return level;
  }

  private descendants(categories: { id: string; parentId: string | null }[], id: string) {
    const found: string[] = [];
    let frontier = [id];
    while (frontier.length) {
      const next = categories.filter((category) => category.parentId && frontier.includes(category.parentId)).map((category) => category.id);
      found.push(...next);
      frontier = next;
    }
    return found;
  }

  private async assertUniqueName(nameEn: string, parentId: string | null, exceptId?: string) {
    const clash = await this.prisma.category.findFirst({
      where: {
        parentId,
        nameEn: { equals: nameEn, mode: "insensitive" },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new ConflictException("A category with this name already exists under the same parent.");
  }

  private async assertUniqueSlug(slug: string, exceptId?: string) {
    const clash = await this.prisma.category.findFirst({
      where: { slug, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictException("This URL slug is already used by another category.");
  }

  private async writeAudit(
    tx: Prisma.TransactionClient | PrismaService,
    actorUserId: string,
    action: string,
    summary: string,
    categoryId: string | null,
    changes?: Record<string, unknown>,
  ) {
    await tx.categoryAuditLog.create({
      data: {
        categoryId,
        actorUserId,
        action,
        summary,
        ...(changes ? { changes: changes as Prisma.InputJsonValue } : {}),
      },
    });
  }

  private async addVersion(
    tx: Prisma.TransactionClient,
    actorUserId: string,
    categoryId: string,
    action: string,
    changed?: Record<string, unknown>,
  ) {
    // Lock the category row so two concurrent mutations cannot allocate the
    // same version number (the unique (categoryId, version) index would then
    // fail the whole transaction).
    await tx.$queryRaw`SELECT "id" FROM "Category" WHERE "id" = ${categoryId} FOR UPDATE`;
    const latest = await tx.categoryVersion.findFirst({
      where: { categoryId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const snapshot = await tx.category.findUnique({ where: { id: categoryId }, select: VERSION_SELECT });
    if (!snapshot) return;
    await tx.categoryVersion.create({
      data: {
        categoryId,
        version: (latest?.version ?? 0) + 1,
        action,
        actorUserId,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        ...(changed && Object.keys(changed).length ? { changed: changed as Prisma.InputJsonValue } : {}),
      },
    });
  }

  async create(authorization: string | undefined, input: CreateCategoryDto) {
    const actor = await this.adminContext(authorization);
    const nameEn = input.nameEn.trim();
    const parentId = input.parentId?.trim() || null;
    const categories = await this.allRows();
    let level = 1;
    if (parentId) {
      const parent = categories.find((category) => category.id === parentId);
      if (!parent) throw new ConflictException("Choose a valid parent category.");
      if (parent.archivedAt) throw new ConflictException("Restore the parent category before adding children to it.");
      level = this.levelOf(categories, parentId) + 1;
      if (level > MAX_DEPTH) throw new ConflictException("ANAN supports Mother Category → Category → Subcategory only. A subcategory cannot have children.");
    }
    const slug = slugify(input.slug?.trim() || nameEn);
    if (!slug) throw new ConflictException("Enter a name that can produce a URL slug.");
    await this.assertUniqueName(nameEn, parentId);
    await this.assertUniqueSlug(slug);
    const maxSort = categories.filter((category) => category.parentId === parentId).reduce((max, category) => Math.max(max, category.sortOrder), -1);

    const category = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const created = await tx.category.create({
        data: {
          parentId,
          nameEn,
          nameBn: input.nameBn?.trim() || null,
          slug,
          descriptionEn: input.descriptionEn?.trim() || null,
          descriptionBn: input.descriptionBn?.trim() || null,
          imageUrl: input.imageUrl?.trim() || null,
          icon: input.icon?.trim() || null,
          seoTitle: input.seoTitle?.trim() || null,
          seoDescription: input.seoDescription?.trim() || null,
          sortOrder: input.sortOrder ?? maxSort + 1,
          isActive: input.isActive ?? true,
        },
        select: { id: true, nameEn: true, slug: true, parentId: true },
      });
      await this.writeAudit(tx, actor.userId, "CREATED", `Created ${level === 1 ? "mother category" : level === 2 ? "category" : "subcategory"} “${nameEn}”.`, created.id, { parentId, slug });
      await this.addVersion(tx, actor.userId, created.id, "CREATED");
      return created;
    });
    return { category, message: `${category.nameEn} created.` };
  }

  async update(authorization: string | undefined, id: string, input: UpdateCategoryDto) {
    const actor = await this.adminContext(authorization);
    const existing = await this.findCategory(id);
    const categories = await this.allRows();
    const nameEn = input.nameEn?.trim() ?? existing.nameEn;
    const currentLevel = this.levelOf(categories, id);
    let parentId = existing.parentId;
    if (input.parentId !== undefined) parentId = input.parentId?.trim() || null;
    if (parentId === id) throw new ConflictException("A category cannot be its own parent.");
    if (parentId) {
      const parent = categories.find((category) => category.id === parentId);
      if (!parent) throw new ConflictException("Choose a valid parent category.");
      if (parent.archivedAt) throw new ConflictException("Restore the parent category before moving categories under it.");
      const subtree = [id, ...this.descendants(categories, id)];
      if (subtree.includes(parentId)) throw new ConflictException("This move would create a circular category relationship.");
      const nextLevel = this.levelOf(categories, parentId) + 1;
      const height = Math.max(...subtree.map((nodeId) => this.levelOf(categories, nodeId) - currentLevel + 1));
      if (nextLevel + height - 1 > MAX_DEPTH) {
        throw new ConflictException("This move would push subcategories past the third level. Move or restructure its children first.");
      }
    }
    if (parentId !== existing.parentId) await this.assertUniqueName(nameEn, parentId, id);
    if (input.nameEn !== undefined) await this.assertUniqueName(nameEn, parentId, id);
    const slug = input.slug !== undefined ? slugify(input.slug) : existing.slug;
    if (!slug) throw new ConflictException("The URL slug cannot be empty.");
    if (slug !== existing.slug) await this.assertUniqueSlug(slug, id);
    if (existing.archivedAt && input.isActive === true) throw new ConflictException("Restore this archived category before activating it.");

    const descendants = this.descendants(categories, id);
    const beforeSnapshot = await this.prisma.category.findUnique({ where: { id }, select: VERSION_SELECT });
    const category = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      if (slug !== existing.slug) {
        await tx.categoryRedirect.updateMany({ where: { toSlug: existing.slug }, data: { toSlug: slug } });
        await tx.categoryRedirect.upsert({
          where: { fromSlug: existing.slug },
          update: { toSlug: slug, categoryId: id },
          create: { fromSlug: existing.slug, toSlug: slug, categoryId: id },
        });
      }
      const updated = await tx.category.update({
        where: { id },
        data: {
          ...(input.parentId !== undefined ? { parentId } : {}),
          ...(input.nameEn !== undefined ? { nameEn } : {}),
          ...(input.nameBn !== undefined ? { nameBn: input.nameBn.trim() || null } : {}),
          ...(input.slug !== undefined ? { slug } : {}),
          ...(input.descriptionEn !== undefined ? { descriptionEn: input.descriptionEn.trim() || null } : {}),
          ...(input.descriptionBn !== undefined ? { descriptionBn: input.descriptionBn.trim() || null } : {}),
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl.trim() || null } : {}),
          ...(input.icon !== undefined ? { icon: input.icon.trim() || null } : {}),
          ...(input.seoTitle !== undefined ? { seoTitle: input.seoTitle.trim() || null } : {}),
          ...(input.seoDescription !== undefined ? { seoDescription: input.seoDescription.trim() || null } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        select: { id: true, nameEn: true, slug: true, parentId: true, isActive: true },
      });
      // Deactivating a parent hides its subtree from shoppers; activating a
      // parent does not silently reactivate children an Admin switched off.
      if (input.isActive === false && descendants.length) {
        await tx.category.updateMany({ where: { id: { in: descendants } }, data: { isActive: false } });
      }
      const changes: Record<string, unknown> = {};
      if (existing.nameEn !== nameEn) changes.name = [existing.nameEn, nameEn];
      if (existing.slug !== slug) changes.slug = [existing.slug, slug];
      if (existing.parentId !== parentId) changes.parentId = [existing.parentId, parentId];
      if (existing.isActive !== (input.isActive ?? existing.isActive)) changes.isActive = [existing.isActive, input.isActive];
      await this.writeAudit(
        tx,
        actor.userId,
        "UPDATED",
        `Updated “${nameEn}”${changes.slug ? ` and redirected the old URL /categories/${existing.slug}` : ""}.`,
        id,
        changes,
      );
      const diff = snapshotDiff(beforeSnapshot, await tx.category.findUnique({ where: { id }, select: VERSION_SELECT }));
      const diffKeys = Object.keys(diff);
      const action = diffKeys.length === 1 && diffKeys[0] === "isActive" ? (updated.isActive ? "ACTIVATED" : "DEACTIVATED") : "UPDATED";
      await this.addVersion(tx, actor.userId, id, action, diff);
      if (input.isActive === false && descendants.length) {
        for (const descendantId of descendants) {
          await this.addVersion(tx, actor.userId, descendantId, "DEACTIVATED");
        }
      }
      return updated;
    });
    return { category, message: `${category.nameEn} saved.` };
  }

  async setActive(authorization: string | undefined, id: string, isActive: boolean) {
    return this.update(authorization, id, { isActive });
  }

  async archive(authorization: string | undefined, id: string) {
    const actor = await this.adminContext(authorization);
    const category = await this.findCategory(id);
    if (category.archivedAt) throw new ConflictException("This category is already archived.");
    const categories = await this.allRows();
    const ids = [id, ...this.descendants(categories, id)];
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      await tx.category.updateMany({
        where: { id: { in: ids }, archivedAt: null },
        data: { archivedAt: now, isActive: false },
      });
      await this.writeAudit(tx, actor.userId, "ARCHIVED", `Archived “${category.nameEn}” and ${ids.length - 1} descendant${ids.length === 2 ? "" : "s"}.`, id);
      for (const affectedId of ids) {
        await this.addVersion(tx, actor.userId, affectedId, "ARCHIVED");
      }
    });
    return { message: `${category.nameEn} archived. Its products are hidden until it is restored.` };
  }

  async restore(authorization: string | undefined, id: string) {
    const actor = await this.adminContext(authorization);
    const category = await this.prisma.category.findUnique({
      where: { id },
      select: { id: true, nameEn: true, archivedAt: true },
    });
    if (!category) throw new NotFoundException("Category not found.");
    if (!category.archivedAt) throw new ConflictException("This category is not archived.");
    const archivedAt = category.archivedAt;
    const categories = await this.allRows();
    const affectedIds = categories
      .filter((row) => row.id === id || (row.archivedAt ? row.archivedAt.getTime() === archivedAt.getTime() : false))
      .map((row) => row.id);
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const restored = await tx.category.updateMany({
        where: { OR: [{ id }, { archivedAt }] },
        data: { archivedAt: null, isActive: true },
      });
      await this.writeAudit(tx, actor.userId, "RESTORED", `Restored “${category.nameEn}” and ${restored.count - 1} descendant${restored.count === 2 ? "" : "s"}.`, id);
      for (const affectedId of affectedIds) {
        await this.addVersion(tx, actor.userId, affectedId, "RESTORED");
      }
    });
    return { message: `${category.nameEn} restored and active.` };
  }

  async bulk(authorization: string | undefined, input: BulkCategoryActionDto) {
    const actor = await this.adminContext(authorization);
    const ids = [...new Set((input.ids ?? []).map((value) => value.trim()).filter(Boolean))];
    if (!ids.length) throw new ConflictException("Select at least one category.");
    const categories = await this.allRows();
    const byId = new Map(categories.map((category) => [category.id, category]));
    for (const id of ids) {
      if (!byId.has(id)) throw new NotFoundException("One of the selected categories no longer exists.");
    }

    const affected = new Set<string>(ids);
    if (input.action === "deactivate" || input.action === "archive") {
      for (const id of ids) {
        for (const descendant of this.descendants(categories, id)) affected.add(descendant);
      }
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      if (input.action === "activate") {
        await tx.category.updateMany({
          where: { id: { in: ids }, archivedAt: null },
          data: { isActive: true },
        });
      } else if (input.action === "deactivate") {
        await tx.category.updateMany({
          where: { id: { in: [...affected] } },
          data: { isActive: false },
        });
      } else {
        await tx.category.updateMany({
          where: { id: { in: [...affected] }, archivedAt: null },
          data: { archivedAt: now, isActive: false },
        });
      }
      await this.writeAudit(
        tx,
        actor.userId,
        `BULK_${input.action.toUpperCase()}`,
        `Bulk ${input.action}d ${ids.length} categor${ids.length === 1 ? "y" : "ies"}${affected.size !== ids.length ? ` (${affected.size} including descendants)` : ""}.`,
        null,
        { action: input.action, ids, affected: [...affected] },
      );
      for (const affectedId of affected) {
        await this.addVersion(tx, actor.userId, affectedId, `BULK_${input.action.toUpperCase()}`);
      }
    });

    return { message: `Bulk ${input.action} complete for ${ids.length} categor${ids.length === 1 ? "y" : "ies"}.` };
  }

  /**
   * Impact preview: shows what would be affected by deactivating, archiving or
   * deleting a category. Counts are computed from the current database state,
   * not estimated.
   */
  async impact(authorization: string | undefined, id: string) {
    await this.adminContext(authorization);
    const category = await this.findCategory(id);
    const categories = await this.allRows();
    const descendants = this.descendants(categories, id);
    const allAffected = [id, ...descendants];

    const productCounts = await this.prisma.product.groupBy({
      by: ["categoryId"],
      where: { categoryId: { in: allAffected } },
      _count: { _all: true },
    });
    const directProducts = productCounts.find((row) => row.categoryId === id)?._count._all ?? 0;
    const descendantProducts = productCounts
      .filter((row) => row.categoryId !== id)
      .reduce((sum, row) => sum + row._count._all, 0);
    const totalProducts = directProducts + descendantProducts;

    const directChildren = categories.filter((row) => row.parentId === id).length;
    const totalDescendants = descendants.length;

    const attributeCount = await this.prisma.categoryAttribute.count({
      where: { categoryId: { in: allAffected } },
    });

    const hasProducts = totalProducts > 0;
    const hasChildren = totalDescendants > 0;
    const canDelete = !hasProducts && !hasChildren;

    const level = this.levelOf(categories, id);
    const levelLabel = level === 1 ? "mother category" : level === 2 ? "category" : "subcategory";

    const summary = [
      `“${category.nameEn}” is a ${levelLabel}.`,
      totalProducts > 0
        ? `Deactivating or archiving it will hide ${totalProducts} product${totalProducts === 1 ? "" : "s"} (${directProducts} directly attached, ${descendantProducts} in descendants).`
        : "No products are attached to it or its descendants.",
      totalDescendants > 0
        ? `${totalDescendants} child categor${totalDescendants === 1 ? "y" : "ies"} will also be affected.`
        : "It has no child categories.",
      attributeCount > 0 ? `${attributeCount} attribute${attributeCount === 1 ? "" : "s"} will be removed.` : "",
      canDelete
        ? "This category can be safely deleted."
        : "This category cannot be deleted until its products and children are moved or removed.",
    ]
      .filter(Boolean)
      .join(" ");

    return {
      category: { id: category.id, nameEn: category.nameEn, slug: category.slug, level },
      impact: {
        directProducts,
        descendantProducts,
        totalProducts,
        directChildren,
        totalDescendants,
        attributeCount,
        hasProducts,
        hasChildren,
        canDelete,
      },
      summary,
    };
  }

  /**
   * Bulk reorder: `ids` gives the new order for the selected categories.
   * Within each parent group the selected ids follow the given order and the
   * remaining ids keep their current relative order.
   */
  async reorder(authorization: string | undefined, input: ReorderCategoryDto) {
    const actor = await this.adminContext(authorization);
    const ids = [...new Set((input.ids ?? []).map((value) => value.trim()).filter(Boolean))];
    if (!ids.length) throw new ConflictException("Select at least one category to reorder.");
    if (ids.length > 500) throw new ConflictException("Select at most 500 categories to reorder.");
    const categories = await this.allRows();
    const byId = new Map(categories.map((category) => [category.id, category]));
    for (const id of ids) {
      if (!byId.has(id)) throw new NotFoundException("One of the selected categories no longer exists.");
    }
    const position = new Map(ids.map((id, index) => [id, index]));
    const groups = new Map<string | null, string[]>();
    for (const category of categories) {
      const bucket = groups.get(category.parentId) ?? [];
      bucket.push(category.id);
      groups.set(category.parentId, bucket);
    }
    const beforeOrder = new Map(categories.map((category) => [category.id, category.sortOrder]));
    const updates: Array<{ id: string; sortOrder: number }> = [];
    for (const bucket of groups.values()) {
      const ordered = bucket.filter((id) => position.has(id)).concat(bucket.filter((id) => !position.has(id)));
      ordered.forEach((id, index) => updates.push({ id, sortOrder: index }));
    }
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      for (const update of updates) {
        await tx.category.update({ where: { id: update.id }, data: { sortOrder: update.sortOrder } });
        if (position.has(update.id) && beforeOrder.get(update.id) !== update.sortOrder) {
          await this.addVersion(tx, actor.userId, update.id, "REORDERED", {
            sortOrder: { from: beforeOrder.get(update.id), to: update.sortOrder },
          });
        }
      }
      await this.writeAudit(tx, actor.userId, "REORDERED", `Reordered ${ids.length} categor${ids.length === 1 ? "y" : "ies"} by sort order.`, null, { ids });
    });
    return { message: `Reorder complete for ${ids.length} categor${ids.length === 1 ? "y" : "ies"}.` };
  }

  async move(authorization: string | undefined, id: string, direction: "UP" | "DOWN") {
    const actor = await this.adminContext(authorization);
    const category = await this.findCategory(id);
    const siblings = await this.prisma.category.findMany({
      where: { parentId: category.parentId },
      orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }],
      select: { id: true, nameEn: true, sortOrder: true },
    });
    const index = siblings.findIndex((row) => row.id === id);
    const target = direction === "UP" ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= siblings.length) {
      throw new ConflictException(direction === "UP" ? "This category is already first." : "This category is already last.");
    }
    const previousOrder = new Map(siblings.map((row) => [row.id, row.sortOrder]));
    [siblings[index], siblings[target]] = [siblings[target], siblings[index]];
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      for (const [position, sibling] of siblings.entries()) {
        await tx.category.update({ where: { id: sibling.id }, data: { sortOrder: position } });
        if (previousOrder.get(sibling.id) !== position) {
          await this.addVersion(tx, actor.userId, sibling.id, "REORDERED", {
            sortOrder: { from: previousOrder.get(sibling.id), to: position },
          });
        }
      }
      await this.writeAudit(tx, actor.userId, "REORDERED", `Moved “${category.nameEn}” ${direction.toLowerCase()}.`, id);
    });
    return { message: `${category.nameEn} moved ${direction.toLowerCase()}.` };
  }

  async versions(authorization: string | undefined, id: string) {
    await this.adminContext(authorization);
    await this.findCategory(id);
    const versions = await this.prisma.categoryVersion.findMany({
      where: { categoryId: id },
      orderBy: { version: "desc" },
      select: {
        id: true,
        version: true,
        action: true,
        changed: true,
        snapshot: true,
        createdAt: true,
        actor: { select: { id: true, email: true } },
      },
    });
    return { versions };
  }

  async restoreVersion(authorization: string | undefined, id: string, versionNumber: number) {
    const actor = await this.adminContext(authorization);
    if (!Number.isInteger(versionNumber) || versionNumber < 1) {
      throw new ConflictException("Choose a valid version to restore.");
    }
    const version = await this.prisma.categoryVersion.findFirst({
      where: { categoryId: id, version: versionNumber },
      select: { version: true, snapshot: true },
    });
    if (!version) throw new NotFoundException("Category version not found.");
    const existing = await this.findCategory(id);
    const raw = version.snapshot as unknown as (CategorySnapshot & { archivedAt: Date | string | null }) | null;
    if (!raw || typeof raw !== "object" || typeof raw.nameEn !== "string") {
      throw new ConflictException("This version cannot be restored.");
    }
    const nameEn = raw.nameEn.trim();
    if (nameEn.length < 2 || nameEn.length > 80) throw new ConflictException("This version has no valid category name.");
    const limitText = (value: unknown, max: number) => {
      if (value === null || value === undefined) return null;
      if (typeof value !== "string") throw new ConflictException("This version contains an invalid value.");
      const trimmed = value.trim();
      if (trimmed.length > max) throw new ConflictException("This version contains a value that is too long.");
      return trimmed || null;
    };
    const nameBn = limitText(raw.nameBn, 80);
    const descriptionEn = limitText(raw.descriptionEn, 2000);
    const descriptionBn = limitText(raw.descriptionBn, 2000);
    const imageUrl = limitText(raw.imageUrl, 2000);
    const bannerUrl = limitText(raw.bannerUrl, 2000);
    const icon = limitText(raw.icon, 500);
    const seoTitle = limitText(raw.seoTitle, 200);
    const seoDescription = limitText(raw.seoDescription, 320);
    const restoredArchivedAt = raw.archivedAt ? new Date(raw.archivedAt) : null;
    if (restoredArchivedAt && Number.isNaN(restoredArchivedAt.getTime())) {
      throw new ConflictException("This version has an invalid archive date.");
    }
    // Archived categories are always hidden. Never restore an active archived row.
    const restoredActive = restoredArchivedAt ? false : raw.isActive !== false;
    const restoredSortOrder = Number.isInteger(raw.sortOrder) && raw.sortOrder >= 0 ? raw.sortOrder : 0;
    const categories = await this.allRows();
    const parentId = typeof raw.parentId === "string" && raw.parentId.trim() ? raw.parentId.trim() : null;
    if (parentId === id) throw new ConflictException("A category cannot be its own parent.");
    if (parentId) {
      const parent = categories.find((category) => category.id === parentId);
      if (!parent) throw new ConflictException("The parent category in this version no longer exists.");
      if (parent.archivedAt) throw new ConflictException("Restore the parent category before moving categories under it.");
      const subtree = [id, ...this.descendants(categories, id)];
      if (subtree.includes(parentId)) throw new ConflictException("This restore would create a circular category relationship.");
      const currentLevel = this.levelOf(categories, id);
      const nextLevel = this.levelOf(categories, parentId) + 1;
      const height = Math.max(...subtree.map((nodeId) => this.levelOf(categories, nodeId) - currentLevel + 1));
      if (nextLevel + height - 1 > MAX_DEPTH) {
        throw new ConflictException("This restore would push subcategories past the third level.");
      }
    }
    const slug = slugify(raw.slug || nameEn);
    if (!slug) throw new ConflictException("This version has no valid URL slug.");
    await this.assertUniqueName(nameEn, parentId, id);
    if (slug !== existing.slug) await this.assertUniqueSlug(slug, id);
    const beforeSnapshot = await this.prisma.category.findUnique({ where: { id }, select: VERSION_SELECT });

    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      if (slug !== existing.slug) {
        await tx.categoryRedirect.updateMany({ where: { toSlug: existing.slug }, data: { toSlug: slug } });
        await tx.categoryRedirect.upsert({
          where: { fromSlug: existing.slug },
          update: { toSlug: slug, categoryId: id },
          create: { fromSlug: existing.slug, toSlug: slug, categoryId: id },
        });
      }
      await tx.category.update({
        where: { id },
        data: {
          nameEn,
          nameBn,
          slug,
          descriptionEn,
          descriptionBn,
          imageUrl,
          bannerUrl,
          icon,
          seoTitle,
          seoDescription,
          isActive: restoredActive,
          archivedAt: restoredArchivedAt,
          parentId,
          sortOrder: restoredSortOrder,
        },
      });
      // Mirror the normal update/archive rules: hiding or archiving a parent
      // hides its subtree so no child stays visible under a hidden parent.
      const descendants = this.descendants(categories, id);
      let affectedDescendants: string[] = [];
      if (restoredArchivedAt && descendants.length) {
        await tx.category.updateMany({
          where: { id: { in: descendants } },
          data: { archivedAt: restoredArchivedAt, isActive: false },
        });
        affectedDescendants = descendants;
      } else if (!restoredActive && descendants.length) {
        await tx.category.updateMany({ where: { id: { in: descendants } }, data: { isActive: false } });
        affectedDescendants = descendants;
      }
      const diff = snapshotDiff(beforeSnapshot, await tx.category.findUnique({ where: { id }, select: VERSION_SELECT }));
      await this.writeAudit(tx, actor.userId, "VERSION_RESTORED", `Restored “${nameEn}” to version V${versionNumber}.`, id, diff);
      await this.addVersion(tx, actor.userId, id, "RESTORED", diff);
      for (const descendantId of affectedDescendants) {
        await this.addVersion(tx, actor.userId, descendantId, restoredArchivedAt ? "ARCHIVED" : "DEACTIVATED");
      }
    });
    return { message: `${nameEn} restored to version V${versionNumber}.` };
  }

  async remove(authorization: string | undefined, id: string) {
    const actor = await this.adminContext(authorization);
    const category = await this.prisma.category.findUnique({
      where: { id },
      select: {
        id: true,
        nameEn: true,
        slug: true,
        _count: { select: { children: true, products: true } },
      },
    });
    if (!category) throw new NotFoundException("Category not found.");
    if (category._count.children > 0) {
      throw new ConflictException("This category has child categories. Move or delete them first, or archive this category.");
    }
    if (category._count.products > 0) {
      throw new ConflictException(
        `${category._count.products} product${category._count.products === 1 ? " is" : "s are"} attached to this category. Move the products first, or archive the category instead of deleting it.`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      await tx.categoryAuditLog.create({
        data: {
          categoryId: null,
          actorUserId: actor.userId,
          action: "DELETED",
          summary: `Deleted “${category.nameEn}” (/categories/${category.slug}).`,
          changes: { slug: category.slug },
        },
      });
      await tx.categoryRedirect.deleteMany({ where: { OR: [{ categoryId: id }, { toSlug: category.slug }] } });
      await tx.category.delete({ where: { id } });
    });
    return { message: `${category.nameEn} deleted.` };
  }

  async createAttribute(authorization: string | undefined, categoryId: string, input: CreateCategoryAttributeDto) {
    const actor = await this.adminContext(authorization);
    const category = await this.findCategory(categoryId);
    const labelEn = input.labelEn.trim();
    const key = slugify(input.key?.trim() || labelEn);
    if (!key) throw new ConflictException("Enter a label that can produce an attribute key.");
    const options = (input.options ?? []).map((option, index) => ({
      value: option.value.trim(),
      labelEn: option.labelEn?.trim() || option.value.trim(),
      labelBn: option.labelBn?.trim() || null,
      sortOrder: index,
    }));
    if (options.some((option) => !option.value)) throw new ConflictException("Every attribute option needs a value.");
    if (new Set(options.map((option) => option.value.toLowerCase())).size !== options.length) {
      throw new ConflictException("Attribute options must be unique.");
    }
    const clash = await this.prisma.categoryAttribute.findUnique({
      where: { categoryId_key: { categoryId, key } },
      select: { id: true },
    });
    if (clash) throw new ConflictException("An attribute with this key already exists on this category.");
    const attribute = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      const created = await tx.categoryAttribute.create({
        data: {
          categoryId,
          key,
          labelEn,
          labelBn: input.labelBn?.trim() || null,
          type: input.type,
          isRequired: input.isRequired ?? false,
          isFilterable: input.isFilterable ?? false,
          isVisible: input.isVisible ?? true,
          isActive: input.isActive ?? true,
          sortOrder: input.sortOrder ?? 0,
          options: options.length ? { create: options } : undefined,
        },
        select: { id: true, key: true, labelEn: true, type: true },
      });
      await this.writeAudit(tx, actor.userId, "ATTRIBUTE_CREATED", `Added attribute “${labelEn}” to “${category.nameEn}”.`, categoryId, { key, type: input.type });
      return created;
    });
    return { attribute, message: `${attribute.labelEn} added to ${category.nameEn}.` };
  }

  async updateAttribute(authorization: string | undefined, attributeId: string, input: UpdateCategoryAttributeDto) {
    const actor = await this.adminContext(authorization);
    const existing = await this.prisma.categoryAttribute.findUnique({
      where: { id: attributeId },
      select: { id: true, categoryId: true, labelEn: true, type: true, category: { select: { nameEn: true } } },
    });
    if (!existing) throw new NotFoundException("Category attribute not found.");
    const options = input.options?.map((option, index) => ({
      value: option.value.trim(),
      labelEn: option.labelEn?.trim() || option.value.trim(),
      labelBn: option.labelBn?.trim() || null,
      sortOrder: index,
    }));
    if (options?.some((option) => !option.value)) throw new ConflictException("Every attribute option needs a value.");
    if (options && new Set(options.map((option) => option.value.toLowerCase())).size !== options.length) {
      throw new ConflictException("Attribute options must be unique.");
    }
    const attribute = await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      if (options) {
        await tx.categoryAttributeOption.deleteMany({ where: { attributeId } });
        if (options.length) await tx.categoryAttributeOption.createMany({ data: options.map((option) => ({ attributeId, ...option })) });
      }
      const saved = await tx.categoryAttribute.update({
        where: { id: attributeId },
        data: {
          ...(input.labelEn !== undefined ? { labelEn: input.labelEn.trim() } : {}),
          ...(input.labelBn !== undefined ? { labelBn: input.labelBn.trim() || null } : {}),
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.isRequired !== undefined ? { isRequired: input.isRequired } : {}),
          ...(input.isFilterable !== undefined ? { isFilterable: input.isFilterable } : {}),
          ...(input.isVisible !== undefined ? { isVisible: input.isVisible } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
        select: { id: true, labelEn: true },
      });
      await this.writeAudit(
        tx,
        actor.userId,
        "ATTRIBUTE_UPDATED",
        `Updated attribute “${saved.labelEn}” on “${existing.category.nameEn}”.`,
        existing.categoryId,
      );
      return saved;
    });
    return { attribute, message: `${attribute.labelEn} saved.` };
  }

  async removeAttribute(authorization: string | undefined, attributeId: string) {
    const actor = await this.adminContext(authorization);
    const attribute = await this.prisma.categoryAttribute.findUnique({
      where: { id: attributeId },
      select: { id: true, labelEn: true, categoryId: true, category: { select: { nameEn: true } } },
    });
    if (!attribute) throw new NotFoundException("Category attribute not found.");
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.CATALOG_MANAGE);
      await tx.categoryAttribute.delete({ where: { id: attributeId } });
      await this.writeAudit(
        tx,
        actor.userId,
        "ATTRIBUTE_DELETED",
        `Removed attribute “${attribute.labelEn}” from “${attribute.category.nameEn}”.`,
        attribute.categoryId,
      );
    });
    return { message: `${attribute.labelEn} removed.` };
  }
}
