"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Award, Clock3, Crown, Sparkles } from "lucide-react";
import { formatTaka } from "@/lib/format";
import { capabilityCopy, type CapabilityOverviewLike } from "@/lib/capability-copy";

type Tier = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";
type Entry = { id: string; type: string; points: number; amountPaisa: string; description: string; createdAt: string };
type Payload = {
  membership: { tier: Tier; pointsBalance: number; lifetimeSpendPaisa: string; nextTier: Tier | null; spendToNextTierPaisa: string; earnRule: string; redemptionRule?: string; expiryRule?: string };
  ledger: Entry[];
  tierBenefits: Array<{ tier: Tier; minimumSpendPaisa: string; benefits: string[] }>;
};
const names: Record<Tier, string> = { BRONZE: "Bronze", SILVER: "Silver", GOLD: "Gold", PLATINUM: "Platinum" };
const icons: Record<Tier, string> = { BRONZE: "🥉", SILVER: "🥈", GOLD: "🥇", PLATINUM: "💎" };

export function CustomerMembership() {
  const router = useRouter();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [platform, setPlatform] = useState<CapabilityOverviewLike>(null);

  useEffect(() => {
    void fetch("/api/platform", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => { if (payload) setPlatform(payload as CapabilityOverviewLike); })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/account/me/loyalty", { cache: "no-store" });
        if (response.status === 401) { router.replace("/login?next=/account/membership"); return; }
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || "Unable to load membership.");
        setData(payload);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Unable to load membership.");
      } finally { setLoading(false); }
    })();
  }, [router]);

  if (loading) return <div className="container-shell max-w-4xl py-12"><div className="h-56 animate-pulse rounded-[4px] bg-[#f4effa]" /><p className="sr-only">Loading membership</p></div>;
  if (!data) return <div className="container-shell max-w-3xl py-12"><p role="alert" className="text-sm text-rose-700">{error || "Membership is unavailable."}</p><Link href="/account" className="mt-4 inline-flex text-sm font-bold text-brand-700">Back to account</Link></div>;

  const m = data.membership;
  const currentTier = names[m.tier];
  const next = m.nextTier;
  const currentSpend = BigInt(m.lifetimeSpendPaisa);
  const floor = BigInt(data.tierBenefits.find((item) => item.tier === m.tier)?.minimumSpendPaisa || "0");
  const ceiling = next ? BigInt(data.tierBenefits.find((item) => item.tier === next)?.minimumSpendPaisa || "0") : currentSpend;
  const progress = next && ceiling > floor ? Math.min(100, Math.max(0, Number((currentSpend - floor) * BigInt(10000) / (ceiling - floor)) / 100)) : 100;

  return (
    <main className="min-h-screen bg-[#fcfbfe]">
      <div className="container-shell max-w-4xl py-7 sm:py-10">
        <Link href="/account" className="inline-flex items-center gap-2 text-[11px] font-bold text-[#776a88] hover:text-brand-700"><ArrowLeft size={14} /> My account</Link>
        <div className="mt-4 flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-[4px] bg-[#f2eaff] text-brand-700"><Award size={21} /></span><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-brand-600">ANAN rewards</p><h1 className="text-[27px] font-extrabold tracking-[-1px] text-[#282C3F]">Membership</h1></div></div>
        <section className="mt-5 overflow-hidden rounded-[4px] bg-gradient-to-br from-[#282C3F] via-[#3A4059] to-[#535766] p-5 text-white shadow-soft sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-white/65">Your current tier</p><p className="mt-2 text-3xl font-black">{icons[m.tier]} {currentTier}</p><p className="mt-1 text-[11px] text-white/70">{m.tier === "PLATINUM" ? "Our highest membership tier" : "Keep shopping and earn rewards"}</p></div><span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[10px] font-bold">{m.tier} MEMBER</span></div>
          <div className="mt-7 grid grid-cols-2 gap-3"><div className="rounded-[4px] border border-white/15 bg-white/10 p-4"><p className="text-[10px] font-semibold text-white/65">Available points</p><p className="mt-1 text-3xl font-black tabular-nums">{m.pointsBalance.toLocaleString("en-BD")}</p></div><div className="rounded-[4px] border border-white/15 bg-white/10 p-4"><p className="text-[10px] font-semibold text-white/65">Lifetime delivered merchandise value</p><p className="mt-1 text-2xl font-black tabular-nums">{formatTaka(m.lifetimeSpendPaisa)}</p></div></div>
          <div className="mt-5"><div className="flex items-center justify-between gap-2 text-[10.5px]"><span className="font-bold text-white/85">{next ? "Progress to " + names[next] : "Highest tier unlocked"}</span><span className="text-white/65">{progress.toFixed(0)}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-white transition-all" style={{ width: progress + "%" }} /></div><p className="mt-2 text-[10px] text-white/65">{next ? formatTaka(m.spendToNextTierPaisa) + " more delivered spend to reach " + names[next] : "Thank you for being a Platinum member."}</p></div>
        </section>
        <section className="mt-4 grid gap-3 sm:grid-cols-2">
          <article className="rounded-[4px] border border-[#EAEAEC] bg-white p-4"><div className="flex items-center gap-2 text-brand-700"><Sparkles size={16}/><h2 className="text-[12px] font-extrabold text-[#282C3F]">How to earn points</h2></div><p className="mt-2 text-[12px] leading-5 text-[#535766]">{m.earnRule ?? "Points are credited once when a seller order is marked delivered."}</p><p className="mt-2 text-[12px] leading-5 text-[#535766]">{m.redemptionRule ?? "Points are spent at checkout, capped at the goods total after discounts"}.</p><p className="mt-2 text-[10px] font-bold text-[#5F636E]">{m.expiryRule ?? "Points expire after the membership window"}. Cancelled and undelivered orders do not earn points.</p>{capabilityCopy(platform, "growth.loyalty_earn", "") ? <p className="mt-2 text-[11px] leading-5 text-[#535766]">{capabilityCopy(platform, "growth.loyalty_earn", "")}</p> : null}{capabilityCopy(platform, "growth.loyalty_redemption", "") ? <p className="mt-1 text-[11px] leading-5 text-[#535766]">{capabilityCopy(platform, "growth.loyalty_redemption", "")}</p> : null}</article>
          <article className="rounded-[4px] border border-[#EAEAEC] bg-white p-4"><div className="flex items-center gap-2 text-brand-700"><Crown size={16}/><h2 className="text-[12px] font-extrabold text-[#282C3F]">Membership tiers</h2></div><div className="mt-3 space-y-2">{data.tierBenefits.map((tier) => <div key={tier.tier}><div className="flex items-center justify-between text-[10.5px]"><span className={tier.tier === m.tier ? "font-extrabold text-brand-700" : "font-semibold text-[#535766]"}>{icons[tier.tier]} {names[tier.tier]}{tier.tier === m.tier ? " · You" : ""}</span><span className="font-bold text-[#535766]">{formatTaka(tier.minimumSpendPaisa)}+</span></div><p className="mt-0.5 text-[10px] leading-4 text-[#8f849e]">{tier.benefits.join(" · ")}</p></div>)}</div><p className="mt-3 text-[10px] leading-4 text-[#8f849e]">Tiers are a status label from your delivered spend. Every tier earns points at the same rate today; a higher tier does not add a discount or free delivery.</p></article>
        </section>
        <section className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:p-5"><div className="flex items-center justify-between"><div><h2 className="text-[14px] font-extrabold text-[#282C3F]">Points activity</h2><p className="mt-0.5 text-[10.5px] text-[#5F636E]">Your latest 25 membership transactions</p></div><Clock3 size={17} className="text-[#5F636E]"/></div>
          {!data.ledger.length ? <div className="mt-4 rounded-xl border border-dashed border-[#e4dbee] px-4 py-8 text-center"><p className="text-[12px] font-bold text-[#4b3c5e]">No points activity yet</p><p className="mt-1 text-[10.5px] text-[#5F636E]">Complete a purchase and receive your order to start earning.</p></div> : <div className="mt-3 divide-y divide-[#f1edf6]">{data.ledger.map((entry) => <div key={entry.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-[11.5px] font-bold text-[#443653]">{entry.description}</p><p className="mt-0.5 text-[10px] text-[#5F636E]">{new Date(entry.createdAt).toLocaleDateString("en-BD")} · {formatTaka(entry.amountPaisa)}</p></div><span className="shrink-0 text-[13px] font-black text-emerald-700">{entry.points > 0 ? "+" : ""}{entry.points}</span></div>)}</div>}
        </section>
        <p className="mt-4 text-[10px] leading-5 text-[#5F636E]">Redeem points at checkout, or ask support for a correction. Spent points come back if you cancel before the seller accepts. Avoided or refunded items are clawed back. Paid membership subscriptions are not enabled yet.</p>
      </div>
    </main>
  );
}
