"use client";

import Link from "next/link";
import { confirmAction } from "@/components/confirm-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  FileText,
  Flag,
  ImagePlus,
  LoaderCircle,
  MessageCircle,
  MoreVertical,
  Package,
  Paperclip,
  Search,
  SendHorizontal,
  ShieldAlert,
  SmilePlus,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { formatTaka } from "@/lib/format";
import { CHAT_UNREAD_EVENT } from "@/lib/chat-events";

export type ChatMode = "buyer" | "seller";

type ChatProduct = {
  id: string;
  nameEn: string;
  nameBn: string | null;
  slug: string;
  pricePaisa: string;
  compareAtPricePaisa: string | null;
  stockOnHand: number;
  warrantyDays: number | null;
  returnDays: number | null;
  returnEligible: boolean;
  shortDescription: string | null;
  image: { url: string; altText: string | null } | null;
};

type ChatOrder = {
  id: string;
  status: string;
  paymentStatus: string;
  totalPaisa: string;
  createdAt: string;
} | null;

type Counterpart = {
  userId: string;
  name: string;
  storeName: string | null;
  storeSlug: string | null;
  role: "BUYER" | "SELLER";
  online: boolean;
  typing: boolean;
};

type ConversationSummary = {
  id: string;
  product: ChatProduct;
  order: ChatOrder;
  counterpart: Counterpart;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  archived: boolean;
  updatedAt: string;
};

type ChatAttachment = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: "IMAGE" | "VIDEO" | "FILE";
  url: string;
};

type ChatReaction = { emoji: string; count: number; mine: boolean };

type ChatMessage = {
  id: string;
  conversationId: string;
  senderUserId: string;
  mine: boolean;
  type: string;
  body: string | null;
  deleted: boolean;
  createdAt: string;
  attachments: ChatAttachment[];
  replyTo: { id: string; body: string | null; type: string; mine: boolean } | null;
  reactions: ChatReaction[];
  read: boolean;
  delivered: boolean;
};

type ThreadPayload = {
  conversation: {
    id: string;
    product: ChatProduct;
    order: ChatOrder;
    counterpart: Counterpart;
    archived: boolean;
    lastReadAt: string | null;
    otherLastReadAt: string | null;
  };
  messages: ChatMessage[];
  hasMore: boolean;
};

type PendingAttachment = { id: string; fileName: string; kind: string; sizeBytes: number };

const REACTIONS = ["❤️", "👍", "😊", "🙏"];
const REPORT_REASONS = [
  { value: "SPAM", label: "Spam or repeated unwanted messages" },
  { value: "HARASSMENT", label: "Harassment or abusive behaviour" },
  { value: "FRAUD", label: "Fraud, fake payment or scam" },
  { value: "OFF_PLATFORM", label: "Asking to pay outside ANAN" },
  { value: "ABUSIVE_CONTENT", label: "Inappropriate image or content" },
  { value: "OTHER", label: "Something else" },
];

function newIdempotencyKey() {
  return crypto.randomUUID().replaceAll("-", "");
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Unable to read this file."));
    reader.readAsDataURL(file);
  });
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat("en-BD", { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function dayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(date, today)) return "Today";
  if (sameDay(date, yesterday)) return "Yesterday";
  return new Intl.DateTimeFormat("en-BD", { day: "numeric", month: "short", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" }).format(date);
}

function relativeLabel(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return "now";
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 24 * 60 * 60_000) return `${Math.floor(diff / 3_600_000)}h`;
  if (diff < 7 * 24 * 60 * 60_000) return `${Math.floor(diff / 86_400_000)}d`;
  return new Intl.DateTimeFormat("en-BD", { day: "numeric", month: "short" }).format(date);
}

function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function avatarText(name: string) {
  const clean = name.trim();
  return clean ? clean.charAt(0).toUpperCase() : "A";
}

function Photo({
  product,
  size = "md",
}: {
  product: ChatProduct;
  size?: "sm" | "md" | "lg";
}) {
  const dimension = size === "sm" ? "h-10 w-10" : size === "lg" ? "h-16 w-16" : "h-12 w-12";
  return (
    <span className={`${dimension} shrink-0 overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6]`}>
      {product.image ? (
        <img src={product.image.url} alt={product.image.altText || product.nameEn} className="h-full w-full object-cover" />
      ) : (
        <span className="grid h-full w-full place-items-center text-[#5F636E]">
          <Package size={18} aria-hidden />
        </span>
      )}
    </span>
  );
}

function ConversationRow({
  item,
  active,
  onSelect,
}: {
  item: ConversationSummary;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "true" : undefined}
      className={`relative flex w-full items-start gap-3 border-b border-[#F2F2F4] px-3.5 py-3 text-left transition ${
        active ? "bg-[#FFF0F4]" : "bg-white hover:bg-[#FAFAFB]"
      }`}
    >
      {active ? <span className="absolute inset-y-0 left-0 w-[3px] bg-[#D61C4E] hover:bg-[#C21847]" aria-hidden /> : null}
      <span className="relative mt-0.5">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[#282C3F] text-[13px] font-bold text-white">
          {avatarText(item.counterpart.name)}
        </span>
        {item.counterpart.online ? (
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#03A685]" aria-label="Online" />
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[12.5px] font-bold text-[#282C3F]">{item.counterpart.name}</span>
          <span className="shrink-0 text-[9.5px] font-medium text-[#5F636E]">{relativeLabel(item.lastMessageAt)}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[#535766]">
          <span className="truncate">{item.product.nameEn}</span>
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-2">
          <span className={`truncate text-[11px] ${item.unreadCount ? "font-semibold text-[#282C3F]" : "text-[#5F636E]"}`}>
            {item.lastMessagePreview || "Start the conversation"}
          </span>
          {item.unreadCount ? (
            <span className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-[#D61C4E] hover:bg-[#C21847] px-1 text-[9px] font-bold text-white">
              {item.unreadCount > 9 ? "9+" : item.unreadCount}
            </span>
          ) : item.archived ? (
            <Archive size={11} className="shrink-0 text-[#5F636E]" aria-hidden />
          ) : null}
        </span>
      </span>
    </button>
  );
}

export function MarketplaceChat({
  mode,
  initialProduct,
  initialOrder,
  initialConversation,
}: {
  mode: ChatMode;
  initialProduct?: string;
  initialOrder?: string;
  initialConversation?: string;
}) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [thread, setThread] = useState<ThreadPayload | null>(null);
  const [activeId, setActiveId] = useState<string>(initialConversation ?? "");
  const [view, setView] = useState<"active" | "archived">("active");
  const [search, setSearch] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [starting, setStarting] = useState(Boolean(initialProduct && !initialConversation));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState<{ id: string; body: string | null } | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reactionFor, setReactionFor] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("SPAM");
  const [reportDetails, setReportDetails] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [mobileThread, setMobileThread] = useState(Boolean(initialConversation));
  const [unreadTotal, setUnreadTotal] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastMessageIdRef = useRef("");
  const lastReadMessageRef = useRef("");
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingSentRef = useRef(0);
  const pollBusyRef = useRef(false);
  const bootedRef = useRef(false);
  const unreadRef = useRef(0);
  const [connection, setConnection] = useState<"connecting" | "live" | "reconnecting" | "offline">("connecting");

  const fetchJson = useCallback(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const retryable = method === "GET";
    const attempts = retryable ? 2 : 1;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = await fetch(url, { cache: "no-store", credentials: "same-origin", ...init });
        const payload = await response.json().catch(() => ({}));
        if (response.status === 401) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.assign(`/login?next=${next}`);
          throw new Error("Please sign in to continue.");
        }
        if (!response.ok) {
          if (retryable && response.status >= 500 && attempt < attempts - 1) {
            await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
            continue;
          }
          throw new Error((payload as { message?: string }).message || "Something went wrong.");
        }
        return payload;
      } catch (cause) {
        lastError = cause;
        if (retryable && attempt < attempts - 1 && !(cause instanceof Error && cause.message === "Please sign in to continue.")) {
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
          continue;
        }
        throw cause;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Something went wrong.");
  }, []);

  const loadList = useCallback(async (silent = false) => {
    if (!silent) setLoadingList(true);
    try {
      const params = new URLSearchParams({ view, limit: "50" });
      if (search.trim()) params.set("search", search.trim());
      const data = (await fetchJson(`/api/chat/conversations?${params.toString()}`)) as {
        conversations: ConversationSummary[];
        unreadCount: number;
      };
      setConversations(data.conversations ?? []);
      const unread = data.unreadCount ?? 0;
      setUnreadTotal(unread);
      if (unread !== unreadRef.current) {
        unreadRef.current = unread;
        window.dispatchEvent(new Event(CHAT_UNREAD_EVENT));
      }
      return data.conversations ?? [];
    } catch (cause) {
      if (!silent) setError(cause instanceof Error ? cause.message : "Unable to load conversations.");
      return [];
    } finally {
      if (!silent) setLoadingList(false);
    }
  }, [fetchJson, search, view]);

  const loadThread = useCallback(async (id: string, silent = false) => {
    if (!id) return;
    if (!silent) setLoadingThread(true);
    try {
      const data = (await fetchJson(`/api/chat/conversations/${encodeURIComponent(id)}?limit=60`)) as ThreadPayload;
      setThread(data);
      setActiveId(id);
      setError("");
      const last = data.messages[data.messages.length - 1];
      if (last) {
        if (last.id !== lastMessageIdRef.current) {
          lastMessageIdRef.current = last.id;
          requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
        }
        if (!last.mine && last.id !== lastReadMessageRef.current) {
          lastReadMessageRef.current = last.id;
          void fetch(`/api/chat/conversations/${encodeURIComponent(id)}/read`, { method: "POST", credentials: "same-origin" }).then(() => {
            setConversations((current) => current.map((item) => (item.id === id ? { ...item, unreadCount: 0 } : item)));
          }).catch(() => undefined);
        }
      }
    } catch (cause) {
      if (!silent) setError(cause instanceof Error ? cause.message : "Unable to open this conversation.");
    } finally {
      if (!silent) setLoadingThread(false);
    }
  }, [fetchJson]);

  const loadBlockState = useCallback(async (id: string) => {
    try {
      const data = (await fetchJson(`/api/chat/conversations/${encodeURIComponent(id)}/block`)) as { blocked: boolean };
      setBlocked(Boolean(data.blocked));
    } catch {
      setBlocked(false);
    }
  }, [fetchJson]);

  const startConversation = useCallback(async (productId: string, orderId?: string) => {
    setStarting(true);
    setError("");
    try {
      const data = (await fetchJson("/api/chat/conversations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productId, ...(orderId ? { orderId } : {}) }),
      })) as ThreadPayload;
      const id = data.conversation.id;
      setActiveId(id);
      setMobileThread(true);
      setThread(data);
      lastMessageIdRef.current = "";
      const url = new URL(window.location.href);
      url.searchParams.delete("product");
      url.searchParams.delete("order");
      url.searchParams.set("c", id);
      window.history.replaceState(null, "", url.toString());
      await loadThread(id, true);
      await loadList(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start this conversation.");
    } finally {
      setStarting(false);
    }
  }, [fetchJson, loadList, loadThread]);

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    void (async () => {
      if (initialProduct) {
        await startConversation(initialProduct, initialOrder);
        return;
      }
      if (initialConversation) {
        await loadThread(initialConversation);
        void loadBlockState(initialConversation);
        void loadList();
        return;
      }
      const rows = await loadList();
      if (rows[0] && window.innerWidth >= 1024) {
        setActiveId(rows[0].id);
        setMobileThread(true);
        void loadThread(rows[0].id);
        void loadBlockState(rows[0].id);
      }
    })();
    // Boot only once; subsequent changes are driven by search, view and polling.
    // intentionally: react-hooks rule suppressed
  }, []);

  const initialSearchRef = useRef(true);
  useEffect(() => {
    if (!bootedRef.current) return;
    if (initialSearchRef.current) {
      initialSearchRef.current = false;
      return;
    }
    const timer = setTimeout(() => void loadList(), 250);
    return () => clearTimeout(timer);
  }, [search, view, loadList]);

  useEffect(() => {
    if (!activeId) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = async () => {
      if (document.hidden) return;
      if (pollBusyRef.current) return;
      pollBusyRef.current = true;
      try {
        await loadThread(activeId, true);
        await loadList(true);
      } finally {
        pollBusyRef.current = false;
      }
    };
    const start = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(() => void tick(), connection === "live" ? 8000 : 4000);
    };
    start();
    const onVisibility = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, [activeId, connection, loadList, loadThread]);

  useEffect(() => {
    if (!activeId) return;
    let closed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const clearRetry = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const handleEvent = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as { conversationId?: string };
        if (!data.conversationId) return;
        if (data.conversationId === activeId) void loadThread(activeId, true);
        void loadList(true);
      } catch {
        // A malformed event is ignored; polling still reconciles the thread.
      }
    };

    const connect = () => {
      if (closed) return;
      clearRetry();
      setConnection(attempt === 0 ? "connecting" : "reconnecting");
      try {
        source = new EventSource("/api/chat/stream");
      } catch {
        setConnection("offline");
        retryTimer = setTimeout(connect, 4000);
        return;
      }
      source.onopen = () => {
        attempt = 0;
        setConnection("live");
      };
      source.addEventListener("message", handleEvent);
      source.onerror = () => {
        if (closed) return;
        source?.close();
        source = null;
        setConnection("reconnecting");
        const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5));
        attempt = Math.min(attempt + 1, 6);
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      closed = true;
      clearRetry();
      source?.removeEventListener("message", handleEvent);
      source?.close();
      source = null;
    };
  }, [activeId, loadList, loadThread]);

  useEffect(() => {
    const onUnread = () => {
      void fetch("/api/chat/unread", { cache: "no-store", credentials: "same-origin" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data: { unread?: number } | null) => {
          if (data && typeof data.unread === "number") setUnreadTotal(data.unread);
        })
        .catch(() => undefined);
    };
    window.addEventListener(CHAT_UNREAD_EVENT, onUnread);
    return () => window.removeEventListener(CHAT_UNREAD_EVENT, onUnread);
  }, []);

  function selectConversation(id: string) {
    if (id === activeId) {
      setMobileThread(true);
      return;
    }
    setActiveId(id);
    setMobileThread(true);
    setThread(null);
    setMenuOpen(false);
    setReply(null);
    lastMessageIdRef.current = "";
    void loadThread(id);
    void loadBlockState(id);
  }

  async function refreshAfterAction() {
    if (activeId) await loadThread(activeId, true);
    await loadList(true);
  }

  async function archiveConversation(next: boolean) {
    if (!activeId) return;
    try {
      await fetchJson(`/api/chat/conversations/${encodeURIComponent(activeId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ archived: next }),
      });
      setNotice(next ? "Conversation archived." : "Conversation restored to your inbox.");
      setMenuOpen(false);
      await loadList();
      if (next && view === "active") {
        setThread(null);
        setActiveId("");
        setMobileThread(false);
      } else {
        await refreshAfterAction();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to archive this conversation.");
    }
  }

  async function hideConversation() {
    if (!activeId) return;
    if (!(await confirmAction({ title: "Delete this conversation?", message: "It will be removed from your inbox. A new message from the buyer or seller will bring it back.", confirmLabel: "Delete conversation", danger: true }))) return;
    try {
      await fetchJson(`/api/chat/conversations/${encodeURIComponent(activeId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hidden: true }),
      });
      setNotice("Conversation removed from your inbox.");
      setMenuOpen(false);
      setThread(null);
      setActiveId("");
      setMobileThread(false);
      await loadList();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to remove this conversation.");
    }
  }

  async function toggleBlock() {
    if (!activeId) return;
    const next = !blocked;
    if (next && !(await confirmAction({ title: "Block this person?", message: "They will not be able to send new messages in this conversation.", confirmLabel: "Block person" }))) return;
    try {
      await fetchJson(`/api/chat/conversations/${encodeURIComponent(activeId)}/block`, {
        method: next ? "POST" : "DELETE",
        headers: { "content-type": "application/json" },
        ...(next ? { body: JSON.stringify({ reason: "Blocked from chat" }) } : {}),
      });
      setBlocked(next);
      setNotice(next ? "This person is blocked from messaging you." : "This person can message you again.");
      setMenuOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update the block.");
    }
  }

  async function submitReport() {
    if (!activeId) return;
    try {
      await fetchJson(`/api/chat/conversations/${encodeURIComponent(activeId)}/reports`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: reportReason, ...(reportDetails.trim() ? { details: reportDetails.trim() } : {}) }),
      });
      setReportOpen(false);
      setReportDetails("");
      setNotice("Report sent to ANAN Trust & Safety. Only this conversation can be reviewed by moderators.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to send this report.");
    }
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || !files.length) return;
    if (!activeId) return;
    const remaining = 5 - pendingAttachments.length;
    if (remaining <= 0) {
      setError("You can attach up to 5 files to one message.");
      return;
    }
    setUploading(true);
    setError("");
    try {
      const accepted: PendingAttachment[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        if (file.size > 12 * 1024 * 1024) throw new Error(`${file.name} is larger than 12 MB.`);
        const dataBase64 = await fileToBase64(file);
        const data = (await fetchJson("/api/chat/attachments", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type || "application/octet-stream",
            sizeBytes: file.size,
            dataBase64,
          }),
        })) as { attachment: PendingAttachment };
        accepted.push(data.attachment);
      }
      setPendingAttachments((current) => [...current, ...accepted]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to attach this file.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function onDraftChange(value: string) {
    setDraft(value);
    if (!activeId) return;
    const now = Date.now();
    if (typingSentRef.current === 0 || now - typingSentRef.current > 3000) {
      typingSentRef.current = now;
      void fetch(`/api/chat/conversations/${encodeURIComponent(activeId)}/typing`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ typing: Boolean(value.trim()) }),
      }).catch(() => undefined);
    }
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      typingSentRef.current = 0;
      if (!activeId) return;
      void fetch(`/api/chat/conversations/${encodeURIComponent(activeId)}/typing`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ typing: false }),
      }).catch(() => undefined);
    }, 2500);
  }

  async function sendMessage() {
    if (!activeId || sending) return;
    const body = draft.trim();
    if (!body && !pendingAttachments.length) return;
    setSending(true);
    setError("");
    try {
      const data = (await fetchJson(`/api/chat/conversations/${encodeURIComponent(activeId)}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body,
          clientMessageId: newIdempotencyKey(),
          ...(reply ? { replyToId: reply.id } : {}),
          ...(pendingAttachments.length ? { attachmentIds: pendingAttachments.map((item) => item.id) } : {}),
        }),
      })) as { message: ChatMessage; duplicate: boolean };
      setThread((current) => {
        if (!current) return current;
        if (current.messages.some((message) => message.id === data.message.id)) return current;
        return { ...current, messages: [...current.messages, data.message] };
      });
      setDraft("");
      setReply(null);
      setPendingAttachments([]);
      lastMessageIdRef.current = data.message.id;
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
      void loadList(true);
      void fetch(`/api/chat/conversations/${encodeURIComponent(activeId)}/typing`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ typing: false }),
      }).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to send this message.");
    } finally {
      setSending(false);
    }
  }

  async function react(messageId: string, emoji: string) {
    setReactionFor("");
    try {
      const data = (await fetchJson(`/api/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ emoji }),
      })) as { reactions: ChatReaction[] };
      setThread((current) =>
        current
          ? { ...current, messages: current.messages.map((message) => (message.id === messageId ? { ...message, reactions: data.reactions } : message)) }
          : current,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to add this reaction.");
    }
  }

  const activeSummary = conversations.find((item) => item.id === activeId);
  const current = thread?.conversation;
  const product = current?.product ?? activeSummary?.product;
  const counterpart = current?.counterpart ?? activeSummary?.counterpart;
  const archived = current?.archived ?? activeSummary?.archived ?? false;
  const messages = thread?.messages ?? [];
  const visibleConversations = conversations;
  const title = mode === "seller" ? "Customer messages" : "Chat with sellers";

  return (
    <section className="flex min-h-[640px] flex-col overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white shadow-[0_4px_12px_0_rgba(0,0,0,0.05)] lg:h-[calc(100dvh-160px)] lg:min-h-[680px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAEAEC] px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-[.18em] text-[#C21847]">
            {mode === "seller" ? "Seller inbox" : "Marketplace conversations"}
          </p>
          <h1 className="mt-0.5 text-[19px] font-extrabold tracking-[-.03em] text-[#282C3F] sm:text-[22px]">{title}</h1>
          <p className="mt-0.5 hidden text-[11px] text-[#535766] sm:block">
            {mode === "seller"
              ? "Answer product questions, share stock updates and keep every order conversation in one place."
              : "Ask about size, colour, stock, delivery, warranty or an order — always with the product attached."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${
            connection === "live"
              ? "border-[#C8EBDD] bg-[#F2FBF7] text-[#087A65]"
              : connection === "reconnecting" || connection === "connecting"
                ? "border-[#FFD9A8] bg-[#FFF8EE] text-[#9A6200]"
                : "border-[#FFD6DE] bg-[#FFF7F9] text-[#B4233C]"
          }`} aria-live="polite">
            <span className={`h-1.5 w-1.5 rounded-full ${
              connection === "live" ? "bg-[#03A685]" : connection === "offline" ? "bg-[#B4233C]" : "animate-pulse bg-[#F59E0B]"
            }`} aria-hidden />
            {connection === "live" ? "Live" : connection === "connecting" ? "Connecting…" : connection === "reconnecting" ? "Reconnecting…" : "Offline · polling"}
          </span>
          {unreadTotal > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF0F4] px-2.5 py-1 text-[10px] font-bold text-[#C21847]">
              <MessageCircle size={12} aria-hidden /> {unreadTotal} unread
            </span>
          ) : null}
          <span className="hidden items-center gap-1.5 rounded-full border border-[#EAEAEC] px-2.5 py-1 text-[10px] font-semibold text-[#535766] sm:inline-flex">
            <ShieldAlert size={12} className="text-[#03A685]" aria-hidden /> Participant-only
          </span>
        </div>
      </div>

      {error ? (
        <div role="alert" className="flex items-start justify-between gap-3 border-b border-[#FFD6DE] bg-[#FFF7F9] px-4 py-2.5 text-[11.5px] font-semibold text-[#B4233C]">
          <span>{error}</span>
          <span className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => { setError(""); void loadList(); if (activeId) void loadThread(activeId, true); }} className="rounded-[3px] border border-[#FFD6DE] bg-white px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[.04em] text-[#B4233C] hover:bg-[#FFF0F4]">Retry</button>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error" className="shrink-0"><X size={14} /></button>
          </span>
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="flex items-start justify-between gap-3 border-b border-[#C8EBDD] bg-[#F2FBF7] px-4 py-2.5 text-[11.5px] font-semibold text-[#087A65]">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice" className="shrink-0"><X size={14} /></button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside className={`min-h-0 w-full shrink-0 flex-col border-r border-[#EAEAEC] bg-white lg:flex lg:w-[318px] xl:w-[340px] ${mobileThread && activeId ? "hidden" : "flex"}`} aria-label="Conversations">
          <div className="border-b border-[#EAEAEC] px-3.5 py-3">
            <div className="flex h-9 items-center gap-2 rounded-[4px] bg-[#F5F5F6] px-2.5 focus-within:bg-white focus-within:ring-1 focus-within:ring-[#D4D5D9]">
              <Search size={14} className="shrink-0 text-[#5F636E]" aria-hidden />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={mode === "seller" ? "Search buyer, product or message" : "Search store, product or message"}
                aria-label="Search conversations"
                className="w-full bg-transparent text-[11.5px] text-[#282C3F] outline-none placeholder:text-[#5F636E]"
              />
              {search ? (
                <button type="button" onClick={() => setSearch("")} aria-label="Clear search"><X size={13} className="text-[#5F636E]" /></button>
              ) : null}
            </div>
            <div className="mt-2.5 flex items-center gap-1 rounded-[4px] bg-[#F5F5F6] p-1">
              {(["active", "archived"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setView(item)}
                  className={`flex h-7 flex-1 items-center justify-center gap-1 rounded-[3px] text-[10px] font-bold uppercase tracking-[.06em] transition ${
                    view === item ? "bg-white text-[#282C3F] shadow-sm" : "text-[#5F636E] hover:text-[#535766]"
                  }`}
                >
                  {item === "archived" ? <Archive size={11} aria-hidden /> : null}
                  {item === "active" ? "Inbox" : "Archived"}
                </button>
              ))}
            </div>
          </div>

          <div className="soft-scrollbar min-h-0 flex-1 overflow-y-auto">
            {loadingList && !conversations.length ? (
              <div className="space-y-1 p-3">
                {[0, 1, 2, 3].map((item) => <div key={item} className="h-[74px] animate-pulse rounded-[4px] bg-[#F5F5F6]" />)}
              </div>
            ) : visibleConversations.length ? (
              visibleConversations.map((item) => (
                <ConversationRow key={item.id} item={item} active={item.id === activeId} onSelect={() => selectConversation(item.id)} />
              ))
            ) : (
              <div className="px-5 py-12 text-center">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FFF0F4] text-[#C21847]">
                  {view === "archived" ? <Archive size={20} aria-hidden /> : <MessageCircle size={21} aria-hidden />}
                </span>
                <p className="mt-3 text-[13px] font-bold text-[#282C3F]">{view === "archived" ? "No archived conversations" : "No conversations yet"}</p>
                <p className="mt-1 text-[11px] leading-5 text-[#5F636E]">
                  {view === "archived"
                    ? "Archived conversations stay here until you restore them."
                    : mode === "seller"
                      ? "Buyer questions will appear here as soon as they message your store."
                      : "Open a product and tap Chat with Seller to ask about size, stock or delivery."}
                </p>
                {mode === "buyer" && view === "active" ? (
                  <Link href="/products" className="mt-4 inline-flex h-9 items-center rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-4 text-[10.5px] font-bold uppercase tracking-[.06em] text-white">
                    Browse products
                  </Link>
                ) : null}
              </div>
            )}
          </div>
        </aside>

        <div className={`min-h-0 min-w-0 flex-1 flex-col bg-[#FAFAFB] lg:flex ${mobileThread && activeId ? "flex" : "hidden"}`}>
          {!activeId && !starting ? (
            <div className="grid flex-1 place-items-center px-6 py-12 text-center">
              <div>
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white text-[#C21847] shadow-[0_4px_12px_rgba(40,44,63,.06)]">
                  <MessageCircle size={27} aria-hidden />
                </span>
                <h2 className="mt-4 text-[17px] font-extrabold text-[#282C3F]">Select a conversation</h2>
                <p className="mx-auto mt-1.5 max-w-[300px] text-[11.5px] leading-5 text-[#5F636E]">
                  Every chat is tied to a product, so you never have to repeat which item you are asking about.
                </p>
              </div>
            </div>
          ) : starting ? (
            <div className="grid flex-1 place-items-center px-6 text-center">
              <div>
                <LoaderCircle size={26} className="mx-auto animate-spin text-[#C21847]" aria-hidden />
                <p className="mt-3 text-[12px] font-bold text-[#282C3F]">Opening your product conversation…</p>
                <p className="mt-1 text-[10.5px] text-[#5F636E]">Connecting you with the seller and attaching the product.</p>
              </div>
            </div>
          ) : loadingThread && !thread ? (
            <div className="flex flex-1 items-center justify-center">
              <LoaderCircle size={24} className="animate-spin text-[#C21847]" aria-hidden />
              <span className="sr-only">Loading conversation</span>
            </div>
          ) : current && counterpart ? (
            <>
              <header className="flex min-h-[66px] items-center gap-3 border-b border-[#EAEAEC] bg-white px-3 py-2.5 sm:px-4">
                <button type="button" onClick={() => setMobileThread(false)} aria-label="Back to conversations" className="grid h-9 w-9 shrink-0 place-items-center rounded-[4px] text-[#535766] hover:bg-[#F5F5F6] lg:hidden">
                  <ArrowLeft size={17} />
                </button>
                <span className="relative shrink-0">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-[#282C3F] text-[12px] font-bold text-white">{avatarText(counterpart.name)}</span>
                  {counterpart.online ? <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#03A685]" /> : null}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-bold text-[#282C3F]">{counterpart.name}</p>
                  <p className="mt-0.5 truncate text-[10px] font-medium text-[#03A685]">
                    {counterpart.typing ? "Typing…" : counterpart.online ? "Online now" : "Usually replies when the store is open"}
                    <span className="mx-1.5 text-[#D4D5D9]">·</span>
                    <span className="font-normal text-[#5F636E]">{product?.nameEn}</span>
                  </p>
                </div>
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setMenuOpen((value) => !value)}
                    aria-label="Conversation options"
                    aria-expanded={menuOpen}
                    className="grid h-9 w-9 place-items-center rounded-[4px] border border-[#EAEAEC] bg-white text-[#535766] transition hover:border-[#D4D5D9] hover:text-[#282C3F]"
                  >
                    <MoreVertical size={16} />
                  </button>
                  {menuOpen ? (
                    <div className="absolute right-0 top-11 z-30 w-[210px] overflow-hidden rounded-[4px] border border-[#EAEAEC] bg-white py-1 shadow-[0_8px_28px_rgba(40,44,63,.16)]">
                      <button type="button" onClick={() => void archiveConversation(!archived)} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[11.5px] font-semibold text-[#282C3F] hover:bg-[#F5F5F6]">
                        {archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
                        {archived ? "Restore to inbox" : "Archive conversation"}
                      </button>
                      <button type="button" onClick={() => void toggleBlock()} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[11.5px] font-semibold text-[#282C3F] hover:bg-[#F5F5F6]">
                        <Ban size={14} aria-hidden /> {blocked ? "Unblock this person" : "Block this person"}
                      </button>
                      <button type="button" onClick={() => { setReportOpen(true); setMenuOpen(false); }} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[11.5px] font-semibold text-[#B4233C] hover:bg-[#FFF7F9]">
                        <Flag size={14} aria-hidden /> Report to ANAN
                      </button>
                      <div className="my-1 border-t border-[#EAEAEC]" />
                      <button type="button" onClick={() => void hideConversation()} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-[11.5px] font-semibold text-[#B4233C] hover:bg-[#FFF7F9]">
                        <Trash2 size={14} aria-hidden /> Delete from inbox
                      </button>
                    </div>
                  ) : null}
                </div>
              </header>

              <div className="soft-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5">
                <div className="mx-auto max-w-[760px]">
                  <div className="mb-4 flex items-start gap-2.5 rounded-[4px] border border-[#EAEAEC] bg-white p-3">
                    <Photo product={current.product} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#5F636E]">Product conversation</p>
                      <p className="mt-0.5 truncate text-[11.5px] font-bold text-[#282C3F]">{current.product.nameEn}</p>
                      <p className="mt-0.5 text-[10.5px] text-[#535766]">
                        {formatTaka(current.product.pricePaisa)}
                        <span className="mx-1.5 text-[#D4D5D9]">·</span>
                        {current.product.stockOnHand > 0 ? `${current.product.stockOnHand} in stock` : "Out of stock"}
                      </p>
                    </div>
                    <Link href={`/products/${encodeURIComponent(current.product.slug)}`} className="shrink-0 text-[10px] font-bold uppercase tracking-[.04em] text-[#C21847] hover:underline">
                      View
                    </Link>
                  </div>

                  {current.order ? (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2.5">
                      <p className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#535766]">
                        <Package size={13} className="text-[#C21847]" aria-hidden /> Order
                        <span className="font-mono text-[10px] text-[#282C3F]">#{current.order.id.slice(-8)}</span>
                        <span className="rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.04em] text-[#535766]">{current.order.status.replaceAll("_", " ")}</span>
                      </p>
                      <Link href={`/orders/${encodeURIComponent(current.order.id)}`} className="text-[10px] font-bold uppercase tracking-[.04em] text-[#C21847] hover:underline">
                        Track order
                      </Link>
                    </div>
                  ) : null}

                  {blocked ? (
                    <div className="mb-4 rounded-[4px] border border-[#FFD6DE] bg-[#FFF7F9] px-3 py-2.5 text-[10.5px] font-semibold text-[#B4233C]">
                      You blocked this person. Unblock them from the options menu to continue messaging.
                    </div>
                  ) : null}

                  {messages.length ? (
                    messages.map((message, index) => {
                      const previous = messages[index - 1];
                      const showDay = !previous || new Date(previous.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
                      return (
                        <div key={message.id}>
                          {showDay ? (
                            <div className="my-4 flex items-center gap-3">
                              <span className="h-px flex-1 bg-[#EAEAEC]" />
                              <span className="text-[9px] font-bold uppercase tracking-[.12em] text-[#5F636E]">{dayLabel(message.createdAt)}</span>
                              <span className="h-px flex-1 bg-[#EAEAEC]" />
                            </div>
                          ) : null}
                          <div className={`group/message relative mb-2.5 flex ${message.mine ? "justify-end" : "justify-start"}`}>
                            <div className={`max-w-[86%] sm:max-w-[74%] ${message.mine ? "items-end" : "items-start"}`}>
                              <div className={`relative rounded-[10px] px-3.5 py-2.5 shadow-sm ${message.mine ? "rounded-br-[2px] bg-[#D61C4E] hover:bg-[#C21847] text-white" : "rounded-bl-[2px] border border-[#EAEAEC] bg-white text-[#282C3F]"}`}>
                                {message.replyTo ? (
                                  <div className={`mb-2 rounded-[4px] border-l-2 px-2 py-1 text-[10px] ${message.mine ? "border-white/70 bg-white/10 text-white/85" : "border-[#FF3F6C] bg-[#FFF0F4] text-[#535766]"}`}>
                                    <p className="font-bold">{message.replyTo.mine ? "You" : counterpart.name}</p>
                                    <p className="mt-0.5 line-clamp-2">{message.replyTo.body || "Attachment"}</p>
                                  </div>
                                ) : null}
                                {message.attachments.length ? (
                                  <div className={`mb-1.5 grid gap-1.5 ${message.attachments.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                                    {message.attachments.map((attachment) =>
                                      attachment.kind === "IMAGE" ? (
                                        <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-[4px] bg-black/5">
                                          <img src={attachment.url} alt={attachment.fileName} className="max-h-[260px] w-full object-cover" />
                                        </a>
                                      ) : attachment.kind === "VIDEO" ? (
                                        <video key={attachment.id} controls preload="metadata" className="max-h-[260px] w-full rounded-[4px] bg-black">
                                          <source src={attachment.url} type={attachment.mimeType} />
                                        </video>
                                      ) : (
                                        <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer" className={`flex items-center gap-2.5 rounded-[4px] p-2 ${message.mine ? "bg-white/15" : "bg-[#F5F5F6]"}`}>
                                          <FileText size={18} className="shrink-0" aria-hidden />
                                          <span className="min-w-0">
                                            <span className="block truncate text-[10.5px] font-bold">{attachment.fileName}</span>
                                            <span className={`block text-[9px] ${message.mine ? "text-white/75" : "text-[#5F636E]"}`}>{fileSize(attachment.sizeBytes)}</span>
                                          </span>
                                        </a>
                                      ),
                                    )}
                                  </div>
                                ) : null}
                                {message.body ? <p className="whitespace-pre-wrap break-words text-[12.5px] leading-5">{message.body}</p> : null}
                                <div className={`mt-1 flex items-center justify-end gap-1 text-[9px] ${message.mine ? "text-white/75" : "text-[#5F636E]"}`}>
                                  <span>{timeLabel(message.createdAt)}</span>
                                  {message.mine ? (
                                    message.read ? <CheckCheck size={12} aria-label="Read" /> : message.delivered ? <CheckCheck size={12} className="opacity-60" aria-label="Delivered" /> : <Check size={12} className="opacity-60" aria-label="Sent" />
                                  ) : null}
                                </div>
                                {message.reactions.length ? (
                                  <div className={`mt-1.5 flex flex-wrap gap-1 ${message.mine ? "justify-end" : "justify-start"}`}>
                                    {message.reactions.map((reaction) => (
                                      <button
                                        key={reaction.emoji}
                                        type="button"
                                        onClick={() => void react(message.id, reaction.emoji)}
                                        className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9.5px] ${reaction.mine ? "border-current bg-white/20" : "border-[#EAEAEC] bg-white text-[#535766]"}`}
                                        aria-label={`${reaction.emoji} ${reaction.count}${reaction.mine ? ", including you" : ""}`}
                                      >
                                        {reaction.emoji} {reaction.count}
                                      </button>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                              <div className={`mt-0.5 flex items-center gap-1 opacity-0 transition group-hover/message:opacity-100 group-focus-within/message:opacity-100 ${message.mine ? "justify-end" : "justify-start"}`}>
                                <button type="button" onClick={() => setReactionFor(reactionFor === message.id ? "" : message.id)} aria-label="React to message" className="grid h-6 w-6 place-items-center rounded-full text-[#5F636E] hover:bg-white hover:text-[#C21847]">
                                  <SmilePlus size={12} />
                                </button>
                                <button type="button" onClick={() => setReply({ id: message.id, body: message.body })} aria-label="Reply to message" className="grid h-6 w-6 place-items-center rounded-full text-[#5F636E] hover:bg-white hover:text-[#C21847]">
                                  <ArrowLeft size={12} className="rotate-45" />
                                </button>
                              </div>
                              {reactionFor === message.id ? (
                                <div className={`mt-1 flex gap-1 rounded-full border border-[#EAEAEC] bg-white px-2 py-1 shadow-md ${message.mine ? "ml-auto" : ""}`}>
                                  {REACTIONS.map((emoji) => (
                                    <button key={emoji} type="button" onClick={() => void react(message.id, emoji)} className="grid h-7 w-7 place-items-center rounded-full text-[15px] transition hover:bg-[#FFF0F4]">
                                      {emoji}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-4 py-8 text-center">
                      <MessageCircle size={22} className="mx-auto text-[#C21847]" aria-hidden />
                      <p className="mt-2 text-[12px] font-bold text-[#282C3F]">Start with the product</p>
                      <p className="mx-auto mt-1 max-w-[360px] text-[10.5px] leading-5 text-[#5F636E]">
                        Ask about size, colour, stock, delivery charge, warranty, return policy or a discount. The seller can see the product with your message.
                      </p>
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>
              </div>

              <div className="border-t border-[#EAEAEC] bg-white px-3 py-2.5 sm:px-4">
                {reply ? (
                  <div className="mb-2 flex items-start justify-between gap-2 rounded-[4px] border-l-2 border-[#FF3F6C] bg-[#FFF0F4] px-2.5 py-1.5">
                    <div className="min-w-0">
                      <p className="text-[9.5px] font-bold uppercase tracking-[.04em] text-[#C21847]">Replying</p>
                      <p className="mt-0.5 truncate text-[10.5px] text-[#535766]">{reply.body || "Attachment"}</p>
                    </div>
                    <button type="button" onClick={() => setReply(null)} aria-label="Cancel reply"><X size={13} className="text-[#535766]" /></button>
                  </div>
                ) : null}
                {pendingAttachments.length ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {pendingAttachments.map((attachment) => (
                      <span key={attachment.id} className="inline-flex max-w-full items-center gap-1.5 rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] px-2 py-1 text-[10px] font-semibold text-[#535766]">
                        <Paperclip size={11} aria-hidden /> <span className="max-w-[140px] truncate">{attachment.fileName}</span>
                        <button type="button" onClick={() => setPendingAttachments((items) => items.filter((item) => item.id !== attachment.id))} aria-label={`Remove ${attachment.fileName}`}><X size={11} /></button>
                      </span>
                    ))}
                  </div>
                ) : null}
                <div className="flex items-end gap-2">
                  <input ref={fileInputRef} type="file" multiple hidden accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime,application/pdf,application/zip,text/plain,.doc,.docx,.xls,.xlsx" onChange={(event) => void uploadFiles(event.target.files)} />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading || Boolean(blocked)}
                    aria-label="Attach a photo, video or file"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] border border-[#D4D5D9] text-[#535766] transition hover:border-[#FF3F6C] hover:text-[#C21847] disabled:opacity-40"
                  >
                    {uploading ? <LoaderCircle size={17} className="animate-spin" /> : <ImagePlus size={17} />}
                  </button>
                  <div className="flex min-h-10 flex-1 items-center rounded-[4px] border border-[#D4D5D9] bg-white px-3 focus-within:border-[#FF3F6C] focus-within:ring-2 focus-within:ring-[#FFF0F4]">
                    <textarea
                      value={draft}
                      onChange={(event) => onDraftChange(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          void sendMessage();
                        }
                      }}
                      rows={1}
                      maxLength={4000}
                      placeholder={blocked ? "Unblock this person to send a message" : "Write a message about this product…"}
                      disabled={Boolean(blocked)}
                      aria-label="Message"
                      className="max-h-28 min-h-[38px] w-full resize-none bg-transparent py-2.5 text-[12.5px] text-[#282C3F] outline-none placeholder:text-[#5F636E] disabled:cursor-not-allowed"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void sendMessage()}
                    disabled={sending || uploading || Boolean(blocked) || (!draft.trim() && !pendingAttachments.length)}
                    aria-label="Send message"
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] px-3.5 text-[10.5px] font-bold uppercase tracking-[.04em] text-white transition hover:bg-[#E6325C] disabled:cursor-not-allowed disabled:opacity-40 sm:px-4"
                  >
                    {sending ? <LoaderCircle size={15} className="animate-spin" /> : <SendHorizontal size={15} />}
                    <span className="hidden sm:inline">{sending ? "Sending" : "Send"}</span>
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[9px] text-[#5F636E]">
                  <span>Enter to send · Shift + Enter for a new line</span>
                  <span className="flex items-center gap-1"><ShieldAlert size={10} aria-hidden /> Keep payments inside ANAN checkout</span>
                </div>
              </div>
            </>
          ) : (
            <div className="grid flex-1 place-items-center px-6 text-center">
              <div>
                <LoaderCircle size={24} className="mx-auto animate-spin text-[#C21847]" aria-hidden />
                <p className="mt-3 text-[11.5px] text-[#5F636E]">Loading this conversation…</p>
              </div>
            </div>
          )}
        </div>

        <aside className="hidden w-[286px] shrink-0 flex-col border-l border-[#EAEAEC] bg-white xl:flex" aria-label="Product information">
          {product ? (
            <>
              <div className="border-b border-[#EAEAEC] px-4 py-3">
                <p className="text-[9px] font-bold uppercase tracking-[.18em] text-[#5F636E]">Product context</p>
                <p className="mt-1 text-[11px] leading-4 text-[#535766]">Attached to this conversation</p>
              </div>
              <div className="soft-scrollbar flex-1 overflow-y-auto p-4">
                <div className="overflow-hidden rounded-[4px] border border-[#EAEAEC]">
                  <div className="aspect-square bg-[#F5F5F6]">
                    {product.image ? (
                      <img src={product.image.url} alt={product.image.altText || product.nameEn} className="h-full w-full object-cover" />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-[#5F636E]"><Package size={30} aria-hidden /></span>
                    )}
                  </div>
                  <div className="p-3">
                    <p className="line-clamp-2 text-[12px] font-bold leading-5 text-[#282C3F]">{product.nameEn}</p>
                    <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                      <span className="text-[15px] font-extrabold text-[#282C3F]">{formatTaka(product.pricePaisa)}</span>
                      {product.compareAtPricePaisa ? <span className="text-[10px] text-[#5F636E] line-through">{formatTaka(product.compareAtPricePaisa)}</span> : null}
                    </div>
                    <p className={`mt-1 text-[10px] font-bold ${product.stockOnHand > 0 ? "text-[#03A685]" : "text-[#FF5722]"}`}>
                      {product.stockOnHand > 0 ? `${product.stockOnHand} in stock` : "Out of stock"}
                    </p>
                    <Link href={`/products/${encodeURIComponent(product.slug)}`} className="mt-3 flex h-9 items-center justify-center rounded-[4px] bg-[#D61C4E] hover:bg-[#C21847] text-[10.5px] font-bold uppercase tracking-[.06em] text-white transition hover:bg-[#E6325C]">
                      View product
                    </Link>
                  </div>
                </div>

                <dl className="mt-4 space-y-2.5">
                  <div>
                    <dt className="text-[9px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Seller</dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-[#282C3F]">
                      <Store size={12} className="text-[#C21847]" aria-hidden /> {counterpart?.storeName || counterpart?.name}
                    </dd>
                  </div>
                  {counterpart?.storeSlug ? (
                    <div>
                      <dt className="text-[9px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Store</dt>
                      <dd className="mt-0.5">
                        <Link href={`/stores/${encodeURIComponent(counterpart.storeSlug)}`} className="text-[11px] font-semibold text-[#C21847] hover:underline">Visit storefront</Link>
                      </dd>
                    </div>
                  ) : null}
                  {product.warrantyDays ? (
                    <div>
                      <dt className="text-[9px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Warranty</dt>
                      <dd className="mt-0.5 text-[11px] text-[#535766]">{product.warrantyDays} days seller warranty</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-[9px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Returns</dt>
                    <dd className="mt-0.5 text-[11px] text-[#535766]">
                      {product.returnEligible && product.returnDays ? `${product.returnDays} days return window` : "Ask the seller about returns"}
                    </dd>
                  </div>
                  {current?.order ? (
                    <div>
                      <dt className="text-[9px] font-bold uppercase tracking-[.1em] text-[#5F636E]">Order</dt>
                      <dd className="mt-0.5">
                        <Link href={`/orders/${encodeURIComponent(current.order.id)}`} className="text-[11px] font-semibold text-[#C21847] hover:underline">
                          #{current.order.id.slice(-8)} · {current.order.status.replaceAll("_", " ")}
                        </Link>
                      </dd>
                    </div>
                  ) : null}
                </dl>

                <div className="mt-4 rounded-[4px] border border-[#EAEAEC] bg-[#FAFAFB] p-3">
                  <p className="flex items-center gap-1.5 text-[10px] font-bold text-[#282C3F]"><ShieldAlert size={13} className="text-[#03A685]" aria-hidden /> Safe marketplace chat</p>
                  <p className="mt-1 text-[10px] leading-4 text-[#5F636E]">
                    Only you and the seller can read this conversation. ANAN moderators can review it only if a report is filed, and every review is audit-logged.
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="grid flex-1 place-items-center px-5 text-center">
              <div>
                <Package size={24} className="mx-auto text-[#D4D5D9]" aria-hidden />
                <p className="mt-2 text-[11px] text-[#5F636E]">Select a product conversation to see its details here.</p>
              </div>
            </div>
          )}
        </aside>
      </div>

      {reportOpen ? (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-[#282C3F]/60 px-4">
          <div role="dialog" aria-modal="true" aria-labelledby="chat-report-title" className="w-full max-w-[420px] rounded-[4px] bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EAEAEC] px-5 py-4">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#C21847]">Trust &amp; safety</p>
                <h2 id="chat-report-title" className="mt-0.5 text-[16px] font-extrabold text-[#282C3F]">Report this conversation</h2>
              </div>
              <button type="button" onClick={() => setReportOpen(false)} aria-label="Close report form" className="grid h-8 w-8 place-items-center rounded-[4px] text-[#535766] hover:bg-[#F5F5F6]"><X size={16} /></button>
            </div>
            <div className="space-y-3.5 px-5 py-4">
              <label className="block">
                <span className="field-label">What happened?</span>
                <select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="field-input">
                  {REPORT_REASONS.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="field-label">Details (optional)</span>
                <textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} maxLength={2000} rows={4} placeholder="Add anything the moderator should know." className="field-input resize-none" />
              </label>
              <p className="rounded-[4px] bg-[#F5F5F6] px-3 py-2 text-[10px] leading-4 text-[#535766]">
                Filing a report lets an authorised ANAN moderator review only this conversation. The review is recorded in the audit log.
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#EAEAEC] px-5 py-3">
              <button type="button" onClick={() => setReportOpen(false)} className="cta-outline h-9 px-4 text-[10.5px]">Cancel</button>
              <button type="button" onClick={() => void submitReport()} className="cta-primary h-9 px-4 text-[10.5px]">Send report</button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
