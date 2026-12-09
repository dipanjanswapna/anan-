/**
 * Catalogue hierarchy helpers (server-side).
 *
 * The API returns the active category tree flattened in depth-first order with
 * `parentId` and a 1-based `level`; these helpers rebuild the shape navigation,
 * breadcrumbs and filter lists need. Three levels are expected:
 * mother category → category → subcategory (Fashion → Men → Punjabi), with
 * products allowed on any level.
 */

export type CatalogCategory = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  level: number;
  /** Approved products in this node plus every descendant node. */
  productCount: number;
  /** Approved products attached directly to this node. */
  ownProductCount: number;
  descriptionEn?: string | null;
  descriptionBn?: string | null;
  imageUrl?: string | null;
  icon?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
};

export type CategoryNode = CatalogCategory & { children: CategoryNode[] };

const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export async function getCategoryTree(): Promise<CatalogCategory[]> {
  try {
    // A short window keeps the shop close to the admin panel; a saved category
    // change also clears this cache at once (see the admin categories route).
    const response = await fetch(`${apiUrl}/catalog/categories`, { next: { revalidate: 60 } });
    if (!response.ok) return [];
    return (await response.json()) as CatalogCategory[];
  } catch {
    return [];
  }
}

export function buildCategoryTree(categories: CatalogCategory[]): CategoryNode[] {
  const nodes = new Map<string, CategoryNode>(
    categories.map((category) => [category.id, { ...category, children: [] }]),
  );
  const roots: CategoryNode[] = [];
  for (const category of categories) {
    const node = nodes.get(category.id);
    if (!node) continue;
    const parent = category.parentId ? nodes.get(category.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

/** Root → … → category chain used by breadcrumbs. */
export function categoryBreadcrumb(categories: CatalogCategory[], slug: string): CatalogCategory[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const target = categories.find((category) => category.slug === slug);
  if (!target) return [];
  const chain: CatalogCategory[] = [target];
  let parentId = target.parentId;
  while (parentId) {
    const parent = byId.get(parentId);
    if (!parent) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
}

/** Direct children of a slug, or the mother categories when slug is null. */
export function childCategories(categories: CatalogCategory[], slug: string | null): CatalogCategory[] {
  if (!slug) return categories.filter((category) => category.parentId === null);
  const parent = categories.find((category) => category.slug === slug);
  if (!parent) return [];
  return categories.filter((category) => category.parentId === parent.id);
}

/** Indented label for flat pickers such as the seller product form. */
export function categoryLabel(category: CatalogCategory): string {
  return `${"— ".repeat(Math.max(0, category.level - 1))}${category.nameEn}`;
}
