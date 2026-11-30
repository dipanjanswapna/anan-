export type FeedPost = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  caption: string | null;
  createdAt: string;
  viewCount: number;
  shareCount: number;
  creator: { handle: string; displayName: string; avatarUrl?: string | null };
  products: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: string } }>;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
};

export type PostComment = { id: string; body: string; createdAt: string; user: { name: string | null } };

export const compactNumber = (value: number): string => {
  if (!Number.isFinite(value)) return "0";
  if (value < 1_000) return String(value);
  if (value < 1_000_000) return `${(value / 1_000).toFixed(value < 10_000 ? 1 : 0).replace(/\.0$/, "")}K`;
  return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
};

export const timeAgo = (iso: string): string => {
  const seconds = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w`;
  return new Date(iso).toLocaleDateString("en-BD", { day: "numeric", month: "short" });
};

export const formatPaisa = (paisa: string): string => {
  const amount = BigInt(paisa);
  const whole = amount / 100n;
  const fraction = (amount % 100n).toString().padStart(2, "0");
  return `৳${whole.toLocaleString("en-US")}${fraction === "00" ? "" : `.${fraction}`}`;
};
