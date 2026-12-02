"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, Check } from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";
import { timeAgo } from "@/components/social/social-ui";

type Notification = {
  id: string;
  type: string;
  message: string;
  readAt: string | null;
  createdAt: string;
  actor: { name: string | null } | null;
  post: { id: string } | null;
};

export default function SocialNotificationsPage() {
  const [items, setItems] = useState<Notification[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    fetch("/api/social/notifications", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.message ?? "Sign in to view notifications.");
        setItems(Array.isArray(data) ? data : []);
        setState("ready");
      })
      .catch((error: Error) => {
        setMessage(error.message);
        setState("error");
      });
  }, []);

  async function markAllRead() {
    setBusyId("all");
    const response = await fetch("/api/social/notifications/read-all", { method: "PATCH" });
    if (response.ok) setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
    setBusyId("");
  }

  async function markRead(id: string) {
    setBusyId(id);
    const response = await fetch(`/api/social/notifications/${id}/read`, { method: "PATCH" });
    if (response.ok) {
      setItems((current) => current.map((item) => (item.id === id ? { ...item, readAt: new Date().toISOString() } : item)));
    }
    setBusyId("");
  }

  const unread = items.filter((item) => !item.readAt).length;

  return (
    <SocialShell>
      <div className="mx-auto w-full max-w-2xl px-3 py-5 sm:px-5">
        <header className="flex items-center gap-2">
          <Bell className="text-brand-600" size={20} aria-hidden />
          <h1 className="text-xl font-extrabold tracking-[-.4px] text-[#282C3F]">Notifications</h1>
          {unread ? <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-extrabold text-white">{unread} new</span> : null}
          {unread ? <button type="button" disabled={busyId === "all"} onClick={() => void markAllRead()} className="ml-auto text-[11px] font-extrabold text-brand-700 disabled:opacity-50">{busyId === "all" ? "Marking…" : "Mark all read"}</button> : null}
        </header>

        {state === "loading" ? (
          <div className="mt-4 space-y-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-16 animate-pulse rounded-[4px] bg-[#F5F5F6]" />
            ))}
          </div>
        ) : state === "error" ? (
          <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
            <p className="text-sm font-extrabold text-[#282C3F]">{message}</p>
            <Link href="/login" className="mt-4 inline-flex rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Sign in</Link>
          </div>
        ) : items.length === 0 ? (
          <div className="mt-6 rounded-[4px] border border-dashed border-[#D4D5D9] bg-white px-6 py-14 text-center">
            <p className="text-sm font-extrabold text-[#282C3F]">You are all caught up</p>
            <p className="mt-1.5 text-[12px] text-[#94969F]">Likes, comments and follows on your posts will show up here.</p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-[#F5F5F6] overflow-hidden rounded-[4px] border border-[#F5F5F6] bg-white">
            {items.map((item) => (
              <li key={item.id} className={`flex items-center gap-3 px-4 py-3 ${item.readAt ? "opacity-70" : ""}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${item.readAt ? "bg-[#F5F5F6] text-[#94969F]" : "bg-[#F5F5F6] text-brand-700"}`}>
                  <Bell size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-semibold leading-5 text-[#282C3F]">{item.message}</p>
                  <p className="text-[10.5px] font-semibold text-[#94969F]">{timeAgo(item.createdAt)}</p>
                </div>
                {item.post ? (
                  <Link href={`/social/p/${item.post.id}`} className="shrink-0 text-[11px] font-extrabold text-brand-700">View</Link>
                ) : null}
                {!item.readAt ? (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void markRead(item.id)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-[4px] border border-[#F5F5F6] text-brand-700 disabled:opacity-50"
                    aria-label="Mark as read"
                  >
                    <Check size={14} />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </SocialShell>
  );
}
