"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Search } from "lucide-react";

export type PaletteItem = { title: string; sub?: string; href: string; kind: string };

/** Ctrl/Cmd+K palette: jump to any panel page or live record (orders,
 *  products, customers, stores for admin; own products/orders for seller). */
export function CommandPalette({ scope, pages, open, onClose }: {
  scope: "admin" | "seller";
  pages: PaletteItem[];
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<PaletteItem[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) { setQuery(""); setRemote([]); setActive(0); setTimeout(() => inputRef.current?.focus(), 30); }
  }, [open ]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) { setRemote([]); return; }
    const timer = setTimeout(() => {
      void fetch(`/api/panel/${scope}/search?q=${encodeURIComponent(term)}`, { cache: "no-store" })
        .then((r) => r.json()).then((d) => setRemote(d.results ?? [])).catch(() => setRemote([]));
    }, 220);
    return () => clearTimeout(timer);
  }, [query, scope]);

  if (!open) return null;
  const term = query.trim().toLowerCase();
  const pageHits = pages.filter((p) => !term || p.title.toLowerCase().includes(term)).slice(0, 8);
  const items = [...pageHits, ...remote];
  const go = (item: PaletteItem) => { onClose(); router.push(item.href); };

  return (
    <div className="fixed inset-0 z-[130] flex items-start justify-center bg-[#282C3F]/55 p-3 pt-[10vh]"
      role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Command palette"
        className="w-full max-w-[560px] overflow-hidden rounded-[6px] bg-white shadow-2xl panel-surface">
        <label className="flex items-center gap-2 border-b border-[#EAEAEC] px-3">
          <Search size={15} className="text-[#5F636E]" aria-hidden />
          <input ref={inputRef} value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            placeholder={scope === "admin" ? "Search pages, orders, products, customers, stores…" : "Search pages, your products, your orders…"}
            aria-label="Command palette search"
            className="h-11 w-full bg-transparent text-[13px] font-semibold text-[#282C3F] outline-none"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === "Enter" && items[active]) go(items[active]);
            }} />
          <kbd className="rounded border border-[#EAEAEC] px-1.5 py-0.5 text-[10px] font-bold text-[#5F636E]">esc</kbd>
        </label>
        <ul className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox" aria-label="Results">
          {items.length ? items.map((item, i) => (
            <li key={`${item.kind}-${item.href}-${item.title}`}>
              <button type="button" role="option" aria-selected={i === active}
                onMouseEnter={() => setActive(i)} onClick={() => go(item)}
                className={`flex w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-left ${i === active ? "bg-[#FFF0F4]" : ""}`}>
                <span className="compact-badge">{item.kind}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-bold text-[#282C3F]">{item.title}</span>
                  {item.sub ? <span className="block truncate text-[11px] text-[#5F636E]">{item.sub}</span> : null}
                </span>
                {i === active ? <CornerDownLeft size={13} className="text-[#C21847]" aria-hidden /> : null}
              </button>
            </li>
          )) : <li className="px-3 py-6 text-center text-[12px] text-[#535766]">No matches. Try an order number, product code or name.</li>}
        </ul>
      </div>
    </div>
  );
}

export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  const rows: Array<[string, string]> = [
    ["Ctrl / Cmd + K", "Open command palette & global search"],
    ["?", "This shortcuts help"],
    ["Esc", "Close palette, drawer or dialog"],
    ["↑ / ↓ + Enter", "Move and open in the palette"],
    ["g then d", "Go to dashboard"],
    ["g then o", "Go to orders"],
    ["g then p", "Go to products"],
  ];
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-[#282C3F]/55 p-3"
      role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"
        className="w-full max-w-[420px] rounded-[6px] bg-white p-4 shadow-2xl panel-surface">
        <h2 className="text-[14px] font-extrabold text-[#282C3F]">Keyboard shortcuts</h2>
        <dl className="mt-3 grid gap-2">
          {rows.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-3 text-[12px]">
              <dt><kbd className="rounded border border-[#EAEAEC] bg-[#F5F5F6] px-1.5 py-0.5 font-bold text-[#282C3F]">{key}</kbd></dt>
              <dd className="text-[#535766]">{label}</dd>
            </div>
          ))}
        </dl>
        <button type="button" className="compact-btn compact-btn-primary mt-4 w-full" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}
