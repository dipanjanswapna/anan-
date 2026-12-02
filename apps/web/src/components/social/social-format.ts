export type SocialMediaItem = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  altText?: string | null;
  sortOrder: number;
};

export type SocialProduct = {
  id: string;
  nameEn: string;
  slug: string;
  pricePaisa: string;
  stockOnHand?: number;
  seller?: { storeName: string; storeSlug: string } | null;
};

export type FeedPost = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  media?: SocialMediaItem[];
  caption: string | null;
  createdAt: string;
  viewCount: number;
  shareCount: number;
  productClickCount?: number;
  contentType?: string;
  audience?: "PUBLIC" | "FOLLOWERS" | "PRIVATE" | "UNLISTED";
  location?: string | null;
  language?: string;
  hashtags?: string[];
  creator: { handle: string; displayName: string; avatarUrl?: string | null; verified?: boolean };
  products: Array<{ product: SocialProduct }>;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
};

export type PostComment = {
  id: string;
  body: string;
  parentId?: string | null;
  createdAt: string;
  user: { name: string | null };
  likeCount?: number;
  replyCount?: number;
  likedByMe?: boolean;
};

export const compactNumber = (value: number | string): string => {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0";
  const numeric = n < 1_000 ? n : (n < 1_000_000 ? n / 1_000 : n / 1_000_000);
  if (n < 1_000) return String(n);
  if (n < 1_000_000) return `${numeric.toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}K`;
  return `${numeric.toFixed(1).replace(/\.0$/, "")}M`;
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

export const postMedia = (post: Pick<FeedPost, "id" | "mediaType" | "mediaUrl" | "media">): SocialMediaItem[] =>
  post.media?.length
    ? post.media
    : [{ id: post.id, mediaType: post.mediaType, mediaUrl: post.mediaUrl, sortOrder: 0, altText: null }];

export const contentTypeLabel: Record<string, string> = {
  IMAGE: "Photo",
  VIDEO: "Video",
  REVIEW: "Review",
  TUTORIAL: "Tutorial",
  UNBOXING: "Unboxing",
  RECOMMENDATION: "Recommendation",
  ANNOUNCEMENT: "Announcement",
};
