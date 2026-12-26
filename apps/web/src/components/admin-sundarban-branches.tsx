"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "@/components/toast";

type Branch = { id: string; name: string; district: string; thana: string | null; address: string; phone: string | null; branchType: string; active: boolean };

const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4";
const field = "h-10 w-full rounded-lg border border-[#EAEAEC] bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100";

export function AdminSundarbanBranches() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", district: "", thana: "", address: "", phone: "", branchType: "BRANCH" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/delivery/sundarban/branches", { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Branches could not load.");
      setBranches(Array.isArray(payload) ? payload : Array.isArray(payload.branches) ? payload.branches : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Branches could not load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createBranch(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create");
    try {
      const response = await fetch("/api/admin/delivery/sundarban/branches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Branch could not be created.");
      toast("Branch created.");
      setForm({ name: "", district: "", thana: "", address: "", phone: "", branchType: "BRANCH" });
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Branch could not be created.", "error");
    } finally {
      setBusy("");
    }
  }

  async function toggleActive(branch: Branch) {
    setBusy(`toggle-${branch.id}`);
    try {
      const response = await fetch(`/api/admin/delivery/sundarban/branches/${branch.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: !branch.active }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Branch update failed.");
      toast("Branch updated.");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Branch update failed.", "error");
    } finally {
      setBusy("");
    }
  }

  if (loading) {
    return <div className="p-6"><p className="flex items-center gap-2 text-sm text-[#535766]"><LoaderCircle size={15} className="animate-spin" /> Loading branches…</p></div>;
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[.16em] text-brand-600">Admin</p>
        <h1 className="mt-1 text-[22px] font-black text-[#282C3F]">Sundarban branch directory</h1>
      </header>

      {error ? <div className={card}><p className="text-sm text-red-600">{error}</p></div> : null}

      <form onSubmit={createBranch} className={card}>
        <h2 className="text-sm font-bold text-[#282C3F]">Add branch / agency</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name" className={field} required />
          <input value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} placeholder="District" className={field} required />
          <input value={form.thana} onChange={(e) => setForm({ ...form, thana: e.target.value })} placeholder="Thana" className={field} />
          <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address" className={field} required />
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone" className={field} />
          <select value={form.branchType} onChange={(e) => setForm({ ...form, branchType: e.target.value })} className={field}>
            <option value="BRANCH">Branch</option>
            <option value="AGENCY">Agency</option>
          </select>
        </div>
        <button disabled={busy === "create"} className="mt-3 rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
          {busy === "create" ? "Saving…" : "Add branch"}
        </button>
      </form>

      <div className="space-y-3">
        {branches.map((branch) => (
          <div key={branch.id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-[#282C3F]">{branch.name} <span className="text-xs text-[#535766]">({branch.branchType})</span></p>
                <p className="text-xs text-[#535766]">{branch.district}{branch.thana ? ` · ${branch.thana}` : ""} · {branch.address}</p>
              </div>
              <button disabled={busy === `toggle-${branch.id}`} onClick={() => void toggleActive(branch)} className="rounded-lg border border-[#EAEAEC] px-3 py-1.5 text-xs font-bold text-[#282C3F]">
                {branch.active ? "Deactivate" : "Activate"}
              </button>
            </div>
          </div>
        ))}
        {branches.length === 0 ? <div className={card}><p className="text-sm text-[#535766]">No branches yet.</p></div> : null}
      </div>
    </div>
  );
}
