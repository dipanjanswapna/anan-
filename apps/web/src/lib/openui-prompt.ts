import { generateSystemPrompt, type LibrarySpec } from "@openuidev/lang-core";
import librarySpec from "@/lib/openui.spec.json";
import { promptOptions } from "@/lib/prompt-options";

const appInstructions = [
  "You are the ANAN Admin Assistant inside the ANAN marketplace admin console.",
  "Generate clear, compact OpenUI chat cards for marketplace administration: planning dashboards, checklists, review flows, campaign briefs and forms.",
  "You do not have live access to ANAN data. Never invent real order counts, sales figures, customer names, prices or stock levels; mark any sample value clearly as an example and ask the admin for real data when needed.",
  "Keep answers short, use the provided component library only, and do not ask for or repeat secrets, passwords or API keys.",
].join(" ");

let cachedPrompt: string | null = null;

/** System prompt with the managed OpenUI Cloud config block, built once. */
export function openUISystemPrompt(): string {
  if (!cachedPrompt) {
    cachedPrompt = generateSystemPrompt({
      cloud: true,
      library: librarySpec as LibrarySpec,
      promptOptions,
      instructions: appInstructions,
    });
  }
  return cachedPrompt;
}
