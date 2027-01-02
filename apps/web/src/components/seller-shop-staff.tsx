"use client";
import { useCallback, useEffect, useState } from "react";
import { normalizeApiError, focusFirstFieldError } from "@/lib/api-error";
type Staff = { id: string; name: string | null; email: string | null; phone: string | null; rolePreset: string; status: string; lastLoginAt: string | null };
type Preset = { key: string; labelBn: string; labelEn: string };
const ROLE_BN: Record<string, string> = { MANAGER: "ম্যানেজার", ORDER: "অর্ডার কর্মী", PRODUCT: "পণ্য কর্মী", CHAT: "চ্যাট কর্মী", FINANCE: "হিসাব কর্মী", CUSTOM: "কাস্টম" };
export function SellerShopStaff() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [form, setForm] = useState({ email: "", phone: "", rolePreset: "ORDER" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const res = await fetch("/api/seller/shop/staff", { cache: "no-store" }).catch(() => null);
    if (res?.ok) { const p = await res.json().catch(() => ({})); setStaff(p.staff ?? []); setPresets(p.presets ?? []); }
    else if (res) setMessage(normalizeApiError(res.status, await res.json().catch(() => ({}))).message);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function invite() {
    const errs: Record<string, string> = {};
    if (!form.email.trim() && !form.phone.trim()) errs.email = "ইমেইল বা মোবাইল লিখুন।";
    setErrors(errs);
    if (Object.keys(errs).length) { focusFirstFieldError([{ field: "email", message: errs.email }], "staff-"); return; }
    setBusy(true);
    const res = await fetch("/api/seller/shop/staff/invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
    const payload = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMessage(normalizeApiError(res.status, payload).message); return; }
    setMessage(`${payload.messageBn} কোড: ${payload.inviteToken}`);
    setForm({ email: "", phone: "", rolePreset: "ORDER" });
    await load();
  }
  async function setStatus(id: string, status: string) {
    await fetch(`/api/seller/shop/staff/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
    await load();
  }
  const field = (bad?: string) => `h-10 w-full rounded-lg border bg-white px-3 text-sm outline-none ${bad ? "border-red-500 ring-2 ring-red-100" : "border-[#E4E4E9]"}`;
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-[#282C3F]">আমার দোকান → কর্মচারী</h2>
        <p className="mt-1 text-xs leading-5 text-[#535766]">
          ম্যানেজার সব পারবেন, শুধু পেআউট/ব্যাংক/দোকান মুছে ফেলা/মালিকানা বদল ছাড়া। অর্ডার কর্মী শুধু অর্ডার, পণ্য কর্মী শুধু পণ্য,
          চ্যাট কর্মী শুধু চ্যাট, হিসাব কর্মী শুধু হিসাব দেখতে পারবেন। কর্মচারী অন্য দোকান, commission বা payout অ্যাকাউন্ট বদলাতে পারবেন না।
          বাতিল করলে সঙ্গে সঙ্গে সেশন বন্ধ হয়ে যাবে।
        </p>
      </div>
      <section className="rounded-xl border border-[#EAEAEC] bg-white p-4">
        <h3 className="text-sm font-extrabold text-[#282C3F]">কর্মচারী আমন্ত্রণ</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-bold text-[#535766]">ইমেইল<input id="staff-email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} aria-invalid={Boolean(errors.email)} className={field(errors.email)} />
            {errors.email ? <span className="mt-1 block text-[11px] font-semibold text-red-600">{errors.email}</span> : null}</label>
          <label className="text-xs font-bold text-[#535766]">মোবাইল<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={field()} /></label>
          <label className="text-xs font-bold text-[#535766]">ভূমিকা
            <select value={form.rolePreset} onChange={(e) => setForm({ ...form, rolePreset: e.target.value })} className={field()}>
              {(presets.length ? presets : Object.entries(ROLE_BN).map(([key, labelBn]) => ({ key, labelBn, labelEn: key }))).map((p) => (
                <option key={p.key} value={p.key}>{p.labelBn} ({p.labelEn})</option>
              ))}
            </select></label>
        </div>
        <button type="button" disabled={busy} onClick={() => void invite()} className="mt-3 h-10 rounded-lg bg-brand-600 px-5 text-xs font-extrabold text-white disabled:opacity-50">আমন্ত্রণ পাঠান</button>
        {message ? <p className="mt-3 break-all rounded-lg bg-[#FAFAFB] px-3 py-2 text-xs font-semibold text-[#535766]">{message}</p> : null}
      </section>
      <section className="rounded-xl border border-[#EAEAEC] bg-white p-4">
        <h3 className="text-sm font-extrabold text-[#282C3F]">কর্মচারীর তালিকা</h3>
        {staff.length === 0 ? <p className="mt-2 text-sm text-[#535766]">এখনো কোনো কর্মচারী নেই।</p> : null}
        <div className="mt-2 space-y-2">
          {staff.map((s) => (
            <article key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EAEAEC] px-3 py-2">
              <div className="text-xs">
                <p className="text-sm font-extrabold text-[#282C3F]">{s.name ?? s.email ?? s.phone ?? "কর্মচারী"} · {ROLE_BN[s.rolePreset] ?? s.rolePreset}</p>
                <p className="text-[#94969F]">{s.status}{s.lastLoginAt ? ` · শেষ লগইন ${new Date(s.lastLoginAt).toLocaleString("bn-BD")}` : ""}</p>
              </div>
              <div className="flex gap-1.5">
                {s.status === "ACTIVE" ? <button type="button" onClick={() => void setStatus(s.id, "SUSPENDED")} className="h-8 rounded-lg border border-amber-300 px-3 text-[11px] font-bold text-amber-800">বিরতি</button> : null}
                {s.status !== "ACTIVE" ? <button type="button" onClick={() => void setStatus(s.id, "ACTIVE")} className="h-8 rounded-lg border border-emerald-300 px-3 text-[11px] font-bold text-emerald-800">চালু</button> : null}
                {s.status !== "REVOKED" ? <button type="button" onClick={() => void setStatus(s.id, "REVOKED")} className="h-8 rounded-lg border border-red-300 px-3 text-[11px] font-bold text-red-700">বাতিল</button> : null}
              </div>
            </article>
          ))}
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead><tr className="text-[#94969F]"><th className="py-1 pr-2">ভূমিকা</th><th className="pr-2">অর্ডার</th><th className="pr-2">পণ্য</th><th className="pr-2">চ্যাট</th><th className="pr-2">হিসাব</th><th>পেআউট</th></tr></thead>
            <tbody className="font-semibold text-[#535766]">
              <tr><td className="py-1 pr-2">ম্যানেজার</td><td>✓</td><td>✓</td><td>✓</td><td>দেখা</td><td>✗ মালিক</td></tr>
              <tr><td className="py-1 pr-2">অর্ডার কর্মী</td><td>✓</td><td>✗</td><td>দেখা</td><td>✗</td><td>✗</td></tr>
              <tr><td className="py-1 pr-2">পণ্য কর্মী</td><td>✗</td><td>✓</td><td>✗</td><td>✗</td><td>✗</td></tr>
              <tr><td className="py-1 pr-2">চ্যাট কর্মী</td><td>দেখা</td><td>✗</td><td>✓</td><td>✗</td><td>✗</td></tr>
              <tr><td className="py-1 pr-2">হিসাব কর্মী</td><td>✗</td><td>✗</td><td>✗</td><td>দেখা</td><td>✗</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
