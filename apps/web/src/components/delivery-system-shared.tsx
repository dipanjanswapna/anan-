"use client";

export const taka = (paisa: string | number | null | undefined) => {
  if (paisa === null || paisa === undefined || paisa === "") return "—";
  const n = Number(paisa) / 100;
  return `৳${n.toLocaleString("en-BD", { maximumFractionDigits: 2 })}`;
};
export const toPaisa = (v: string) => {
  const n = Number.parseFloat(v.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? String(Math.round(n * 100)) : "";
};
export const fieldClass = (bad?: boolean) =>
  `mt-1 h-10 w-full rounded-lg border bg-white px-3 text-[12.5px] text-[#282C3F] outline-none focus:ring-4 focus:ring-brand-100 ${bad ? "border-rose-500 focus:border-rose-500" : "border-[#EAEAEC] focus:border-brand-400"}`;
export const labelClass = "block text-[10.5px] font-bold text-[#5e526d]";

export function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-[11px] font-semibold text-rose-600">{message}</p> : null;
}

export type FieldErrors = Record<string, string>;
export function errorsFromPayload(payload: any): FieldErrors {
  const out: FieldErrors = {};
  const list = payload?.fieldErrors ?? payload?.errors ?? (payload?.field ? [{ field: payload.field, messageEn: payload.message }] : []);
  for (const e of Array.isArray(list) ? list : []) {
    if (e?.field) out[e.field] = e.messageEn ?? e.message ?? "Check this field.";
  }
  return out;
}

export async function apiJson(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const payload = await res.json().catch(() => ({}));
  return { res, payload };
}

export type Money = {
  isCod: boolean; productPaisa: string; deliveryChargedPaisa: string; deliveryGrossPaisa: string;
  codFeePaisa: string; sellerBornePaisa: string; platformBornePaisa: string;
  courierActualPaisa: string | null; commissionPaisa: string; cashCollectionAmountPaisa: string;
  codExpectedPaisa: string | null; codCollectedPaisa: string | null; codRemittedPaisa: string | null;
  sellerPayablePaisa: string; deliveryPoolNetPaisa: string | null;
  moneyState: string; moneyStateLabelEn: string; moneyStateLabelBn: string;
  flags: Array<{ code: string; severity: string; messageEn: string; messageBn: string }>;
};

export function MoneyBreakdown({ money, compact = false }: { money: Money; compact?: boolean }) {
  const rows: Array<[string, string]> = [
    ["Product / পণ্য", taka(money.productPaisa)],
    ["Delivery charged to customer / কাস্টমারের ডেলিভারি চার্জ", taka(money.deliveryChargedPaisa)],
    ["Delivery gross (before waiver) / মওকুফের আগের ফি", taka(money.deliveryGrossPaisa)],
    ["COD fee / COD ফি", taka(money.codFeePaisa)],
    ["Seller bears / সেলার বহন করবে", taka(money.sellerBornePaisa)],
    ["Platform bears / ANAN বহন করবে", taka(money.platformBornePaisa)],
    ["Courier actual cost / কুরিয়ারের আসল খরচ", money.courierActualPaisa === null ? "Not recorded yet / এখনো লেখা হয়নি" : taka(money.courierActualPaisa)],
    ["Commission / কমিশন", taka(money.commissionPaisa)],
    ...(money.isCod ? ([
      ["Cash to collect at door / দরজায় তোলার টাকা", taka(money.cashCollectionAmountPaisa)],
      ["COD collected / তোলা হয়েছে", money.codCollectedPaisa === null ? "—" : taka(money.codCollectedPaisa)],
      ["COD remitted / জমা হয়েছে", money.codRemittedPaisa === null ? "—" : taka(money.codRemittedPaisa)],
    ] as Array<[string, string]>) : []),
    ["Seller payable / সেলার পাবে", taka(money.sellerPayablePaisa)],
    ["Delivery pool net / ডেলিভারি পুল নিট", money.deliveryPoolNetPaisa === null ? "—" : taka(money.deliveryPoolNetPaisa)],
  ];
  return (
    <div className="rounded-[4px] border border-[#EAEAEC] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-extrabold text-[#282C3F]">Delivery money breakdown · ডেলিভারির টাকার হিসাব</h3>
        <span className="rounded-full bg-[#F5F5F6] px-2.5 py-1 text-[11px] font-bold text-brand-700">
          {money.moneyStateLabelEn} · {money.moneyStateLabelBn}
        </span>
      </div>
      <dl className={`mt-3 grid gap-x-6 gap-y-1.5 ${compact ? "" : "sm:grid-cols-2"}`}>
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 text-[12px]">
            <dt className="text-[#535766]">{label}</dt>
            <dd className="font-bold text-[#282C3F]">{value}</dd>
          </div>
        ))}
      </dl>
      {money.flags.length ? (
        <ul className="mt-3 space-y-1">
          {money.flags.map((f) => (
            <li key={f.code} className={`text-[11.5px] font-semibold ${f.severity === "warn" ? "text-rose-600" : "text-[#5e526d]"}`}>
              ⚠ {f.messageEn} <span className="font-normal">· {f.messageBn}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-[11px] leading-4 text-[#5F636E]">
        Seller payable = product − commission − seller-borne delivery ± adjustments. Payout is a manual record — “paid” only after a payout/COD settle record exists.
      </p>
    </div>
  );
}

export function DeterminationChain({ chain }: { chain: Array<{ step: string; labelEn: string; labelBn: string; detailEn: string; detailBn: string }> }) {
  return (
    <ol className="flex flex-col gap-1.5 lg:flex-row lg:items-stretch">
      {chain.map((c, i) => (
        <li key={c.step} className="flex flex-1 items-stretch gap-1.5">
          <div className="flex-1 rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wide text-brand-600">Step {i + 1}</p>
            <p className="mt-0.5 text-[12px] font-extrabold text-[#282C3F]">{c.labelEn}</p>
            <p className="text-[11px] font-bold text-[#535766]">{c.labelBn}</p>
            <p className="mt-1 text-[11px] leading-4 text-[#535766]">{c.detailEn}</p>
          </div>
          {i < chain.length - 1 ? <span aria-hidden className="hidden self-center font-extrabold text-brand-600 lg:block">→</span> : null}
        </li>
      ))}
    </ol>
  );
}

export const statusLabel = (s: string) => s.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
