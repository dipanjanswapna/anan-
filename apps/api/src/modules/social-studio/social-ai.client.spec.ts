import { SocialAiClient } from "./social-ai.client";

/**
 * The Social Intelligence service is advisory. These tests fix the contract
 * that protects the API from it: an unconfigured, slow or malformed service
 * must never produce a suggestion, and never throw into the request.
 */
describe("SocialAiClient", () => {
  const originalUrl = process.env.SOCIAL_AI_URL;
  const originalToken = process.env.SOCIAL_AI_TOKEN;

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.SOCIAL_AI_URL;
    else process.env.SOCIAL_AI_URL = originalUrl;
    if (originalToken === undefined) delete process.env.SOCIAL_AI_TOKEN;
    else process.env.SOCIAL_AI_TOKEN = originalToken;
    jest.restoreAllMocks();
  });

  const client = () => new SocialAiClient();
  const input = { topic: "Monsoon kurta", tone: "friendly" as const, language: "en" as const };

  it("reports itself unconfigured and returns null without any request", async () => {
    delete process.env.SOCIAL_AI_URL;
    const fetchSpy = jest.spyOn(global, "fetch");
    const subject = client();
    expect(subject.configured).toBe(false);
    expect(await subject.captionSuggestions(input)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns trimmed captions and hashtags with the bearer token", async () => {
    process.env.SOCIAL_AI_URL = "http://social-ai.local:8090/";
    process.env.SOCIAL_AI_TOKEN = "worker-token";
    const fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ language: "bn", captions: ["  বর্ষার কুর্তা  ", ""], hashtags: ["#kurta", "kurta", "#eid"] }), { status: 200 }),
    );

    const result = await client().captionSuggestions({ ...input, categories: ["fashion"] });

    expect(result).toEqual({ language: "bn", captions: ["বর্ষার কুর্তা"], hashtags: ["#kurta", "#eid"] });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe("http://social-ai.local:8090/v1/assistant/caption");
    expect((init as RequestInit).headers).toMatchObject({ authorization: "Bearer worker-token" });
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ topic: "Monsoon kurta", categories: ["fashion"] });
  });

  it("returns null when the service answers an error status", async () => {
    process.env.SOCIAL_AI_URL = "http://social-ai.local:8090";
    jest.spyOn(global, "fetch").mockResolvedValue(new Response("boom", { status: 500 }));
    expect(await client().captionSuggestions(input)).toBeNull();
  });

  it("returns null when the request aborts past the timeout", async () => {
    process.env.SOCIAL_AI_URL = "http://social-ai.local:8090";
    jest.spyOn(global, "fetch").mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        (init as RequestInit).signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    });
    expect(await client().captionSuggestions(input, 20)).toBeNull();
  });

  it("returns null for a response without usable captions", async () => {
    process.env.SOCIAL_AI_URL = "http://social-ai.local:8090";
    for (const body of [{}, { captions: [] }, { captions: [1, null, ""] }, null, "text"]) {
      jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
      expect(await client().captionSuggestions(input)).toBeNull();
    }
  });

  it("caps the list so a noisy service cannot flood the composer", async () => {
    process.env.SOCIAL_AI_URL = "http://social-ai.local:8090";
    jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        captions: ["c1", "c2", "c3", "c4", "c5", "c6", "c7"],
        hashtags: ["#1", "#2", "#3", "#4", "#5", "#6", "#7", "#8", "#9"],
      }), { status: 200 }),
    );
    const result = await client().captionSuggestions(input);
    expect(result?.captions).toHaveLength(5);
    expect(result?.hashtags).toHaveLength(8);
  });
});
