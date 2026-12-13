import { Injectable, Logger } from "@nestjs/common";

export type CaptionSuggestion = { language: "en" | "bn"; captions: string[]; hashtags: string[] };

export type ModerationScore = {
  risk: number;
  labels: string[];
  recommendedAction: "ALLOW" | "REVIEW";
  humanReviewRequired: boolean;
  note: string;
};

/**
 * Client for the advisory ANAN Social Intelligence service
 * (`services/social-ai`, FastAPI).
 *
 * The service is optional and advisory: it never bans, hides or publishes
 * anything. This client therefore fails closed and soft — an unreachable or
 * malformed service returns `null`, and the caller answers with a clear
 * "not available" error instead of guessing. No AI response is used to change
 * a post's moderation state.
 */
@Injectable()
export class SocialAiClient {
  private readonly logger = new Logger(SocialAiClient.name);
  private readonly baseUrl = (process.env.SOCIAL_AI_URL ?? "").trim().replace(/\/$/, "");
  private readonly token = (process.env.SOCIAL_AI_TOKEN ?? "").trim();

  /** True when the deployment configured the service at all. */
  get configured(): boolean {
    return this.baseUrl.length > 0;
  }

  private headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
    };
  }

  private async post(path: string, body: unknown, timeoutMs: number): Promise<unknown | null> {
    if (!this.configured) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        this.logger.warn(`Social assistant answered HTTP ${response.status} for ${path}; falling back.`);
        return null;
      }
      return (await response.json().catch(() => null)) as unknown;
    } catch (error) {
      this.logger.warn(
        `Social assistant call ${path} failed: ${error instanceof Error ? error.message : "unknown error"}. Falling back.`,
      );
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Ask for caption and hashtag ideas. Returns null when the service is not
   * configured, is slow (2 s default budget is too tight for a cold start, so
   * 4 s is used), or answers with an unexpected shape.
   */
  async captionSuggestions(
    input: { topic: string; tone: string; language: "en" | "bn"; categories?: string[] },
    timeoutMs = 4000,
  ): Promise<CaptionSuggestion | null> {
    const payload = await this.post(
      "/v1/assistant/caption",
      { topic: input.topic, tone: input.tone, language: input.language, categories: input.categories ?? [] },
      timeoutMs,
    );
    if (!payload || typeof payload !== "object") return null;
    const record = payload as Record<string, unknown>;
    const captions = Array.isArray(record.captions)
      ? record.captions.filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => value.trim().slice(0, 300))
      : [];
    const hashtags = Array.isArray(record.hashtags)
      ? record.hashtags.filter((value): value is string => typeof value === "string" && value.startsWith("#")).map((value) => value.trim().slice(0, 40))
      : [];
    if (!captions.length) return null;
    return {
      language: record.language === "bn" ? "bn" : input.language,
      captions: captions.slice(0, 5),
      hashtags: hashtags.slice(0, 8),
    };
  }

  /**
   * Advisory risk score for a piece of content. Returns null when the service
   * is not configured, slow, or answers with an unexpected shape. The result
   * is a recommendation only: it never bans, hides or publishes anything, and
   * the NestJS moderation workflow keeps the final decision.
   */
  async moderationScore(
    input: { text: string; duplicateCount?: number; reportCount?: number; previousViolations?: number; accountAgeDays?: number | null },
    timeoutMs = 4000,
  ): Promise<ModerationScore | null> {
    const payload = await this.post(
      "/v1/moderation/score",
      {
        text: input.text,
        duplicateCount: input.duplicateCount ?? 0,
        reportCount: input.reportCount ?? 0,
        previousViolations: input.previousViolations ?? 0,
        accountAgeDays: input.accountAgeDays ?? null,
      },
      timeoutMs,
    );
    if (!payload || typeof payload !== "object") return null;
    const record = payload as Record<string, unknown>;
    const risk = typeof record.risk === "number" && Number.isFinite(record.risk) ? Math.max(0, Math.min(1, record.risk)) : null;
    if (risk === null) return null;
    const labels = Array.isArray(record.labels)
      ? record.labels.filter((value): value is string => typeof value === "string").map((value) => value.trim()).filter(Boolean)
      : [];
    const recommendedAction = record.recommendedAction === "REVIEW" ? "REVIEW" : "ALLOW";
    return {
      risk: Math.round(risk * 1000) / 1000,
      labels,
      recommendedAction,
      humanReviewRequired: Boolean(record.humanReviewRequired),
      note: typeof record.note === "string" ? record.note : "Risk signals only.",
    };
  }
}
