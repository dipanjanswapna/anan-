"use client";

import { useMemo, useState } from "react";
import {
  AgentInterface,
  fetchLLM,
  ModelSwitcher,
  openAIMessageFormat,
  openuiChatLibrary,
  useOpenuiCloudStorage,
} from "@openuidev/react-ui";
import { openUIErrorAdapter } from "@/lib/openui-stream-adapter";
import { openUIModelChoices } from "@/lib/openui-models";

const starters = [
  {
    displayText: "Weekly operations dashboard",
    prompt: "Design a compact weekly operations dashboard for an ANAN marketplace admin. Use clearly labelled example values only.",
  },
  {
    displayText: "Seller review checklist",
    prompt: "Create a seller application review checklist as cards with the key checks grouped by store, documents and policies.",
  },
  {
    displayText: "Campaign planning card",
    prompt: "Build a campaign planning card with fields for campaign name, audience, discount idea, start date and end date. Do not submit anything.",
  },
];

type AdminOpenUIAssistantProps = {
  defaultModel: string;
  cloudApiBaseUrl?: string;
};

export function AdminOpenUIAssistant({ defaultModel, cloudApiBaseUrl }: AdminOpenUIAssistantProps) {
  const [model, setModel] = useState(defaultModel);
  const models = useMemo(() => openUIModelChoices(defaultModel), [defaultModel]);
  const llm = useMemo(
    () =>
      fetchLLM({
        url: "/api/admin/assistant/chat",
        streamAdapter: openUIErrorAdapter(),
        messageFormat: openAIMessageFormat,
        body: { model },
      }),
    [model],
  );
  const storage = useOpenuiCloudStorage({
    token: "/api/admin/assistant/frontend-token",
    ...(cloudApiBaseUrl ? { apiBaseUrl: cloudApiBaseUrl } : {}),
    features: { artifact: false },
  });

  return (
    <div className="h-[calc(100dvh-13rem)] min-h-[560px] overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white">
      <AgentInterface
        llm={llm}
        storage={storage}
        componentLibrary={openuiChatLibrary}
        agentName="ANAN Admin Assistant"
        starters={starters}
      >
        <AgentInterface.ThreadHeader
          start={<ModelSwitcher models={models} value={model} onValueChange={setModel} />}
        />
        <AgentInterface.MobileHeader
          actions={<ModelSwitcher models={models} value={model} onValueChange={setModel} />}
        />
      </AgentInterface>
    </div>
  );
}
