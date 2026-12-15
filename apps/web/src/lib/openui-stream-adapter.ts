/**
 * Chat Completions SSE adapter that turns Gateway error chunks into RUN_ERROR
 * events. The stock openAIAdapter ignores chunks without `choices`, so a
 * mid-stream refusal would otherwise look like a normal end of answer.
 */

import { EventType, openAIAdapter, type StreamProtocolAdapter } from "@openuidev/react-ui";

type StreamError = { message: string; code?: string };

function errorFromData(data: string): StreamError | null {
  if (!data || data === "[DONE]") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const raw = (parsed as { error?: unknown }).error;
  if (!raw) return null;
  if (typeof raw === "string") return { message: raw };
  if (typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    const message = typeof record.message === "string" && record.message.trim()
      ? record.message
      : "OpenUI Gateway reported a stream error.";
    const code = typeof record.code === "string" || typeof record.code === "number" ? String(record.code) : undefined;
    return { message, code };
  }
  return { message: "OpenUI Gateway reported a stream error." };
}

export function openUIErrorAdapter(): StreamProtocolAdapter {
  const inner = openAIAdapter();
  return {
    async *parse(response: Response) {
      const errors: StreamError[] = [];
      const body = response.body;
      if (!body) {
        yield* inner.parse(response);
        return;
      }

      const reader = body.getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();
      let buffer = "";

      const filterBlock = (block: string): string | null => {
        let error: StreamError | null = null;
        for (const line of block.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          const found = errorFromData(line.slice(5).trim());
          if (found) {
            error = found;
            break;
          }
        }
        if (error) {
          errors.push(error);
          return null;
        }
        return block;
      };

      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const { done, value } = await reader.read();
          if (done) {
            const tail = decoder.decode();
            if (tail) buffer += tail;
            const rest = buffer.trim();
            buffer = "";
            if (rest) {
              const checked = filterBlock(rest);
              if (checked !== null) controller.enqueue(encoder.encode(checked));
            }
            controller.close();
            return;
          }
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? "";
          let out = "";
          for (const block of blocks) {
            if (!block.trim()) continue;
            const checked = filterBlock(block);
            if (checked !== null) out += checked + "\n\n";
          }
          if (out) controller.enqueue(encoder.encode(out));
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      });

      const wrapped = new Response(stream, {
        status: response.status,
        statusText: response.statusText,
      });

      try {
        for await (const event of inner.parse(wrapped)) yield event;
      } catch (error) {
        if (errors.length === 0) throw error;
      }
      for (const error of errors) {
        yield {
          type: EventType.RUN_ERROR,
          message: error.message,
          ...(error.code ? { code: error.code } : {}),
        };
      }
    },
  };
}
