"use client";
import { useEffect, useState } from "react";

type Incident = {
  id: string;
  incidentKey: string;
  category: string;
  severity: string;
  status: string;
  title: string;
  errorCode: string | null;
  sanitizedMessage: string | null;
  recoveryState: string;
  attemptCount: number;
  escalationRequired: boolean;
  createdAt: string;
  lastOccurrenceAt: string;
};

export function AdminIncidents() {
  const [items, setItems] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const response = await fetch("/api/admin/incidents", { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/login?next=/admin/incidents");
      return;
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Unable to load incidents.");
    setItems(data.incidents || []);
  }

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Unable to load incidents.")).finally(() => setLoading(false));
  }, []);

  async function action(id: string, verb: "escalate" | "recover" | "resolve" | "close") {
    setBusy(id + verb);
    setError("");
    try {
      const response = await fetch(`/api/admin/incidents/${id}/${verb}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note: `${verb} from admin console` }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to update incident.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update incident.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#C21847]">ANAN Admin Console</p>
          <h1 className="mt-1.5 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Incidents</h1>
          <p className="mt-1 text-sm text-[#535766]">Failure investigations, recovery state, and escalation.</p>
        </div>
        <button
          onClick={() => {
            setLoading(true);
            void load().catch((e) => setError(e instanceof Error ? e.message : "Refresh failed.")).finally(() => setLoading(false));
          }}
          className="inline-flex items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-xs font-bold text-[#535766]"
        >
          Refresh
        </button>
      </header>
      {error && <p role="alert" className="mt-5 rounded-[4px] bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? (
        <p className="py-20 text-center text-sm text-[#535766]">Loading incidents…</p>
      ) : !items.length ? (
        <div className="mt-7 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white p-12 text-center">
          <p className="font-bold text-[#282C3F]">No incidents recorded</p>
          <p className="mt-1 text-sm text-[#535766]">Failures that need operator attention will appear here.</p>
        </div>
      ) : (
        <div className="mt-7 space-y-3">
          {items.map((item) => (
            <article key={item.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-extrabold text-[#282C3F]">{item.title}</h2>
                    <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-bold text-[#535766]">{item.severity}</span>
                    <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-bold text-[#535766]">{item.status}</span>
                    {item.escalationRequired && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">ESCALATED</span>}
                  </div>
                  <p className="mt-2 text-sm leading-6 text-[#535766]">{item.sanitizedMessage || "No sanitized message recorded."}</p>
                  <p className="mt-2 text-[11px] text-[#5F636E]">
                    {item.category} · {item.recoveryState} · attempts {item.attemptCount} · last seen {new Date(item.lastOccurrenceAt).toLocaleString("en-BD")}
                  </p>
                  {item.errorCode && <p className="mt-1 text-[11px] text-[#5F636E]">Code: {item.errorCode}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.status === "OPEN" && (
                    <button disabled={!!busy} onClick={() => void action(item.id, "escalate")} className="rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-50">
                      Investigate
                    </button>
                  )}
                  {item.status !== "RESOLVED" && item.status !== "CLOSED" && (
                    <button disabled={!!busy} onClick={() => void action(item.id, "recover")} className="rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-50">
                      Recovering
                    </button>
                  )}
                  {item.status !== "RESOLVED" && item.status !== "CLOSED" && (
                    <button disabled={!!busy} onClick={() => void action(item.id, "resolve")} className="rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                      Resolve
                    </button>
                  )}
                  {item.status === "RESOLVED" && (
                    <button disabled={!!busy} onClick={() => void action(item.id, "close")} className="rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs font-bold text-[#535766] disabled:opacity-50">
                      Close
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
