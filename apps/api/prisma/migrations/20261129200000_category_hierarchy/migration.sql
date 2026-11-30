-- Catalogue hierarchy: mother category → category → subcategory.
-- The tree itself already used parentId; a deterministic display order is added
-- so navigation menus do not reshuffle alphabetically between deploys.
ALTER TABLE "Category" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "Category_parentId_sortOrder_idx" ON "Category"("parentId", "sortOrder");
