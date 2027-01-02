"use client";

import { useEffect, useRef, useState } from "react";
import { FieldError, fieldClass } from "@/components/panel/panel-ui";

export type ConfirmRequest = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Dangerous actions: the user must type this exact word to enable confirm. */
  typeToConfirm?: string;
};

let pendingResolve: ((value: boolean) => void) | null = null;

/**
 * Ask the user to confirm an action with the app-wide popup.
 * Resolves true only when they press the confirm button.
 */
export function confirmAction(request: ConfirmRequest): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    pendingResolve?.(false);
    pendingResolve = resolve;
    window.dispatchEvent(new CustomEvent<ConfirmRequest>("anan:confirm", { detail: request }));
  });
}

function settle(value: boolean) {
  const resolve = pendingResolve;
  pendingResolve = null;
  resolve?.(value);
}

export function ConfirmDialogHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (event: Event) => { setTyped(""); setTypedError(""); setRequest((event as CustomEvent<ConfirmRequest>).detail); };
    window.addEventListener("anan:confirm", handler);
    return () => window.removeEventListener("anan:confirm", handler);
  }, []);

  useEffect(() => {
    if (!request) return;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setRequest(null);
        settle(false);
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusables = [...dialogRef.current.querySelectorAll<HTMLElement>("button,input")]
          .filter((el) => !el.hasAttribute("disabled"));
        if (!focusables.length) return;
        const first = focusables[0]; const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [request]);

  if (!request) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50 p-3 sm:items-center" role="presentation">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-label={request.title}
        className="w-full max-w-[400px] rounded-[8px] bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[16px] font-extrabold ${request.danger ? "bg-[#FFF0F4] text-[#c21e45]" : "bg-[#EEF4FF] text-[#3155a6]"}`} aria-hidden>
            {request.danger ? "!" : "?"}
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-extrabold text-[#282C3F]">{request.title}</p>
            {request.message && <p className="mt-1 text-[12px] leading-5 text-[#535766]">{request.message}</p>}
          </div>
        </div>
        {request.typeToConfirm ? (
          <div className="mt-4">
            <label className="compact-label" htmlFor="confirm-type">
              Type {request.typeToConfirm} to confirm
            </label>
            <input id="confirm-type" value={typed} autoComplete="off"
              onChange={(e) => { setTyped(e.target.value); setTypedError(""); }}
              className={fieldClass(typedError)} aria-invalid={Boolean(typedError)} />
            <FieldError message={typedError} />
          </div>
        ) : null}
        <div className="mt-5 flex gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => {
              setRequest(null);
              settle(false);
            }}
            className="h-10 flex-1 rounded-[4px] border border-[#E4E5E9] text-[12px] font-bold text-[#535766]"
          >
            {request.cancelLabel ?? "Cancel"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (request.typeToConfirm && typed.trim() !== request.typeToConfirm) {
                setTypedError(`Type ${request.typeToConfirm} exactly to continue.`);
                return;
              }
              setRequest(null);
              settle(true);
            }}
            className={`h-10 flex-1 rounded-[4px] text-[12px] font-extrabold text-white ${request.danger ? "bg-[#d92c52]" : "bg-[#D61C4E] hover:bg-[#C21847]"}`}
          >
            {request.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
