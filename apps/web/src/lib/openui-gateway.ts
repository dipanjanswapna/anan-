/** Pure request-shaping and rate-limit helpers for the Admin OpenUI route. */

export type GatewayChatMessage = { role: "user" | "assistant"; content: string };

export const MAX_GATEWAY_MESSAGES = 40;
export const MAX_GATEWAY_MESSAGE_CHARS = 8000;
export const MAX_GATEWAY_TOTAL_CHARS = 60000;
export const MAX_GATEWAY_BODY_BYTES = 256 * 1024;
export const MAX_BROWSER_MESSAGES = 2000;
export const MAX_THREAD_ID_CHARS = 200;

function readTextContent(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") return null;
    const item = part as { type?: unknown; text?: unknown };
    if (item.type !== "text" || typeof item.text !== "string") return null;
    parts.push(item.text);
  }
  return parts.join("\n");
}

/**
 * Reads only the new user turn from the browser body. Earlier browser messages
 * are not forwarded: the chat route loads history from Gateway conversations.
 * Other roles are refused so browser input can never add a system prompt or tools.
 */
export function parseLatestUserMessage(
  value: unknown,
): { ok: true; message: GatewayChatMessage } | { ok: false; message: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const messages = (value as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: false, message: "At least one user message is required." };
  }
  if (messages.length > MAX_BROWSER_MESSAGES) {
    return { ok: false, message: "Too many messages were sent." };
  }
  for (const raw of messages) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, message: "Each message must be an object." };
    }
    const { role } = raw as { role?: unknown };
    if (role !== "user" && role !== "assistant") {
      return { ok: false, message: "Only user and assistant messages are allowed." };
    }
  }
  const last = messages[messages.length - 1] as { role?: unknown; content?: unknown };
  if (last.role !== "user") {
    return { ok: false, message: "The last message must come from the user." };
  }
  const text = readTextContent(last.content);
  if (text === null) {
    return { ok: false, message: "Message content must be text." };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, message: "Message content must not be empty." };
  }
  if (trimmed.length > MAX_GATEWAY_MESSAGE_CHARS) {
    return { ok: false, message: `Each message must be at most ${MAX_GATEWAY_MESSAGE_CHARS} characters.` };
  }
  return { ok: true, message: { role: "user", content: trimmed } };
}

/** Validates the Gateway conversation id sent by the browser. */
export function parseThreadId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (!id || id.length > MAX_THREAD_ID_CHARS) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(id)) return null;
  return id;
}

/**
 * Turns stored conversation items into Chat Completions turns. Keeps the most
 * recent messages that fit the model prompt bounds, in order.
 */
export function normalizeGatewayHistory(
  history: unknown,
  maxTotalChars = MAX_GATEWAY_TOTAL_CHARS,
  maxMessages = MAX_GATEWAY_MESSAGES - 2,
): GatewayChatMessage[] {
  if (!Array.isArray(history)) return [];
  const normalized: GatewayChatMessage[] = [];
  for (const raw of history) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const { role, content } = raw as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") continue;
    const text = readTextContent(content);
    if (text === null) continue;
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > MAX_GATEWAY_MESSAGE_CHARS) continue;
    normalized.push({ role, content: trimmed });
  }
  const budget = Math.max(0, Math.min(maxTotalChars, MAX_GATEWAY_TOTAL_CHARS));
  const limit = Math.max(0, Math.min(maxMessages, MAX_GATEWAY_MESSAGES - 2));
  const kept: GatewayChatMessage[] = [];
  let total = 0;
  for (let index = normalized.length - 1; index >= 0; index -= 1) {
    const message = normalized[index];
    if (!message) continue;
    if (kept.length >= limit) break;
    if (total + message.content.length > budget) break;
    kept.unshift(message);
    total += message.content.length;
  }
  return kept;
}

/** Small in-process fixed-window limiter for the Admin assistant routes. */
export class LocalRateLimiter {
  private readonly buckets = new Map<string, { windowStart: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string, now = Date.now()): boolean {
    if (this.buckets.size > 5000) this.prune(now);
    const bucket = this.buckets.get(key);
    if (!bucket || now - bucket.windowStart >= this.windowMs) {
      this.buckets.set(key, { windowStart: now, count: 1 });
      return true;
    }
    if (bucket.count >= this.limit) return false;
    bucket.count += 1;
    return true;
  }

  private prune(now: number) {
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.windowStart >= this.windowMs) this.buckets.delete(key);
    }
  }
}
