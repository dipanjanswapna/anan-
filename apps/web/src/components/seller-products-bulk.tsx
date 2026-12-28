"use client";

import { useRef, useState } from "react";
import { Download, FileSpreadsheet, LoaderCircle, Upload } from "lucide-react";
import { toast } from "@/components/toast";

/**
 * Bulk CSV panel for Seller Centre products (KI-095): export own products,
 * download a template, import a CSV as private DRAFTs. The server enforces
 * the bounds (100 rows / 256 KB), ownership and draft-only creation; this
 * panel only sends the file text and shows the per-row result honestly.
 */

type RowResult = {
  row: number;
  ok: boolean;
  nameEn?: string;
  productCode?: string | null;
  status?: string;
  errors: string[];
  warnings: string[];
  duplicateWarning?: { message: string } | null;
};
type ImportResult = { created: number; failed: number; results: RowResult[]; message: string };

const TEMPLATE =
  "nameEn,nameBn,brand,categorySlug,pricePaisa,compareAtPricePaisa,costPricePaisa,stockOnHand,shortDescriptionEn,descriptionEn,tags,searchKeywords,weightGrams,warehouse,manufacturer,countryOfOrigin,warrantyDays,returnDays\r\n" +
  "Example Cotton Panjabi,,Example Brand,REPLACE-WITH-SUBCATEGORY-SLUG-FROM-AN-EXPORT,129900,159900,80000,12,Short description,Long description,eid; cotton,panjabi cotton,450,,Example Maker,Bangladesh,,7\r\n";

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  if (response.status === 401) {
    window.location.assign("/seller/login");
    throw new Error("Please sign in as a seller.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

export function SellerProductsBulk({ onImported }: { onImported: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "export" | "import">("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);

  async function exportCsv() {
    setBusy("export");
    setError("");
    try {
      const data = await api("/api/seller/products/export");
      download(data.filename || "anan-products.csv", data.csv || "");
      toast(data.message || "Export ready");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Export failed.");
    } finally {
      setBusy("");
    }
  }

  async function importFile(file: File) {
    setBusy("import");
    setError("");
    setResult(null);
    try {
      if (file.size > 262_144) throw new Error("That file is over 256 KB. Import at most 100 products at a time.");
      const csv = await file.text();
      const data = (await api("/api/seller/products/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csv }),
      })) as ImportResult;
      setResult(data);
      toast(data.message);
      if (data.created > 0) onImported();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Import failed.");
    } finally {
      setBusy("");
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <section aria-label="Bulk import and export" className="mt-6 rounded-[4px] border border-[#E7EDF3] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#282C3F]">
            <FileSpreadsheet size={16} aria-hidden className="text-[#2F8A5B]" /> Bulk CSV import &amp; export
          </h2>
          <p className="mt-1 max-w-2xl text-[11.5px] leading-5 text-[#5C6875]">
            Export your products to a spreadsheet, or import up to 100 products at a time (256 KB max). Prices are integer
            paisa (৳500 = 50000). Imported rows become private <strong>drafts</strong> in your store only — nothing is
            submitted or published. Add pictures to each draft, then submit it for Admin review. Use a subcategory{" "}
            <code>categorySlug</code> from an export. Variants, pictures and category attributes are added per product in
            Product Studio, not by CSV.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void exportCsv()}
            disabled={busy !== ""}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] hover:border-brand-300 disabled:opacity-50"
          >
            {busy === "export" ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Download size={13} aria-hidden />} Export CSV
          </button>
          <button
            onClick={() => download("anan-products-template.csv", TEMPLATE)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] hover:border-brand-300"
          >
            <Download size={13} aria-hidden /> Template
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy !== ""}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F8A5B] px-3 py-2 text-xs font-bold text-white hover:bg-[#277A50] disabled:opacity-50"
          >
            {busy === "import" ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Upload size={13} aria-hidden />} Import CSV as drafts
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            aria-label="Choose a product CSV file to import as drafts"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importFile(file);
            }}
          />
        </div>
      </div>

      {error && <p role="alert" className="mt-4 rounded-[4px] bg-red-50 p-3 text-xs text-red-700">{error}</p>}

      {result && (
        <div className="mt-4" aria-live="polite">
          <p className="text-xs font-bold text-[#282C3F]">
            {result.created} draft{result.created === 1 ? "" : "s"} created, {result.failed} row{result.failed === 1 ? "" : "s"} failed.
          </p>
          <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto text-[11.5px] leading-5">
            {result.results.map((row) => (
              <li key={row.row} className={`rounded-[4px] p-2.5 ${row.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
                Row {row.row}
                {row.nameEn ? ` — ${row.nameEn}` : ""}:{" "}
                {row.ok ? `draft created${row.productCode ? ` (code ${row.productCode})` : ""}.` : row.errors.join(" ")}
                {row.duplicateWarning ? ` ${row.duplicateWarning.message}` : ""}
                {row.warnings.length ? <span className="block text-[#7A5A00]">{row.warnings.join(" ")}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
