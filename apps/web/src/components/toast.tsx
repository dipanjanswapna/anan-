"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type ToastTone = "success" | "error" | "info";

type ToastItem = { id: number; message: string; tone: ToastTone; actionLabel?: string; onAction?: () => void };

const TOAST_EVENT = "anan:toast";
const DISMISS_MS = 3200;
const MAX_TOASTS = 4;

let seed = 0;

/**
 * Show a short message that goes away by itself. Use it for "done" feedback —
 * added to cart, order accepted, address saved — so the page does not jump.
 * Errors that the user must fix stay inline on the form instead.
 */
export function toast(message: string, tone: ToastTone = "success",
  action?: { label: string; onAction: () => void }) {
  if (typeof window === "undefined") return;
  const text = message.trim();
  if (!text) return;
  seed += 1;
  window.dispatchEvent(new CustomEvent<ToastItem>(TOAST_EVENT, { detail: { id: seed, message: text, tone, actionLabel: action?.label, onAction: action?.onAction } }));
}

const toneStyles: Record<ToastTone, { box: string; icon: typeof CheckCircle2; label: string }> = {
  success: { box: "border-[#CFE9DA] bg-[#F3FBF6] text-[#1F6B4A]", icon: CheckCircle2, label: "Done" },
  error: { box: "border-[#F3CCD3] bg-[#FFF5F6] text-[#A82540]", icon: AlertTriangle, label: "Problem" },
  info: { box: "border-[#D7E5F2] bg-[#F4F9FF] text-[#1C5A8F]", icon: Info, label: "Note" },
};

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  // The ref mirrors the list so the one-time event handler never reads stale
  // state, and timers live outside React so no mount can orphan one.
  const itemsRef = useRef<ToastItem[]>([]);
  const timersRef = useRef(new Map<number, number>());

  useEffect(() => {
    const timers = timersRef.current;

    function commit(next: ToastItem[]) {
      itemsRef.current = next;
      setItems(next);
    }

    function dismiss(id: number) {
      const timer = timers.get(id);
      if (timer) window.clearTimeout(timer);
      timers.delete(id);
      commit(itemsRef.current.filter((row) => row.id !== id));
    }

    const handler = (event: Event) => {
      const item = (event as CustomEvent<ToastItem>).detail;
      if (!item?.message) return;
      const text = item.message.trim();
      if (!text) return;
      const next: ToastItem = { id: item.id, message: text, tone: toneStyles[item.tone] ? item.tone : "success", actionLabel: item.actionLabel, onAction: item.onAction };

      const duplicate = itemsRef.current.find((row) => row.message === text);
      let rest = itemsRef.current.filter((row) => row.id !== duplicate?.id);
      if (duplicate) {
        // Same message again: one toast only, and its timer restarts below.
        const timer = timers.get(duplicate.id);
        if (timer) window.clearTimeout(timer);
        timers.delete(duplicate.id);
      } else if (rest.length >= MAX_TOASTS) {
        // Full and not a duplicate: the oldest toast leaves now, timer too.
        const dropped = rest[0];
        const timer = timers.get(dropped.id);
        if (timer) window.clearTimeout(timer);
        timers.delete(dropped.id);
        rest = rest.slice(1);
      }
      commit([...rest, next]);
      timers.set(next.id, window.setTimeout(() => dismiss(next.id), DISMISS_MS));
    };

    window.addEventListener(TOAST_EVENT, handler);
    return () => {
      window.removeEventListener(TOAST_EVENT, handler);
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  function dismiss(id: number) {
    const timer = timersRef.current.get(id);
    if (timer) window.clearTimeout(timer);
    timersRef.current.delete(id);
    const next = itemsRef.current.filter((row) => row.id !== id);
    itemsRef.current = next;
    setItems(next);
  }

  if (!items.length) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(16px+env(safe-area-inset-bottom))] z-[200] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:items-end"
    >
      {items.map((item) => {
        const tone = toneStyles[item.tone] ?? toneStyles.success;
        const Icon = tone.icon;
        return (
          <div
            key={item.id}
            role="status"
            data-toast-tone={item.tone}
            className={`pointer-events-auto flex w-full max-w-[360px] items-start gap-2 rounded-xl border px-3.5 py-2.5 shadow-[0_8px_28px_rgba(34,48,63,.14)] backdrop-blur animate-[toast-in_.18s_ease-out] ${tone.box}`}
          >
            <Icon size={15} className="mt-0.5 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 text-[11.5px] font-semibold leading-5">
              <span className="sr-only">{tone.label}: </span>
              {item.message}
            </p>
            {item.actionLabel && item.onAction ? (
              <button type="button" onClick={() => { item.onAction?.(); dismiss(item.id); }}
                className="mt-0.5 shrink-0 rounded-[4px] border border-current px-2 py-0.5 text-[11px] font-extrabold">
                {item.actionLabel}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => dismiss(item.id)}
              className="mt-0.5 shrink-0 rounded p-0.5 opacity-60 transition hover:opacity-100"
            >
              <X size={12} aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
