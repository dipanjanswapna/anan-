"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Meta Pixel for the storefront. Loads only when NEXT_PUBLIC_META_PIXEL_ID
 * is set, so a checkout without a pixel has zero cost. PageView fires on
 * every route change; server Purchase events (on delivery) carry the same
 * event_id, so Meta deduplicates instead of counting twice.
 */
declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
  }
}

const pixelId = (process.env.NEXT_PUBLIC_META_PIXEL_ID || "").trim();

export function MetaPixel() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pixelId || !pathname || typeof window === "undefined" || !window.fbq) return;
    window.fbq("track", "PageView");
  }, [pathname]);

  if (!pixelId) return null;

  return (
    <>
      <Script id="meta-pixel" strategy="afterInteractive">
        {`!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
(window, document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${pixelId.replace(/'/g, "")}');
fbq('track', 'PageView');`}
      </Script>
      <noscript>
        <img height="1" width="1" style={{ display: "none" }} src={`https://www.facebook.com/tr?id=${encodeURIComponent(pixelId)}&ev=PageView&noscript=1`} alt="" />
      </noscript>
    </>
  );
}
