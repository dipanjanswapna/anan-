/** Normalized API errors: {code, message, fieldErrors} in Bangla, no jargon. */
export type FieldError = { field: string; message: string };
export type NormalizedError = { code: string; message: string; fieldErrors: FieldError[]; status: number; retryable: boolean };
export function normalizeApiError(status: number, payload: unknown): NormalizedError {
  const p = (payload ?? {}) as Record<string, unknown>;
  const rawFieldErrors = Array.isArray(p.fieldErrors) ? p.fieldErrors : [];
  const fieldErrors: FieldError[] = rawFieldErrors.map((f) => {
    const row = f as Record<string, unknown>;
    return { field: String(row.field ?? ""), message: String(row.messageBn ?? row.messageEn ?? row.message ?? "এই ঘরটা ঠিক করুন।") };
  }).filter((f) => f.field);
  if (!fieldErrors.length && typeof p.field === "string" && p.field)
    fieldErrors.push({ field: p.field, message: String(p.message ?? "এই ঘরটা ঠিক করুন।") });
  const serverMessage = typeof p.message === "string" && p.message && !/stack|prisma|sql|exception/i.test(p.message) ? p.message : "";
  const fallback =
    status === 0 ? "ইন্টারনেট সংযোগ নেই। সংযোগ ফিরলে আবার চেষ্টা করুন।"
    : status === 401 ? "সেশন শেষ হয়ে গেছে। আবার সাইন ইন করুন — আপনার জায়গা রাখা আছে।"
    : status === 403 ? "এই কাজের অনুমতি নেই।"
    : status === 404 ? "যা খুঁজছেন তা পাওয়া যায়নি।"
    : status === 409 ? "তথ্য বদলে গেছে। পেজটা আবার লোড করে চেষ্টা করুন।"
    : status === 429 ? "অনেকবার চেষ্টা হয়েছে। একটু অপেক্ষা করে আবার চেষ্টা করুন।"
    : status >= 500 ? "আমাদের দিকে সমস্যা হয়েছে। একটু পরে আবার চেষ্টা করুন।"
    : "কিছু একটা ঠিক হয়নি। লাল ঘরগুলো দেখে আবার চেষ্টা করুন।";
  return {
    code: String(p.code ?? `HTTP_${status}`),
    message: fieldErrors.length ? fallback : serverMessage || fallback,
    fieldErrors, status,
    retryable: status === 0 || status === 429 || status >= 500,
  };
}
/** Focus the first invalid field (inline red-marked errors, no big banners). */
export function focusFirstFieldError(fieldErrors: FieldError[], prefix = ""): void {
  const first = fieldErrors[0];
  if (!first || typeof document === "undefined") return;
  const el = document.getElementById(`${prefix}${first.field}`) ?? document.querySelector<HTMLElement>(`[name="${first.field}"]`);
  el?.focus(); el?.scrollIntoView({ block: "center", behavior: "smooth" });
}
export function referenceCode(digest?: string): string {
  return digest ? `ANAN-${digest.slice(0, 8).toUpperCase()}` : `ANAN-${Date.now().toString(36).toUpperCase()}`;
}
