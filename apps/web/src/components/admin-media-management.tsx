"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { confirmAction } from "@/components/confirm-dialog";
import Image from "next/image";
import { FileText, Upload } from "lucide-react";

type Asset = {
  id: string;
  fileName: string;
  url: string;
  contentType: string;
  sizeBytes: number;
  altText?: string | null;
  status: "ACTIVE" | "ARCHIVED" | "DELETED";
  createdAt: string;
  usages?: Array<{ entityType: string; entityId: string; field: string }>;
};

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || "Request failed.");
  return payload;
}

export function AdminMediaManagement() {
  const [status, setStatus] = useState<"ACTIVE" | "ARCHIVED">("ACTIVE");
  const [assets, setAssets] = useState<Asset[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Asset | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const data = (await api(`/api/media/assets?status=${status}&search=${encodeURIComponent(search)}&limit=100`)) as Asset[];
      setAssets(Array.isArray(data) ? data : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to load media.");
    }
  }, [status, search]);

  useEffect(() => { void load(); }, [load]);

  async function uploadFile(file: File) {
    setUploading(true); setError(""); setMessage("");
    try {
      const url = `/api/media/assets/upload?fileName=${encodeURIComponent(file.name)}&altText=${encodeURIComponent(file.name)}`;
      const response = await fetch(url, {
        method: "POST",
        body: file,
        headers: { "content-type": file.type || "application/octet-stream" },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Upload failed.");
      setMessage(`Uploaded ${file.name}.`);
      if (status !== "ACTIVE") setStatus("ACTIVE");
      else await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function archive(id: string) {
    setBusy(id); setError(""); setMessage("");
    try {
      await api(`/api/media/assets/${id}/archive`, { method: "PATCH" });
      setMessage("Archived.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Archive failed.");
    } finally { setBusy(""); }
  }

  async function restore(id: string) {
    setBusy(id); setError(""); setMessage("");
    try {
      await api(`/api/media/assets/${id}/restore`, { method: "PATCH" });
      setMessage("Restored.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Restore failed.");
    } finally { setBusy(""); }
  }

  async function permanentDelete(id: string) {
    if (!(await confirmAction({ title: "Permanently delete this file?", message: "This cannot be undone.", confirmLabel: "Delete file", danger: true, typeToConfirm: "DELETE" }))) return;
    setBusy(id); setError(""); setMessage("");
    try {
      await api(`/api/media/assets/${id}`, { method: "DELETE" });
      setMessage("Permanently deleted.");
      setSelected(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Delete failed.");
    } finally { setBusy(""); }
  }

  async function showUsage(asset: Asset) {
    try {
      const data = (await api(`/api/media/assets/${asset.id}/usage`)) as { usages: Asset["usages"] };
      setSelected({ ...asset, usages: data.usages });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Failed to load usage.");
    }
  }

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="text-[20px] font-bold text-[#282C3F]">Media management</h1>
        <p className="mt-1 text-[12px] text-[#5F636E]">Upload any file format (images, video, audio, PDF, Office, ZIP, text and more, up to 10 MB) and manage them: archive, restore, permanent delete and usage.</p>

        {error ? <section className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</section> : null}
        {message ? <section className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</section> : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setStatus("ACTIVE")} className={`rounded-[4px] px-3 py-1.5 text-[12px] font-bold ${status === "ACTIVE" ? "bg-[#D61C4E] text-white" : "border border-[#EAEAEC] text-[#282C3F]"}`}>All images</button>
          <button type="button" onClick={() => setStatus("ARCHIVED")} className={`rounded-[4px] px-3 py-1.5 text-[12px] font-bold ${status === "ARCHIVED" ? "bg-[#D61C4E] text-white" : "border border-[#EAEAEC] text-[#282C3F]"}`}>Archived</button>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search file name" className="ml-auto h-9 w-44 rounded-[4px] border border-[#EAEAEC] px-2.5 text-[12px] outline-none focus:border-[#FF3F6C]" />
          <button type="button" onClick={() => void load()} className="rounded-[4px] border border-[#EAEAEC] px-3 py-1.5 text-[12px] font-bold text-[#282C3F]">Refresh</button>
          <button type="button" disabled={uploading} onClick={() => fileInputRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#D61C4E] px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-50">
            <Upload size={13} aria-hidden /> {uploading ? "Uploading…" : "Upload file"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadFile(file);
              e.target.value = "";
            }}
          />
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {assets.map((asset) => (
            <figure key={asset.id} className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
              {asset.contentType.startsWith("image/") ? (
                <Image src={asset.url} alt={asset.altText ?? asset.fileName} width={200} height={128} className="h-32 w-full object-cover" unoptimized />
              ) : (
                <a href={asset.url} target="_blank" rel="noreferrer" className="flex h-32 w-full flex-col items-center justify-center gap-1.5 bg-[#F5F5F6] text-[#5F636E] hover:bg-[#EEEEF0]">
                  <FileText size={28} aria-hidden />
                  <span className="text-[10px] font-bold uppercase">{asset.contentType.split("/")[1] ?? "file"}</span>
                </a>
              )}
              <figcaption className="px-2 py-2">
                <span className="block truncate text-[11px] font-semibold text-[#282C3F]">{asset.fileName}</span>
                <span className="block truncate text-[10px] text-[#5F636E]">{Math.max(1, Math.round(asset.sizeBytes / 1024))} KB · {asset.contentType}</span>
                <div className="mt-2 flex flex-wrap gap-1">
                  <button type="button" onClick={() => void showUsage(asset)} className="rounded-[3px] border border-[#EAEAEC] px-2 py-1 text-[10px] font-bold text-[#282C3F]">Usage</button>
                  {status === "ACTIVE" ? (
                    <button type="button" disabled={busy === asset.id} onClick={() => void archive(asset.id)} className="rounded-[3px] border border-amber-200 px-2 py-1 text-[10px] font-bold text-amber-700 disabled:opacity-50">Archive</button>
                  ) : (
                    <button type="button" disabled={busy === asset.id} onClick={() => void restore(asset.id)} className="rounded-[3px] border border-emerald-200 px-2 py-1 text-[10px] font-bold text-emerald-700 disabled:opacity-50">Restore</button>
                  )}
                  <button type="button" disabled={busy === asset.id} onClick={() => void permanentDelete(asset.id)} className="rounded-[3px] border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 disabled:opacity-50">Delete</button>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>

        {selected && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-lg bg-white p-5">
              <h3 className="text-[14px] font-bold text-[#282C3F]">Usage: {selected.fileName}</h3>
              {selected.usages && selected.usages.length > 0 ? (
                <ul className="mt-3 space-y-1 text-[12px] text-[#535766]">
                  {selected.usages.map((u, i) => (
                    <li key={i}>{u.entityType} / {u.entityId} / {u.field}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-[12px] text-[#5F636E]">Not used anywhere.</p>
              )}
              <button type="button" onClick={() => setSelected(null)} className="mt-4 rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-[12px] font-bold text-[#282C3F]">Close</button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}