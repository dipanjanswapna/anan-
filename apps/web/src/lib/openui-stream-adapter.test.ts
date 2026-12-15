import { describe, expect, it } from "vitest";
import { EventType } from "@openuidev/react-ui";
import { openUIErrorAdapter } from "./openui-stream-adapter";

function sseResponse(events: string[]): Response {
  const body = events.map((event) => `data: ${event}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

async function collect(response: Response) {
  const events: Array<Record<string, unknown>> = [];
  for await (const event of openUIErrorAdapter().parse(response)) {
    events.push(event as unknown as Record<string, unknown>);
  }
  return events;
}

describe("openUIErrorAdapter", () => {
  it("yields text deltas and a RUN_ERROR for a mid-stream Gateway error", async () => {
    const events = await collect(
      sseResponse([
        JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: "root = Card([])" } }] }),
        JSON.stringify({ error: { message: "Plan limit reached. Resets at 00:00 UTC.", type: "limit_exceeded", code: "429" } }),
      ]),
    );
    const text = events.filter((event) => event.type === EventType.TEXT_MESSAGE_CONTENT).map((event) => event.delta).join("");
    expect(text).toBe("root = Card([])");
    const runErrors = events.filter((event) => event.type === EventType.RUN_ERROR);
    expect(runErrors).toHaveLength(1);
    expect(runErrors[0]).toMatchObject({
      message: "Plan limit reached. Resets at 00:00 UTC.",
      code: "429",
    });
  });

  it("does not emit RUN_ERROR for a normal answer", async () => {
    const events = await collect(
      sseResponse([
        JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: "root = Card([])" } }] }),
        JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }),
      ]),
    );
    expect(events.some((event) => event.type === EventType.RUN_ERROR)).toBe(false);
    expect(events.some((event) => event.type === EventType.TEXT_MESSAGE_CONTENT)).toBe(true);
  });

  it("shows a provider error chunk that has no text before it", async () => {
    const events = await collect(
      sseResponse([JSON.stringify({ error: { message: "Spend limit reached.", type: "spend_limit", code: 403 } })]),
    );
    const runErrors = events.filter((event) => event.type === EventType.RUN_ERROR);
    expect(runErrors).toHaveLength(1);
    expect(runErrors[0]).toMatchObject({ message: "Spend limit reached.", code: "403" });
  });
});
