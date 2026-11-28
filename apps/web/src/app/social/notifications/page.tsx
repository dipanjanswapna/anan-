"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, Check } from "lucide-react";

type Notification = { id: string; type: string; message: string; readAt: string | null; createdAt: string; actor: { name: string | null } | null; post: { id: string } | null };

export default function SocialNotificationsPage() {
  const [items, setItems] = useState<Notification[]>([]);
  const [message, setMessage] = useState("Loading notifications…");
  const [busyId, setBusyId] = useState("");
  async function load() {
    const response = await fetch("/api/social/notifications");
    const data = await response.json().catch(() => []);
    if (!response.ok) { setMessage(data.message ?? "Sign in to view notifications."); return; }
    setItems(data); setMessage(data.length ? "" : "You are all caught up.");
  }
  useEffect(() => { void load(); }, []);
  async function markRead(id: string) {
    setBusyId(id);
    const response = await fetch(`/api/social/notifications/${id}/read`, { method: "PATCH" });
    if (response.ok) setItems(current => current.map(item => item.id === id ? { ...item, readAt: new Date().toISOString() } : item));
    setBusyId("");
  }
  return <main className="min-h-screen bg-[#faf8ff]"><header className="border-b bg-white"><div className="container-shell flex h-16 items-center justify-between"><Link href="/social" className="font-bold text-[#7434df]">ANAN Social</Link><Link href="/social/saved" className="text-xs font-semibold text-[#765a91]">Saved posts</Link></div></header><section className="container-shell max-w-3xl py-10"><div className="flex items-center gap-2"><Bell className="text-[#7434df]"/><h1 className="text-2xl font-black">Notifications</h1></div>{message ? <p role="status" className="py-16 text-center text-sm text-[#897d98]">{message}</p> : <div className="mt-6 divide-y divide-[#eee7f8] rounded-2xl border border-[#eee7f8] bg-white">{items.map(item=><div key={item.id} className={`flex items-center gap-3 p-4 ${item.readAt?"opacity-65":""}`}><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-[#392a4f]">{item.message}</span><span className="mt-1 block text-[10px] text-[#93889f]">{new Date(item.createdAt).toLocaleString()}</span></span>{item.post ? <Link href="/social" className="text-[11px] font-bold text-[#7434df]">View feed</Link> : null}{!item.readAt ? <button disabled={busyId===item.id} onClick={()=>void markRead(item.id)} className="rounded-lg border border-[#e8e0f2] p-2 text-[#7434df] disabled:opacity-50" aria-label="Mark as read"><Check size={14}/></button> : <span className="text-[10px] text-[#93889f]">Read</span>}</div>)}</div>}</section></main>;
}
