import { getCategoryTree } from "@/lib/category-tree";
import { SiteHeaderShell } from "@/components/site-header-shell";
import { getCmsNavigation } from "@/lib/cms";

/**
 * Storefront header (server component).
 *
 * The category navigation is read from the API catalogue tree so the shop's
 * mother → category → subcategory structure stays in one place. If the API is
 * unreachable the shell falls back to a static list and the shop keeps working.
 */
export async function SiteHeader() {
  const [categories, navigation] = await Promise.all([getCategoryTree(), getCmsNavigation()]);
  const headerLinks = (navigation?.header ?? []).map((item) => ({
    id: item.id,
    labelEn: item.labelEn,
    href: item.href,
    openInNewTab: item.openInNewTab,
  }));
  return <SiteHeaderShell categories={categories} headerLinks={headerLinks} />;
}
