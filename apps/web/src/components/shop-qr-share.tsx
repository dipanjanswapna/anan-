"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
/** Shareable QR from the live canonical shop URL + FB/WhatsApp share. */
export function ShopQrShare({ slug, storeName }: { slug: string; storeName: string }) {
  const [qr, setQr] = useState("");
  const [url, setUrl] = useState("");
  useEffect(() => {
    const live = `${window.location.origin}/shop/${encodeURIComponent(slug)}`;
    setUrl(live);
    QRCode.toDataURL(live, { width: 220, margin: 1 }).then(setQr).catch(() => setQr(""));
  }, [slug]);
  if (!url) return null;
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[#EAEAEC] bg-white p-4">
      {qr ? <img src={qr} alt={`${storeName} দোকানের QR কোড`} width={110} height={110} /> : null}
      <div className="min-w-0">
        <p className="text-sm font-extrabold text-[#282C3F]">দোকানের QR ও লিংক</p>
        <p className="break-all text-xs text-[#535766]">{url}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => void navigator.clipboard.writeText(url)} className="h-8 rounded-lg border border-[#E4E4E9] px-3 text-[11px] font-bold">লিংক কপি</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(`${storeName} — ${url}`)}`} target="_blank" rel="noreferrer" className="grid h-8 place-items-center rounded-lg bg-emerald-600 px-3 text-[11px] font-bold text-white">WhatsApp</a>
          <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer" className="grid h-8 place-items-center rounded-lg bg-[#1877F2] px-3 text-[11px] font-bold text-white">Facebook</a>
          {qr ? <a href={qr} download={`${slug}-qr.png`} className="grid h-8 place-items-center rounded-lg bg-brand-600 px-3 text-[11px] font-bold text-white">QR ডাউনলোড / পোস্টার</a> : null}
        </div>
      </div>
    </div>
  );
}
