"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, Image as ImageIcon, LoaderCircle, Play, RefreshCw, ShieldAlert, Upload } from "lucide-react";
import { formatDateTime } from "@/lib/format";

type TabKey = "health" | "product" | "bulk" | "image" | "review" | "history";

const TABS: { key: TabKey; label: string }[] = [
  { key: "health", label: "System health" },
  { key: "product", label: "Product analysis" },
  { key: "bulk", label: "Bulk import" },
  { key: "image", label: "Image tools" },
  { key: "review", label: "Review intelligence" },
  { key: "history", label: "History" },
];

const STATUSES = ["PENDING_APPROVAL", "APPROVED", "DRAFT", "CHANGES_REQUESTED", "REJECTED", "SUSPENDED", "ARCHIVED"];

const PRODUCT_TOOLS: { key: string; label: string; hint: string }[] = [
  { key: "quality", label: "Quality analyzer", hint: "Completeness, missing info, description, attributes, SEO readiness, score" },
  { key: "duplicate", label: "Duplicate detector", hint: "Similar name, images, SKU/barcode, description vs other listings" },
  { key: "price", label: "Price analyzer", hint: "Abnormal price, regular price, discount, variant consistency" },
  { key: "seo", label: "SEO analyzer", hint: "SEO title, meta description, slug, keywords, alt text, duplicates" },
  { key: "inventory", label: "Inventory anomaly", hint: "Negative stock, variant mismatch, unusual changes, low stock" },
  { key: "seller-listing", label: "Seller listing analyzer", hint: "Listing quality, rejections, missing info, compliance" },
  { key: "recommendations", label: "Recommendation analyzer", hint: "Similar and related products, category matches, tag ideas" },
];

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Something went wrong.");
  return payload;
}

function postJson(path: string, body: unknown) {
  return api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
}

function parseCsv(text: string): Record<string, unknown>[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const split = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i += 1; } else quoted = !quoted;
      } else if (ch === "," && !quoted) {
        out.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out.map((cell) => cell.trim());
  };
  const headers = split(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = split(line);
    const row: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      const value = cells[index] ?? "";
      if (["pricePaisa", "compareAtPricePaisa", "stockOnHand"].includes(header) && value !== "" && /^-?\d+$/.test(value)) {
        row[header] = Number(value);
      } else {
        row[header] = value;
      }
    });
    return row;
  });
}

function EvidenceLine({ data }: { data: any }) {
  return (
    <p className="mt-1 text-[10.5px] text-[#5F636E]">
      {data?.serviceVersion ?? "—"} · model {data?.modelVersion ?? "—"} · {data?.analyzedAt ? formatDateTime(data.analyzedAt) : "—"}
      {data?.runId ? ` · run ${String(data.runId).slice(0, 8)}` : ""}
    </p>
  );
}

function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre className="mt-2 max-h-72 overflow-auto rounded-[4px] bg-[#F5F5F6] p-2.5 text-[10.5px] leading-relaxed text-[#282C3F]">{JSON.stringify(value, null, 2)}</pre>
  );
}

export function AdminToolsConsole({ initialProductId = "" }: { initialProductId?: string }) {
  const [tab, setTab] = useState<TabKey>("health");
  const [error, setError] = useState("");
  const [health, setHealth] = useState<any | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);

  const [status, setStatus] = useState("PENDING_APPROVAL");
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<any[]>([]);
  const [productsBusy, setProductsBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(initialProductId);
  const [selectedName, setSelectedName] = useState("");

  const [toolBusy, setToolBusy] = useState("");
  const [toolResults, setToolResults] = useState<Record<string, any>>({});

  const [csvText, setCsvText] = useState("nameEn,categoryId,pricePaisa,sku\nCotton T-Shirt,,50000,SKU-1");
  const [bulkResult, setBulkResult] = useState<any | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [imageUrl, setImageUrl] = useState("");
  const [imageBase64, setImageBase64] = useState("");
  const [imageFileName, setImageFileName] = useState("");
  const [job, setJob] = useState<any | null>(null);
  const [jobBusy, setJobBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [reviewResult, setReviewResult] = useState<any | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);

  const [history, setHistory] = useState<any[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);

  const loadHealth = useCallback(async () => {
    setHealthBusy(true);
    try {
      setHealth(await api("/api/admin/tools/system-health"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load system health.");
    } finally {
      setHealthBusy(false);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setProductsBusy(true);
    try {
      const params = new URLSearchParams({ status });
      if (search.trim()) params.set("search", search.trim());
      const data = await api(`/api/admin/products?${params.toString()}`);
      setProducts(data?.products ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load products.");
    } finally {
      setProductsBusy(false);
    }
  }, [status, search]);

  const loadHistory = useCallback(async (productId?: string) => {
    setHistoryBusy(true);
    try {
      const params = new URLSearchParams({ limit: "25" });
      if (productId) params.set("productId", productId);
      const data = await api(`/api/admin/tools/history?${params.toString()}`);
      setHistory(Array.isArray(data) ? data : data?.runs ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load history.");
    } finally {
      setHistoryBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
    void loadHistory();
  }, [loadHealth, loadHistory]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (!initialProductId) return;
    void (async () => {
      try {
        const data = await api(`/api/admin/products/${initialProductId}`);
        const product = data?.product ?? data;
        if (product?.nameEn) setSelectedName(product.nameEn);
      } catch {
        /* product may not exist */
      }
    })();
  }, [initialProductId]);

  const selectedProduct = useMemo(() => products.find((p: any) => p.id === selectedId), [products, selectedId]);

  async function runTool(key: string) {
    if (!selectedId) { setError("Select a product first."); return; }
    setError("");
    setToolBusy(key);
    try {
      const body: Record<string, unknown> = { productId: selectedId };
      if (key === "price") body.priceHistory = [];
      if (key === "inventory") body.stockHistory = [];
      if (key === "seller-listing") body.sellerHistory = [];
      const data = await postJson(`/api/admin/tools/${key}`, body);
      setToolResults((current) => ({ ...current, [key]: data }));
      void loadHistory(selectedId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Tool failed.");
    } finally {
      setToolBusy("");
    }
  }

  async function runAllProductTools() {
    for (const tool of PRODUCT_TOOLS) {
      if (selectedId) await runTool(tool.key);
    }
  }

  async function runBulk() {
    setError("");
    setBulkBusy(true);
    try {
      const rows = parseCsv(csvText);
      if (rows.length === 0) throw new Error("Paste a header row and at least one data row.");
      const data = await postJson("/api/admin/tools/bulk-validate", { rows });
      setBulkResult(data);
      void loadHistory();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Validation failed.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function runReviewIntelligence() {
    setError("");
    setReviewBusy(true);
    try {
      const data = await postJson("/api/admin/tools/review-intelligence", {});
      setReviewResult(data);
      void loadHistory();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Review intelligence failed.");
    } finally {
      setReviewBusy(false);
    }
  }

  function pickImage(file: File | null) {
    setImageBase64("");
    setImageFileName("");
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { setError("Image must be 8 MB or smaller."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const index = result.indexOf(",");
      if (index >= 0) {
        setImageBase64(result.slice(index + 1));
        setImageFileName(file.name);
      }
    };
    reader.readAsDataURL(file);
  }

  async function submitImageJob(task: "inspect" | "moderate") {
    setError("");
    if (!imageUrl.trim() && !imageBase64) { setError("Give an image URL or choose a file."); return; }
    setJobBusy(true);
    setJob(null);
    try {
      const submitted = await postJson("/api/admin/tools/jobs/image", {
        task,
        imageUrl: imageUrl.trim() || undefined,
        imageBase64: imageBase64 || undefined,
        productId: selectedId || undefined,
      });
      setJob({ jobId: submitted.jobId, status: submitted.status, task });
      const jobId = submitted.jobId;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        const state = await api(`/api/admin/tools/jobs/${jobId}`);
        const current = state?.result?.job;
        if (!current) break;
        setJob({ ...current, evidence: state });
        if (current.status === "done" || current.status === "failed") {
          void loadHistory();
          break;
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Image job failed.");
    } finally {
      setJobBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">Admin tools</p>
          <h1 className="mt-1.5 text-[22px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[26px]">Product intelligence tools</h1>
          <p className="mt-1 text-[11.5px] text-[#535766]">Advisory analysis only. Tools never approve, reject or change a listing.</p>
        </div>
        <button onClick={() => { setError(""); void loadHealth(); }} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] hover:bg-[#F5F5F6]">
          <RefreshCw size={13} className={healthBusy ? "animate-spin" : ""} aria-hidden /> Refresh health
        </button>
      </header>

      {error && <p role="alert" className="flex items-center gap-2 rounded-[4px] bg-red-50 p-3 text-xs text-red-700"><ShieldAlert size={14} aria-hidden />{error}</p>}

      <div className="flex flex-wrap gap-1 rounded-[4px] border border-[#EAEAEC] bg-white p-1" role="tablist" aria-label="AI tools sections">
        {TABS.map((item) => (
          <button key={item.key} role="tab" aria-selected={tab === item.key} onClick={() => setTab(item.key)}
            className={`min-h-[30px] rounded-[4px] px-3 py-1 text-[11px] font-bold uppercase tracking-[.04em] transition ${tab === item.key ? "bg-brand-600 text-white" : "text-[#535766] hover:bg-[#F5F5F6]"}`}>
            {item.label}
          </button>
        ))}
      </div>

      {tab === "health" && (
        <section className="space-y-3 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="text-[15px] font-extrabold text-[#282C3F]">System health monitor</h2>
          {!health ? <p className="text-[12px] text-[#535766]">Loading health…</p> : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className={`rounded-full px-2.5 py-1 font-bold uppercase tracking-[.04em] ${health.status === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{health.status}</span>
                <span className="text-[#535766]">API latency {health.latencyMs} ms</span>
                <span className="text-[#535766]">Checked {health.timestamp ? formatDateTime(health.timestamp) : "—"}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {(["database", "pythonTools", "backgroundQueue"] as const).map((dep) => {
                  const item = health.dependencies?.[dep] ?? {};
                  return (
                    <div key={dep} className="rounded-[4px] border border-[#EAEAEC] p-3">
                      <p className="text-[9.5px] font-bold uppercase tracking-wider text-[#5F636E]">{dep}</p>
                      <p className={`mt-1 text-[13px] font-extrabold ${item.status === "ok" ? "text-emerald-700" : "text-amber-800"}`}>{item.status ?? "unknown"}</p>
                      {item.version && <p className="text-[10.5px] text-[#535766]">Version {item.version}</p>}
                      {item.queueDepth !== undefined && <p className="text-[10.5px] text-[#535766]">Queue depth {item.queueDepth} · failed {item.failedJobs ?? 0} · worker {item.workerAlive ? "alive" : "down"}</p>}
                      {item.error && <p className="mt-1 text-[10.5px] text-rose-700">{item.error}</p>}
                      {Array.isArray(item.recentFailures) && item.recentFailures.length > 0 && (
                        <ul className="mt-1 space-y-1">
                          {item.recentFailures.map((f: any, i: number) => <li key={i} className="text-[10.5px] text-amber-800">{f.task}: {f.error}</li>)}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
              <div>
                <h3 className="text-[12px] font-extrabold text-[#282C3F]">Tool performance (last {health.performance?.windowHours ?? 24} h)</h3>
                {health.performance?.error ? <p className="mt-1 text-[11.5px] text-amber-800">{health.performance.error}</p> : (
                  <>
                    <p className="text-[11px] text-[#535766]">Failures {health.performance?.failureCount ?? 0} · image processing failures {health.performance?.imageProcessingFailures ?? 0}</p>
                    {Object.keys(health.performance?.tools ?? {}).length === 0 ? <p className="mt-1 text-[11.5px] text-[#535766]">No tool runs in this window.</p> : (
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full text-left text-[11px]">
                          <thead className="text-[9.5px] uppercase tracking-wider text-[#5F636E]">
                            <tr><th className="py-1 pr-3">Tool</th><th className="py-1 pr-3">Runs</th><th className="py-1 pr-3">Failures</th><th className="py-1">Avg latency</th></tr>
                          </thead>
                          <tbody>
                            {Object.entries(health.performance?.tools ?? {}).map(([tool, stat]: any) => (
                              <tr key={tool} className="border-t border-[#EAEAEC] text-[#282C3F]">
                                <td className="py-1 pr-3 font-semibold">{tool}</td><td className="py-1 pr-3">{stat.runs}</td><td className="py-1 pr-3">{stat.failures}</td><td className="py-1">{stat.avgLatencyMs !== null ? `${stat.avgLatencyMs} ms` : "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {tab === "product" && (
        <section className="space-y-3 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="text-[15px] font-extrabold text-[#282C3F]">Product analysis</h2>
          <div className="grid gap-2 sm:grid-cols-[150px_1fr_auto]">
            <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Product status filter"
              className="min-h-[34px] rounded-[4px] border border-[#EAEAEC] bg-white px-2 text-[11.5px] text-[#282C3F]">
              {STATUSES.map((value) => <option key={value} value={value}>{value.replace(/_/g, " ")}</option>)}
            </select>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, code or SKU" aria-label="Search products"
              className="min-h-[34px] rounded-[4px] border border-[#EAEAEC] px-2.5 text-[11.5px] text-[#282C3F]" />
            <button onClick={() => void loadProducts()} className="min-h-[34px] rounded-[4px] border border-[#EAEAEC] px-3 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] hover:bg-[#F5F5F6]">Load</button>
          </div>
          {productsBusy ? <p className="text-[11.5px] text-[#535766]"><LoaderCircle size={13} className="mr-1 inline animate-spin" aria-hidden />Loading products…</p> : (
            <select value={selectedId} onChange={(event) => { setSelectedId(event.target.value); setToolResults({}); setError(""); }} aria-label="Select product"
              className="min-h-[34px] w-full rounded-[4px] border border-[#EAEAEC] bg-white px-2.5 text-[11.5px] text-[#282C3F]">
              <option value="">— Select a product ({products.length} shown) —</option>
              {products.map((product: any) => (
                <option key={product.id} value={product.id}>{product.nameEn} · {product.productCode} · {product.status}</option>
              ))}
            </select>
          )}
          <p className="text-[11px] text-[#535766]">
            {selectedId ? <>Selected: <span className="font-semibold text-[#282C3F]">{selectedProduct?.nameEn ?? selectedName ?? selectedId}</span></> : "Choose a product to run the analyzers."}
            {selectedId && <Link href={`/admin/products/${selectedId}/review`} className="ml-2 font-bold uppercase tracking-[.04em] text-[#C21847]">Open review workspace</Link>}
          </p>
          <div className="flex flex-wrap gap-2">
            {PRODUCT_TOOLS.map((tool) => (
              <button key={tool.key} disabled={!selectedId || toolBusy !== ""} onClick={() => void runTool(tool.key)} title={tool.hint}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-50">
                {toolBusy === tool.key ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Play size={13} aria-hidden />}{tool.label}
              </button>
            ))}
            <button disabled={!selectedId || toolBusy !== ""} onClick={() => void runAllProductTools()} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] disabled:opacity-50">Run all</button>
          </div>
          {Object.entries(toolResults).length > 0 && (
            <div className="grid gap-3 lg:grid-cols-2">
              {Object.entries(toolResults).map(([key, data]) => (
                <article key={key} className="rounded-[4px] border border-[#EAEAEC] p-3">
                  <h3 className="text-[12px] font-extrabold text-[#282C3F]">{PRODUCT_TOOLS.find((item) => item.key === key)?.label ?? key}</h3>
                  <EvidenceLine data={data} />
                  {key === "quality" && <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">Score {data?.result?.quality?.score}/100 · {(data?.result?.risks ?? []).length} risk flag(s)</p>}
                  {key === "duplicate" && <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">{(data?.result?.matches ?? []).length} possible duplicate(s)</p>}
                  {key === "price" && <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">{(data?.result?.findings ?? []).length} finding(s)</p>}
                  {key === "seo" && <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">{(data?.result?.findings ?? []).length} finding(s)</p>}
                  {key === "inventory" && <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">{(data?.result?.inventory?.findings ?? []).length} finding(s)</p>}
                  {key === "seller-listing" && <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">Listing quality {data?.result?.sellerListing?.listingQuality} · score {data?.result?.sellerListing?.qualityScore}/100</p>}
                  {key === "recommendations" && <p className="mt-1 text-[12.5px] font-bold text-[#282C3F]">{(data?.result?.recommendations?.similarProducts ?? []).length} similar · {(data?.result?.recommendations?.suggestedTags ?? []).length} tag idea(s)</p>}
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[10.5px] font-bold uppercase tracking-[.04em] text-[#535766]">Evidence and details</summary>
                    <JsonBlock value={data?.result ?? data} />
                  </details>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "bulk" && (
        <section className="space-y-3 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="text-[15px] font-extrabold text-[#282C3F]">Bulk product import validator</h2>
          <p className="text-[11.5px] text-[#535766]">Paste CSV with a header row: <code>nameEn, categoryId, pricePaisa, sku</code>. Rows are checked against the live category list, SKU/name duplicates and price rules.</p>
          <textarea value={csvText} onChange={(event) => setCsvText(event.target.value)} rows={8} aria-label="CSV data"
            className="w-full rounded-[4px] border border-[#EAEAEC] p-2.5 font-mono text-[11px] text-[#282C3F]" />
          <button disabled={bulkBusy} onClick={() => void runBulk()} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-50">
            {bulkBusy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Upload size={13} aria-hidden />}Validate rows
          </button>
          {bulkResult && (
            <div className="rounded-[4px] border border-[#EAEAEC] p-3">
              <p className="text-[12.5px] font-bold text-[#282C3F]">{bulkResult?.result?.totalRows ?? 0} row(s) · {bulkResult?.result?.errorCount ?? 0} error(s)</p>
              <EvidenceLine data={bulkResult} />
              {(bulkResult?.result?.errors ?? []).length > 0 && (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-[9.5px] uppercase tracking-wider text-[#5F636E]"><tr><th className="py-1 pr-3">Row</th><th className="py-1 pr-3">Field</th><th className="py-1">Issue</th></tr></thead>
                    <tbody>
                      {(bulkResult.result.errors ?? []).map((item: any, index: number) => (
                        <tr key={index} className="border-t border-[#EAEAEC] text-[#282C3F]"><td className="py-1 pr-3">{item.row}</td><td className="py-1 pr-3 font-semibold">{item.field}</td><td className="py-1 text-amber-800">{item.issue}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {tab === "image" && (
        <section className="space-y-3 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="text-[15px] font-extrabold text-[#282C3F]">Image inspector and AI moderator</h2>
          <p className="text-[11.5px] text-[#535766]">Jobs run on the background worker, so this page does not freeze. Moderation is advisory and needs a vision API key on the tool service.</p>
          <input value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} placeholder="https://… image URL" aria-label="Image URL"
            className="min-h-[34px] w-full rounded-[4px] border border-[#EAEAEC] px-2.5 text-[11.5px] text-[#282C3F]" />
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept="image/*" onChange={(event) => pickImage(event.target.files?.[0] ?? null)} className="hidden" />
            <button onClick={() => fileRef.current?.click()} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] hover:bg-[#F5F5F6]">
              <ImageIcon size={13} aria-hidden />{imageFileName || "Choose image file"}
            </button>
            <button disabled={jobBusy} onClick={() => void submitImageJob("inspect")} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-50">Inspect image</button>
            <button disabled={jobBusy} onClick={() => void submitImageJob("moderate")} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] disabled:opacity-50">AI moderation</button>
          </div>
          {jobBusy && !job && <p className="text-[11.5px] text-[#535766]"><LoaderCircle size={13} className="mr-1 inline animate-spin" aria-hidden />Submitting job…</p>}
          {job && (
            <div className="rounded-[4px] border border-[#EAEAEC] p-3">
              <p className="flex items-center gap-2 text-[12.5px] font-bold text-[#282C3F]">
                {job.status === "failed" ? <AlertTriangle size={14} className="text-amber-700" aria-hidden /> : <Activity size={14} className="text-brand-600" aria-hidden />}
                Job {job.jobId ?? ""} · {job.task} · {job.status}
              </p>
              {job.error && <p className="mt-1 text-[11.5px] text-rose-700">{job.error}</p>}
              {job.status === "done" && job.result?.result && (
                <>
                  <p className="mt-1 text-[11.5px] text-[#282C3F]">
                    {job.task === "moderate"
                      ? `Safe: ${job.result.result.moderation?.safe ? "yes" : "no"} · issues: ${(job.result.result.moderation?.issues ?? []).join(", ") || "none"}`
                      : `${job.result.result.width}×${job.result.result.height} · blur: ${job.result.result.blurScore} · ${(job.result.result.findings ?? []).length} finding(s)`}
                  </p>
                  <EvidenceLine data={job.result} />
                  <details className="mt-2"><summary className="cursor-pointer text-[10.5px] font-bold uppercase tracking-[.04em] text-[#535766]">Evidence and details</summary><JsonBlock value={job.result.result} /></details>
                </>
              )}
              {job.evidence && <EvidenceLine data={job.evidence} />}
            </div>
          )}
        </section>
      )}

      {tab === "review" && (
        <section className="space-y-3 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <h2 className="text-[15px] font-extrabold text-[#282C3F]">Review intelligence</h2>
          <p className="text-[11.5px] text-[#535766]">Queue analytics, common rejection reasons, reviewer workload and approval time from live listings.</p>
          <button disabled={reviewBusy} onClick={() => void runReviewIntelligence()} className="inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[.06em] text-white disabled:opacity-50">
            {reviewBusy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Play size={13} aria-hidden />}Run analysis
          </button>
          {reviewResult?.result?.reviewIntelligence && (
            <div className="space-y-2 rounded-[4px] border border-[#EAEAEC] p-3">
              <p className="text-[12.5px] font-bold text-[#282C3F]">{reviewResult.result.reviewIntelligence.total} listing(s) · pending {reviewResult.result.reviewIntelligence.pendingReviewCount} · average approval {reviewResult.result.reviewIntelligence.avgApprovalTimeHours ?? "—"} h</p>
              <EvidenceLine data={reviewResult} />
              {(reviewResult.result.reviewIntelligence.alerts ?? []).length > 0 && (
                <ul className="space-y-1">{(reviewResult.result.reviewIntelligence.alerts ?? []).map((alert: string, index: number) => <li key={index} className="text-[11px] text-amber-800">{alert}</li>)}</ul>
              )}
              <details><summary className="cursor-pointer text-[10.5px] font-bold uppercase tracking-[.04em] text-[#535766]">Full breakdown</summary><JsonBlock value={reviewResult.result.reviewIntelligence} /></details>
            </div>
          )}
        </section>
      )}

      {tab === "history" && (
        <section className="space-y-3 rounded-[4px] border border-[#EAEAEC] bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-extrabold text-[#282C3F]">Recent tool runs</h2>
            <button onClick={() => void loadHistory(selectedId || undefined)} className="inline-flex min-h-[30px] items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] px-3 text-[10.5px] font-bold uppercase tracking-[.06em] text-[#282C3F] hover:bg-[#F5F5F6]"><RefreshCw size={12} className={historyBusy ? "animate-spin" : ""} aria-hidden />Refresh</button>
          </div>
          <p className="text-[11px] text-[#535766]">Each run is saved with its evidence (service/model version, analysis time, latency). Results are advisory only.</p>
          {history.length === 0 ? <p className="text-[11.5px] text-[#535766]">{historyBusy ? "Loading…" : "No tool runs saved yet."}</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="text-[9.5px] uppercase tracking-wider text-[#5F636E]"><tr><th className="py-1 pr-3">Tool</th><th className="py-1 pr-3">Status</th><th className="py-1 pr-3">Product</th><th className="py-1 pr-3">Time</th><th className="py-1 pr-3">Latency</th><th className="py-1">Evidence</th></tr></thead>
                <tbody>
                  {history.map((run: any) => (
                    <tr key={run.id} className="border-t border-[#EAEAEC] align-top text-[#282C3F]">
                      <td className="py-1.5 pr-3 font-semibold">{run.tool}</td>
                      <td className="py-1.5 pr-3"><span className={run.status === "SUCCESS" ? "text-emerald-700" : run.status === "QUEUED" ? "text-[#535766]" : "text-rose-700"}>{run.status}</span></td>
                      <td className="py-1.5 pr-3">{run.productId ? <Link href={`/admin/products/${run.productId}/review`} className="text-[#C21847]">{run.productId.slice(0, 8)}</Link> : "—"}</td>
                      <td className="py-1.5 pr-3">{formatDateTime(run.createdAt)}</td>
                      <td className="py-1.5 pr-3">{run.latencyMs !== null && run.latencyMs !== undefined ? `${run.latencyMs} ms` : "—"}</td>
                      <td className="py-1.5">{run.error ? <span className="text-rose-700">{run.error}</span> : `${run.serviceVersion ?? "—"} / ${run.modelVersion ?? "—"}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
