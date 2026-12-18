"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy } from "lucide-react";

/**
 * Authenticator setup details: a scannable QR code for Google Authenticator
 * (or any TOTP app), the base32 secret for manual entry, and a copy button.
 * The QR image is generated locally in the browser as a data URL; the secret
 * never leaves the page.
 */
export function TotpSetupDetails({ secret, uri }: { secret: string; uri: string }) {
  const [qr, setQr] = useState("");
  const [qrFailed, setQrFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    setQr("");
    setQrFailed(false);
    if (!uri) return;
    QRCode.toDataURL(uri, { width: 220, margin: 1, errorCorrectionLevel: "M" })
      .then((dataUrl) => {
        if (alive) setQr(dataUrl);
      })
      .catch(() => {
        if (alive) setQrFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [uri]);

  async function copySecret() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(secret);
      } else {
        const area = document.createElement("textarea");
        area.value = secret;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]">
          Scan with Google Authenticator
        </p>
        <div className="flex flex-col items-center gap-2 rounded-[4px] border border-[#EAEAEC] bg-white p-3">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr}
              alt="Authenticator QR code"
              width={190}
              height={190}
              className="h-[190px] w-[190px]"
            />
          ) : (
            <div className="grid h-[190px] w-[190px] place-items-center text-center text-[11px] text-[#535766]">
              {qrFailed || !uri
                ? "QR code could not be drawn. Use the secret key below."
                : "Drawing QR code…"}
            </div>
          )}
          <p className="text-center text-[10.5px] leading-4 text-[#535766]">
            Open Google Authenticator → tap + → <strong>Scan a QR code</strong>.
          </p>
        </div>
      </div>

      <div>
        <p className="mb-1.5 block text-[10.5px] font-bold uppercase tracking-[.07em] text-[#535766]">
          Or enter this secret key manually
        </p>
        <div className="flex items-stretch gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto rounded-[4px] bg-[#F5F5F6] px-3 py-2 font-mono text-[12.5px] tracking-[.1em] text-[#282C3F]">
            {secret}
          </code>
          <button
            type="button"
            onClick={() => void copySecret()}
            aria-label="Copy secret key"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] bg-white px-3 text-[11px] font-bold uppercase tracking-[.04em] text-[#282C3F] transition hover:border-[#282C3F]"
          >
            {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        {uri ? (
          <a href={uri} className="mt-1.5 inline-block text-[11px] font-bold text-[#C21847] hover:underline">
            Open in authenticator app
          </a>
        ) : null}
      </div>
    </div>
  );
}
