import { NextRequest, NextResponse } from "next/server";
import OpenAI, { APIError } from "openai";
import { OpenUIApiError } from "@openuidev/server";
import { openUISystemPrompt } from "@/lib/openui-prompt";
import { gatewayBaseUrl } from "@/lib/openui-config";
import { currentAdmin, errorBody, jsonError, openUIServerError } from "@/lib/openui-admin";
import { getOpenUIClient, openUIAppId, OpenUINotConfiguredError } from "@/lib/openui-server";
import { resolveOpenUIModel } from "@/lib/openui-models";
import {
  LocalRateLimiter,
  MAX_GATEWAY_BODY_BYTES,
  MAX_GATEWAY_TOTAL_CHARS,
  normalizeGatewayHistory,
  parseLatestUserMessage,
  parseThreadId,
} from "@/lib/openui-gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const rateLimiter = new LocalRateLimiter(20, 60_000);

/** Gateway can send an error chunk in place of a normal choice chunk. */
function chunkError(chunk: unknown): { type: string; message: string; code?: string } | null {
  if (!chunk || typeof chunk !== "object") return null;
  const err = (chunk as { error?: unknown }).error;
  if (!err) return null;
  if (typeof err === "string") return { type: "api_error", message: err };
  if (typeof err === "object") {
    const record = err as Record<string, unknown>;
    const message = typeof record.message === "string" && record.message.trim()
      ? record.message
      : "OpenUI Gateway refused the request.";
    const type = typeof record.type === "string" && record.type.trim() ? record.type : "api_error";
    const code = typeof record.code === "string" || typeof record.code === "number" ? String(record.code) : undefined;
    return { type, message, code };
  }
  return { type: "api_error", message: "OpenUI Gateway refused the request." };
}

/** Text delta from a Chat Completions chunk, or "" when the chunk has none. */
function chunkText(chunk: unknown): string {
  if (!chunk || typeof chunk !== "object") return "";
  const choices = (chunk as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || !choices[0] || typeof choices[0] !== "object") return "";
  const delta = (choices[0] as { delta?: unknown }).delta;
  if (!delta || typeof delta !== "object") return "";
  const content = (delta as { content?: unknown }).content;
  return typeof content === "string" ? content : "";
}

function errorDetail(error: unknown): { type: string; message: string; code: string } {
  if (error instanceof APIError) {
    return {
      type: error.type || "api_error",
      message: error.message || "OpenUI Gateway request failed.",
      code: error.code || String(error.status ?? 500),
    };
  }
  if (error instanceof Error) {
    return { type: "api_error", message: error.message || "OpenUI Gateway request failed.", code: "500" };
  }
  return { type: "api_error", message: "OpenUI Gateway request failed.", code: "500" };
}

function statusFromCode(code: string | undefined): number {
  const parsed = Number(code);
  return Number.isInteger(parsed) && parsed >= 400 && parsed <= 599 ? parsed : 502;
}

export async function POST(request: NextRequest) {
  const session = await currentAdmin(request);
  if (!session.ok) return session.response;

  if (!rateLimiter.allow(session.userId)) {
    return jsonError(429, "rate_limited", "Too many assistant requests. Wait a minute and try again.", "429");
  }

  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return jsonError(415, "invalid_request_error", "Send JSON with Content-Type: application/json.", "415");
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return jsonError(400, "invalid_request_error", "Unable to read the request body.", "400");
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_GATEWAY_BODY_BYTES) {
    return jsonError(413, "invalid_request_error", "Request body is too large.", "413");
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonError(400, "invalid_request_error", "Request body must be valid JSON.", "400");
  }

  const parsed = parseLatestUserMessage(body);
  if (!parsed.ok) {
    return jsonError(400, "invalid_request_error", parsed.message, "400");
  }
  const message = parsed.message;

  const threadId = parseThreadId((body as { threadId?: unknown }).threadId);
  if (!threadId) {
    return jsonError(400, "invalid_request_error", "A valid threadId is required.", "400");
  }

  const modelResult = resolveOpenUIModel((body as { model?: unknown }).model, process.env.OPENUI_MODEL);
  if (!modelResult.ok) {
    return jsonError(400, "invalid_request_error", modelResult.message, "400");
  }
  const model = modelResult.model;

  const apiKey = (process.env.THESYS_API_KEY ?? "").trim();
  if (!apiKey) {
    return jsonError(
      503,
      "not_configured",
      "OpenUI Gateway is not configured. Set THESYS_API_KEY on the server (see docs/admin/openui-assistant.md).",
      "503",
    );
  }

  let openui: ReturnType<typeof getOpenUIClient>;
  try {
    openui = getOpenUIClient();
  } catch (error) {
    if (error instanceof OpenUINotConfiguredError) {
      return jsonError(503, "not_configured", error.message, "503");
    }
    return jsonError(502, "openui_error", "OpenUI Cloud request failed.", "502");
  }

  let history: ReturnType<typeof normalizeGatewayHistory>;
  try {
    const conversation = await openui.conversations.get(threadId, { signal: request.signal }).catch((error: unknown) => {
      if (error instanceof OpenUIApiError && error.status === 404) return undefined;
      throw error;
    });
    // Calls by id run as the organization: check the owner and app before reading the thread.
    const wrongApp = conversation?.appId !== undefined && conversation.appId !== openUIAppId();
    if (!conversation || conversation.userId !== session.userId || wrongApp) {
      return jsonError(404, "not_found", "Thread not found.", "404");
    }
    const stored = await openui.chat.conversations.items.list(threadId, { signal: request.signal });
    history = normalizeGatewayHistory(stored, MAX_GATEWAY_TOTAL_CHARS - message.content.length);
  } catch (error) {
    if (request.signal.aborted) {
      return jsonError(408, "request_cancelled", "The request was cancelled.", "408");
    }
    const detail = openUIServerError(error);
    return jsonError(detail.status, "openui_error", detail.message, detail.code);
  }

  const gateway = new OpenAI({
    apiKey,
    baseURL: gatewayBaseUrl(process.env.OPENUI_GATEWAY_URL),
  });

  let completion: Awaited<ReturnType<typeof gateway.chat.completions.create>> extends infer T
    ? T extends AsyncIterable<unknown>
      ? T
      : never
    : never;
  try {
    completion = (await gateway.chat.completions.create(
      {
        model,
        messages: [
          { role: "system", content: openUISystemPrompt() },
          ...history,
          message,
        ],
        stream: true,
      },
      { signal: request.signal },
    )) as typeof completion;
  } catch (error) {
    const detail = errorDetail(error);
    const status = error instanceof APIError && typeof error.status === "number" ? error.status : 502;
    return NextResponse.json(errorBody(detail.type, detail.message, detail.code), {
      status: status >= 400 && status <= 599 ? status : 502,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const iterator = completion[Symbol.asyncIterator]();
  let next: IteratorResult<unknown>;
  try {
    next = await iterator.next();
  } catch (error) {
    const detail = errorDetail(error);
    return NextResponse.json(errorBody(detail.type, detail.message, detail.code), {
      status: statusFromCode(detail.code),
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  // A refusal that arrives inside the stream before any text lets us answer
  // with a real HTTP error, so the chat UI shows the provider message as-is.
  if (!next.done) {
    const earlyError = chunkError(next.value);
    if (earlyError) {
      try { completion.controller.abort(); } catch { /* already aborted */ }
      return NextResponse.json(
        errorBody(earlyError.type, earlyError.message, earlyError.code ?? "502"),
        { status: statusFromCode(earlyError.code), headers: { "Cache-Control": "private, no-store" } },
      );
    }
  }

  const encoder = new TextEncoder();
  const encodeError = (error: { type: string; message: string; code?: string }) =>
    encoder.encode(`data: ${JSON.stringify({ error })}\n\n`);

  const streamBody = new ReadableStream<Uint8Array>({
    async start(controller) {
      let current = next;
      let failed = false;
      let assistantText = "";
      try {
        while (!current.done) {
          const err = chunkError(current.value);
          if (err) {
            // Mid-stream refusal: forward the provider message so the browser
            // adapter can show it, and do not save the failed turn.
            failed = true;
            controller.enqueue(encodeError(err));
          } else {
            const text = chunkText(current.value);
            if (text) assistantText += text;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(current.value)}\n\n`));
          }
          current = await iterator.next();
        }
      } catch (error) {
        if (!request.signal.aborted) {
          failed = true;
          try { controller.enqueue(encodeError(errorDetail(error))); } catch { /* stream closed */ }
        }
      }

      if (!failed && !request.signal.aborted && assistantText.trim()) {
        try {
          await openui.chat.conversations.items.create(
            threadId,
            [message, { role: "assistant", content: assistantText }],
            { signal: request.signal },
          );
        } catch {
          if (!request.signal.aborted) {
            try {
              controller.enqueue(encodeError({
                type: "save_failed",
                message: "The answer could not be saved to this thread. Copy it before you reload.",
                code: "500",
              }));
            } catch { /* stream closed */ }
          }
        }
      }

      try {
        if (!request.signal.aborted) controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch { /* client disconnected */ }
    },
    cancel() {
      try { completion.controller.abort(); } catch { /* already aborted */ }
    },
  });

  return new Response(streamBody, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
