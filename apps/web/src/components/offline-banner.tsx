"use client";
import { useEffect, useState } from "react";
export function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  if (!offline) return null;
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 bg-[#282C3F] px-4 py-2 text-center text-xs font-bold text-white">
      ইন্টারনেট সংযোগ নেই — সংযোগ ফিরলে আবার চেষ্টা করুন।
      <button type="button" onClick={() => window.location.reload()} className="rounded bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#282C3F]">আবার চেষ্টা</button>
    </div>
  );
}
