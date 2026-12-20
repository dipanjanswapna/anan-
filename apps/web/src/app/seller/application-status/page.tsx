"use client";

import { useState } from "react";

type AppStatus = { id: string; storeName: string; status: string; createdAt: string };

export default function SellerApplicationStatusPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AppStatus | null>(null);
  const [error, setError] = useState("");

  async function check(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch(`/api/seller-applications?email=${encodeURIComponent(email)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(String(data.message ?? "Not found."));
      setResult(data.application as AppStatus);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load status.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="container-shell max-w-md py-8">
      <h1 className="text-[24px] font-extrabold text-[#282C3F]">Application status</h1>
      <p className="mt-1.5 text-[12.5px] text-[#535766]">Enter the email used in your seller application.</p>
      <form onSubmit={check} className="mt-6 space-y-3">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="h-10 w-full rounded-[4px] border border-[#D4D5D9] px-3 text-[12.5px]"
        />
        <button type="submit" disabled={loading} className="h-9 rounded-[4px] bg-[#D61C4E] px-3.5 text-[11px] font-bold uppercase text-white">
          {loading ? "Checking…" : "Check status"}
        </button>
      </form>
      {error ? <p className="mt-4 text-[11.5px] font-semibold text-[#FF5722]">{error}</p> : null}
      {result ? (
        <div className="mt-6 rounded-[4px] border border-[#EAEAEC] bg-white p-4">
          <p className="text-[12px] text-[#535766]">Store: <span className="font-bold text-[#282C3F]">{result.storeName}</span></p>
          <p className="text-[12px] text-[#535766]">Status: <span className="font-bold text-[#282C3F]">{result.status}</span></p>
          <p className="text-[12px] text-[#535766]">Submitted: <span className="font-bold text-[#282C3F]">{new Date(result.createdAt).toLocaleString()}</span></p>
        </div>
      ) : null}
    </main>
  );
}