"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

type Item = { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption?: string | null; status: string; creator: { handle: string; displayName: string } };
type Report = { id: string; reason: string; details?: string | null; status: string; post: { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption?: string | null; status: string; creator: { handle: string; displayName: string } } };
type Comment = { id: string; body: string; createdAt: string; user: { name: string | null }; post: { id: string; caption: string | null; creator: { handle: string } } };

export default function SocialModerationPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  async function load() {
    const [response, reportResponse, commentResponse] = await Promise.all([fetch("/api/social/admin/posts"), fetch("/api/social/admin/reports"), fetch("/api/social/admin/comments")]);
    if (response.ok) setItems(await response.json());
    else setMessage(response.status === 401 || response.status === 403 ? "Admin moderation access is required." : "Could not load moderation queue.");
    if (reportResponse.ok) setReports(await reportResponse.json());
    if (commentResponse.ok) setComments(await commentResponse.json());
  }
  useEffect(() => { void load(); }, []);
  async function processMedia(id: string) {
    setBusyId(id); setMessage("");
    try {
      const response = await fetch(`/api/social/admin/posts/${id}/process-media`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Media processing failed.");
      setMessage("Media passed the processing pipeline. Review the processed post before approval.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Media processing failed."); }
    finally { setBusyId(""); }
  }
  async function review(id: string, action: "APPROVE" | "REJECT") {
    setBusyId(id); setMessage("");
    const response = await fetch(`/api/social/admin/posts/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    const data = await response.json();
    setMessage(response.ok ? `Post ${action.toLowerCase()}d.` : data.message ?? "Review failed.");
    await load(); setBusyId("");
  }
  async function reviewReport(id: string, action: "DISMISS" | "HIDE_POST") {
    setBusyId(id); setMessage("");
    const response = await fetch(`/api/social/admin/reports/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    const data = await response.json();
    setMessage(response.ok ? (action === "HIDE_POST" ? "Post hidden and report action recorded." : "Report dismissed.") : data.message ?? "Report review failed.");
    await load(); setBusyId("");
  }
  async function reviewComment(id: string, action: "APPROVE" | "HIDE" | "REMOVE") {
    setBusyId(id); setMessage("");
    const response = await fetch(`/api/social/admin/comments/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? `Comment ${action.toLowerCase()}d.` : data.message ?? "Comment review failed.");
    await load(); setBusyId("");
  }
  return <div><section className="min-w-0"><div className="flex items-center gap-3"><div className="rounded-[4px] bg-[#F5F5F6] p-3 text-[#FF3F6C]"><ShieldCheck/></div><div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">Trust & safety</p><h1 className="mt-1 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Social moderation</h1></div></div><p className="mt-3 text-sm text-[#94969F]">Review every submitted post before it appears in the public feed.</p>{message && <p role="status" className="mt-5 rounded-[4px] bg-white p-3 text-sm">{message}</p>}<div className="mt-6 space-y-4">{items.map(item=><article key={item.id} className="grid gap-4 rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:grid-cols-[220px_1fr]"><div className="aspect-video overflow-hidden rounded-[4px] bg-[#F5F5F6]">{item.mediaType==="IMAGE"?<img src={item.mediaUrl} alt="" className="h-full w-full object-cover"/>:<video src={item.mediaUrl} controls playsInline className="h-full w-full object-cover"/>}</div><div><p className="text-xs font-bold text-[#FF3F6C]">@{item.creator.handle} · {item.creator.displayName}</p><p className="mt-2 text-sm leading-6">{item.caption || "No caption"}</p><p className="mt-2 text-xs text-[#94969F]">{item.status}</p>{item.mediaUrl.includes("/social/quarantine/") ? <p className="mt-2 rounded-[4px] bg-amber-50 p-2 text-xs text-amber-800">Media is quarantined. Approval stays disabled until scanning, sanitization and approved-storage promotion are complete.</p> : null}<div className="mt-4 flex flex-wrap gap-2">{item.mediaUrl.includes("/social/quarantine/") ? <button disabled={busyId===item.id} onClick={()=>void processMedia(item.id)} className="rounded-[4px] border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 disabled:opacity-50">Scan & process media</button> : null}<button disabled={busyId===item.id || item.mediaUrl.includes("/social/quarantine/")} onClick={()=>void review(item.id,"APPROVE")} className="rounded-[4px] bg-[#FF3F6C] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Approve</button><button disabled={busyId===item.id} onClick={()=>void review(item.id,"REJECT")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-[#FF3F6C] disabled:opacity-50">Reject</button></div></div></article>)}{items.length===0 && <div className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-16 text-center text-sm text-[#94969F]">No posts are waiting for review.</div>}</div>
    <section className="mt-12">
      <div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">Community comments</p><h2 className="mt-1 text-[16px] font-extrabold text-[#282C3F]">Pending comments</h2><p className="mt-2 text-sm text-[#94969F]">Comments are private until a moderator approves them.</p></div>
      <div className="mt-5 space-y-3">{comments.map(comment=><article key={comment.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4"><p className="text-sm leading-6">{comment.body}</p><p className="mt-2 text-xs text-[#94969F]">{comment.user.name || "ANAN member"} · @{comment.post.creator.handle} · {comment.post.caption || "Post without caption"}</p><div className="mt-3 flex flex-wrap gap-2"><button disabled={busyId===comment.id} onClick={()=>void reviewComment(comment.id,"APPROVE")} className="rounded-[4px] bg-[#FF3F6C] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Approve</button><button disabled={busyId===comment.id} onClick={()=>void reviewComment(comment.id,"HIDE")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-[#FF3F6C] disabled:opacity-50">Hide</button><button disabled={busyId===comment.id} onClick={()=>void reviewComment(comment.id,"REMOVE")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-[#FF3F6C] disabled:opacity-50">Remove</button></div></article>)}{comments.length===0 && <div className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-10 text-center text-sm text-[#94969F]">No comments are waiting for review.</div>}</div>
    </section>
    <section className="mt-12">
      <div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-[#FF3F6C]">Community reports</p><h2 className="mt-1 text-[16px] font-extrabold text-[#282C3F]">Reported posts</h2><p className="mt-2 text-sm text-[#94969F]">Review user-submitted reports. Hiding a post removes it from public feed and creator storefront.</p></div>
      <div className="mt-5 space-y-4">{reports.map(report=><article key={report.id} className="rounded-[4px] border border-[#EAEAEC] bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-[#FF3F6C]">{report.reason.replaceAll("_"," ")}</p><span className="text-xs text-[#94969F]">{report.status}</span></div><p className="mt-2 text-xs text-[#FF3F6C]">@{report.post.creator.handle} · {report.post.creator.displayName}</p><p className="mt-2 text-sm">{report.post.caption || "No caption"}</p>{report.details && <p className="mt-2 rounded-[4px] bg-[#F5F5F6] p-3 text-sm text-[#94969F]">Reporter note: {report.details}</p>}<div className="mt-4 flex flex-wrap gap-2"><button disabled={busyId===report.id} onClick={()=>void reviewReport(report.id,"HIDE_POST")} className="rounded-[4px] bg-[#FF3F6C] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Hide post</button><button disabled={busyId===report.id} onClick={()=>void reviewReport(report.id,"DISMISS")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-[#FF3F6C] disabled:opacity-50">Dismiss report</button></div></article>)}{reports.length===0 && <div className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-12 text-center text-sm text-[#94969F]">No open reports.</div>}</div>
    </section></section></div>;
}
