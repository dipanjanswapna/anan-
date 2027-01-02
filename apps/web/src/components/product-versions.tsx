"use client";

import { useCallback, useEffect, useState } from "react";
import { confirmAction } from "@/components/confirm-dialog";
import { History, RotateCcw } from "lucide-react";
import { formatDateTime, prettyStatus } from "@/lib/format";

export type ProductVersionRow = {
  id: string;
  version: number;
  action: string;
  actorRole: string;
  changed: Record<string, { from: unknown; to: unknown }> | null;
  createdAt: string;
  actor: { id: string; email: string } | null;
};

const fieldLabels: Record<string, string> = {
  nameEn: "name",
  nameBn: "Bangla name",
  categoryId: "category",
  brand: "brand",
  shortDescriptionEn: "short description",
  shortDescriptionBn: "Bangla short description",
  descriptionEn: "description",
  descriptionBn: "Bangla description",
  tags: "tags",
  searchKeywords: "search keywords",
  productType: "product type",
  visibility: "visibility",
  pricePaisa: "price",
  compareAtPricePaisa: "compare-at price",
  costPricePaisa: "cost price",
  stockOnHand: "stock",
  weightGrams: "weight",
  lengthMm: "length",
  widthMm: "width",
  heightMm: "height",
  shippingClass: "shipping class",
  manufacturer: "manufacturer",
  countryOfOrigin: "country of origin",
  warrantyDays: "warranty",
  returnDays: "return days",
  returnEligible: "return eligibility",
  videoUrl: "video",
  seoTitle: "SEO title",
  seoDescription: "SEO description",
  attributes: "specifications",
  sizeChart: "size chart",
  variants: "variants",
  attributeValues: "category attributes",
  status: "status",
};

function changedLabel(row: ProductVersionRow) {
  const keys = Object.keys(row.changed ?? {});
  if (!keys.length) return "";
  return keys.map((key) => fieldLabels[key] ?? key).join(", ");
}

/**
 * Saved versions of one listing with a restore action. Works for the Seller
 * Centre (`/api/seller/products`) and the Admin editor (`/api/admin/products`).
 * The parent reloads the product after a restore.
 */
export function ProductVersions({
  productId,
  basePath,
  refreshKey = 0,
  onRestored,
}: {
  productId: string;
  basePath: string;
  refreshKey?: number;
  onRestored: (product: unknown, message: string, version: number) => void;
}) {
  const [versions, setVersions] = useState<ProductVersionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyVersion, setBusyVersion] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(`${basePath}/${encodeURIComponent(productId)}/versions`, { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Could not load saved versions.");
    setVersions((payload.versions ?? []) as ProductVersionRow[]);
  }, [basePath, productId]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    load()
      .catch((reason) => { if (alive) setError(reason instanceof Error ? reason.message : "Could not load saved versions."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [load, refreshKey]);

  async function restore(version: number) {
    if (!(await confirmAction({ title: `Restore version V${version}?`, message: "The current details will be replaced.", confirmLabel: "Restore version" }))) return;
    setBusyVersion(version);
    setError("");
    try {
      const response = await fetch(`${basePath}/${encodeURIComponent(productId)}/versions/${version}/restore`, { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not restore this version.");
      onRestored(payload.product, payload.message || `Restored to version V${version}.`, version);
      await load().catch(() => undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not restore this version.");
    } finally {
      setBusyVersion(null);
    }
  }

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#282C3F]"><History size={14} aria-hidden /> Saved versions</h2>
        <span className="text-[10px] font-bold text-[#5F636E]">{versions.length}</span>
      </div>
      <p className="mt-1 text-[11px] leading-5 text-[#535766]">Each save keeps a snapshot of the listing details. Restore an older version to bring its details back.</p>
      {error && <p role="alert" className="mt-3 rounded-[4px] bg-rose-50 p-2.5 text-[11px] leading-5 text-rose-700">{error}</p>}
      {loading ? (
        <p className="mt-3 text-[11px] text-[#5F636E]">Loading versions…</p>
      ) : versions.length ? (
        <ol className="mt-3 space-y-3">
          {versions.slice(0, 20).map((row) => (
            <li key={row.id} className="border-l-2 border-[#EAEAEC] pl-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#282C3F]">V{row.version} · {prettyStatus(row.action)}</p>
                  <p className="mt-0.5 text-[10px] text-[#5F636E]">
                    {formatDateTime(row.createdAt)} · {row.actor?.email || prettyStatus(row.actorRole)}
                  </p>
                  {changedLabel(row) && <p className="mt-0.5 break-words text-[10.5px] leading-4 text-[#535766]">Changed: {changedLabel(row)}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => void restore(row.version)}
                  disabled={busyVersion !== null}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2 py-1 text-[10px] font-bold text-[#535766] hover:border-brand-300 hover:text-brand-700 disabled:opacity-40"
                >
                  <RotateCcw size={11} aria-hidden /> {busyVersion === row.version ? "Restoring…" : "Restore"}
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-[11px] text-[#535766]">No saved versions yet.</p>
      )}
      <p className="mt-3 text-[10px] leading-4 text-[#5F636E]">Restoring brings back the listing details, not stock or pictures. A live listing goes back to Admin review after a seller restore.</p>
    </section>
  );
}
