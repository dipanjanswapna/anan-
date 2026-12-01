import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import {
  CreateCategoryAttributeDto,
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
  constructor(private readonly prisma: PrismaService) {}

  private async adminContext(authorization?: string) {
    const match = authorization?.match(/^Bearer\s+([A-Za-z0-9_-]{40,})$/i);
    if (!match) throw new UnauthorizedException("An administrator session is required.");
    const tokenHash = createHash("sha256").update(match[1]).digest("hex");
    const session = await this.prisma.customerSession.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true, role: { in: ["ADMIN", "STAFF"] } },
      },
      select: { id: true, userId: true, user: { select: { role: true } } },
    });
    if (!session) throw new UnauthorizedException("An active administrator session is required.");
    if (session.user.role !== "ADMIN") {
      const permission = await this.prisma.adminPermission.findUnique({
        where: { userId_permission: { userId: session.userId, permission: CATALOG_PERMISSION } },
        select: { id: true },
      });
      if (!permission) throw new ForbiddenException("You do not have permission to manage catalogue categories.");
    }
    await this.prisma.customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { lastUsedAt: new Date() } });
    return { userId: session.userId };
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
    const category = await this.prisma.$transaction(async (tx) => {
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
      await tx.category.updateMany({
        where: { id: { in: ids }, archivedAt: null },
        data: { archivedAt: now, isActive: false },
      });
      await this.writeAudit(tx, actor.userId, "ARCHIVED", `Archived “${category.nameEn}” and ${ids.length - 1} descendant${ids.length === 2 ? "" : "s"}.`, id);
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
    await this.prisma.$transaction(async (tx) => {
      const restored = await tx.category.updateMany({
        where: { OR: [{ id }, { archivedAt }] },
        data: { archivedAt: null, isActive: true },
      });
      await this.writeAudit(tx, actor.userId, "RESTORED", `Restored “${category.nameEn}” and ${restored.count - 1} descendant${restored.count === 2 ? "" : "s"}.`, id);
    });
    return { message: `${category.nameEn} restored and active.` };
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
    [siblings[index], siblings[target]] = [siblings[target], siblings[index]];
    await this.prisma.$transaction(async (tx) => {
      for (const [position, sibling] of siblings.entries()) {
        await tx.category.update({ where: { id: sibling.id }, data: { sortOrder: position } });
      }
      await this.writeAudit(tx, actor.userId, "REORDERED", `Moved “${category.nameEn}” ${direction.toLowerCase()}.`, id);
    });
    return { message: `${category.nameEn} moved ${direction.toLowerCase()}.` };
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
