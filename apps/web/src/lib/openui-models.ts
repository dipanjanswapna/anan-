/** Server-side allowlist and browser choices for the Admin assistant model picker. */

export type OpenUIModelChoice = {
  id: string;
  name: string;
  group?: string;
  badge?: string;
};

export const OPENUI_MODEL_OPTIONS: readonly OpenUIModelChoice[] = [
  { id: "deepseek/deepseek-v4.1-flash-1214", name: "DeepSeek V4.1 Flash", group: "Gateway" },
  { id: "google/gemini-3.1-flash-lite-free", name: "Gemini 3.1 Flash Lite", group: "Free", badge: "Free" },
  { id: "openai/gpt-6.2-sol", name: "GPT-6.2 Sol", group: "Gateway" },
  { id: "anthropic/claude-sonnet-5", name: "Claude Sonnet 5", group: "Gateway" },
];

export const DEFAULT_OPENUI_MODEL = "deepseek/deepseek-v4.1-flash-1214";

/** Default model for this server: OPENUI_MODEL when set, otherwise the built-in default. */
export function defaultOpenUIModel(envModel?: string): string {
  return (envModel ?? "").trim() || DEFAULT_OPENUI_MODEL;
}

/**
 * Checks the model id chosen in the browser against the server allowlist.
 * An empty or missing value uses the server default.
 */
export function resolveOpenUIModel(
  requested: unknown,
  envModel?: string,
): { ok: true; model: string } | { ok: false; message: string } {
  const fallback = defaultOpenUIModel(envModel);
  const allowed = new Set<string>(OPENUI_MODEL_OPTIONS.map((option) => option.id));
  allowed.add(fallback);
  if (requested === undefined || requested === null || requested === "") {
    return { ok: true, model: fallback };
  }
  if (typeof requested !== "string" || !allowed.has(requested.trim())) {
    return { ok: false, message: "That model is not available for this assistant." };
  }
  return { ok: true, model: requested.trim() };
}

/** Picker choices, with the server default first when it is not one of the built-in options. */
export function openUIModelChoices(defaultModel: string): OpenUIModelChoice[] {
  const known = OPENUI_MODEL_OPTIONS.some((option) => option.id === defaultModel);
  if (known) return [...OPENUI_MODEL_OPTIONS];
  return [{ id: defaultModel, name: defaultModel, group: "Default" }, ...OPENUI_MODEL_OPTIONS];
}
