import { ConflictException } from "@nestjs/common";

const AI_PRODUCT_TYPES = new Set(["AI_SUBSCRIPTION", "AI_CREDITS"]);
const CREDENTIAL_FIELD = /(?:password|passwd|secret|token|otp|one.?time.?password|cookie|session|credential|recovery.?code|backup.?code|private.?key|api.?key)/i;

type InputField = { key?: unknown; label?: unknown; help?: unknown; placeholder?: unknown };

export function assertSafeAiInputSchema(typeCode: string, schema: unknown): void {
  if (!AI_PRODUCT_TYPES.has(typeCode)) return;
  if (!Array.isArray(schema)) throw new ConflictException("AI product input schema must be a list of safe customer details.");

  for (const candidate of schema as InputField[]) {
    const descriptor = [candidate?.key, candidate?.label, candidate?.help, candidate?.placeholder]
      .filter((value): value is string => typeof value === "string")
      .join(" ");
    if (CREDENTIAL_FIELD.test(descriptor)) {
      throw new ConflictException(
        "AI product forms must never collect passwords, API keys, tokens, OTPs, cookies, sessions or recovery credentials. Collect only a delivery email or non-secret account reference.",
      );
    }
  }
}
