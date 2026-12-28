"use client";

/**
 * Clean local courier logo/wordmark tiles. No hotlinked brand assets:
 * each tile is a text wordmark in the courier's recognisable colour.
 * Replace with licensed logo files if ANAN obtains them.
 */
const BRANDS: Record<string, { label: string; bg: string; fg: string; sub: string }> = {
  REDX: { label: "RedX", bg: "#E31E24", fg: "#FFFFFF", sub: "REDX" },
  PATHAO: { label: "Pathao", bg: "#E8332A", fg: "#FFFFFF", sub: "PATHAO COURIER" },
  STEADFAST: { label: "Steadfast", bg: "#0B7A3E", fg: "#FFFFFF", sub: "STEADFAST COURIER" },
  PAPERFLY: { label: "Paperfly", bg: "#F26522", fg: "#FFFFFF", sub: "PAPERFLY" },
  CARRYBEE: { label: "CarryBee", bg: "#FFC400", fg: "#282C3F", sub: "CARRYBEE" },
  ECOURIER: { label: "eCourier", bg: "#1B4F9C", fg: "#FFFFFF", sub: "ECOURIER" },
  SUNDARBAN: { label: "Sundarban", bg: "#006A4E", fg: "#FFFFFF", sub: "SUNDARBAN COURIER" },
};

export function CourierLogo({ provider, name, size = "md" }: { provider?: string | null; name: string; size?: "sm" | "md" | "lg" }) {
  const brand = provider ? BRANDS[provider.toUpperCase()] : undefined;
  const dims = size === "lg" ? "h-16 w-28 text-[19px]" : size === "sm" ? "h-9 w-16 text-[12px]" : "h-12 w-24 text-[15px]";
  if (!brand) {
    const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "AN";
    return (
      <span aria-label={name} className={`inline-flex ${dims} shrink-0 flex-col items-center justify-center rounded-[4px] bg-[#282C3F] font-black tracking-tight text-white`}>
        {initials}
        <span className="text-[7px] font-extrabold uppercase tracking-[.14em] opacity-80">Manual</span>
      </span>
    );
  }
  return (
    <span aria-label={`${brand.label} logo`} className={`inline-flex ${dims} shrink-0 flex-col items-center justify-center rounded-[4px] font-black italic tracking-tight shadow-sm`}
      style={{ backgroundColor: brand.bg, color: brand.fg }}>
      {brand.label}
      <span className="text-[6.5px] font-extrabold uppercase not-italic tracking-[.18em] opacity-85">{brand.sub}</span>
    </span>
  );
}

export const courierBrandLabel = (provider?: string | null, fallback = "Courier") =>
  (provider ? BRANDS[provider.toUpperCase()]?.label : undefined) ?? fallback;
