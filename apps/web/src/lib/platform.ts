const apiUrl = (process.env.ANAN_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export type CapabilityStatus = "LIVE" | "PARTIAL" | "PLANNED" | "TARGET";

export type PlatformCapability = {
  key: string;
  area: string;
  label: string;
  status: CapabilityStatus;
  summary: string;
  detail: string | null;
  updatedAt: string;
};

export type PlatformGroup = { area: string; items: PlatformCapability[] };

export type PlatformOverview = {
  capabilities: PlatformCapability[];
  groups: PlatformGroup[];
  payments: PlatformCapability[];
  supportSla: { priority: string; targetMinutes: number }[];
  launchPhases: { key: string; label: string; status: "PENDING" | "IN_PROGRESS" | "DONE"; detail: string | null }[];
  generatedAt: string;
};

export type PlatformQueueCounts = {
  products: number; images: number; applications: number; returns: number;
  orders: number; notifications: number; sellers: number;
};

export async function getPlatformOverview(): Promise<PlatformOverview | null> {
  try {
    const response = await fetch(`${apiUrl}/platform`, { next: { revalidate: 60 } });
    if (!response.ok) return null;
    return (await response.json()) as PlatformOverview;
  } catch {
    return null;
  }
}

export function findCapability(platform: PlatformOverview | null, key: string) {
  return platform?.capabilities.find((capability) => capability.key === key) ?? null;
}

export const statusLabel: Record<CapabilityStatus, string> = {
  LIVE: "Live",
  PARTIAL: "Partially live",
  PLANNED: "Planned",
  TARGET: "Target",
};
