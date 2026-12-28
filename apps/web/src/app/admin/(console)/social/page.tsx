"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, ChevronRight, Flag, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { formatTaka } from "@/lib/format";

type Overview = {
  pendingPosts: number; openPostReports: number; openCommentReports: number; openUserReports: number; openAppeals: number; unverifiedCreators: number;
  recentActions: Array<{ id: string; action: string; targetType: string; targetId: string; notes?: string | null; createdAt: string }>;
  queueHealth?: { slaBreachedReports: number; oldestOpenReportAgeHours: number | null };
  moderationAssistant?: { configured: boolean; mode: "ADVISORY" | "MANUAL"; note: string };
};
type QueueMeta = { ageHours: number; priorityLevel: "URGENT" | "HIGH" | "NORMAL"; priorityScore: number; slaTargetHours: number; slaBreached: boolean; openReportsForTarget: number };
type Post = { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption?: string | null; status: string; moderationNotes?: string | null; contentType?: string; audience?: string; location?: string | null; creator: { handle: string; displayName: string } };
type ModerationScore = { risk: number; labels: string[]; recommendedAction: string; humanReviewRequired: boolean };
type Report = { id: string; reason: string; details?: string | null; status: string; createdAt: string; queue?: QueueMeta; post: { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption?: string | null; status: string; creator: { handle: string; displayName: string } } };
type Comment = { id: string; body: string; status?: string; createdAt: string; user: { name: string | null }; post: { id: string; caption: string | null; creator: { handle: string } } };
type CommentReport = { id: string; reason: string; details?: string | null; status: string; createdAt: string; queue?: QueueMeta; comment: { id: string; body: string; status: string; user: { name: string | null }; post: { id: string; creator: { handle: string } } } };
type UserReport = { id: string; reporterUserId: string; reportedUserId: string; reason: string; details?: string | null; status: string; createdAt: string; queue?: QueueMeta };
type Appeal = { id: string; userId: string; targetType: string; targetId: string; message: string; status: string; createdAt: string; queue?: QueueMeta };
type Creator = { id: string; userId: string; handle: string; displayName: string; avatarUrl?: string | null; verifiedAt?: string | null; createdAt: string; user: { isActive: boolean; name: string | null }; _count: { posts: number; followers: number } };

type Attribution = { id: string; orderId: string; postId: string; productNameEn: string; creatorHandle: string; creatorDisplayName: string; attributedAmountPaisa: string; commissionEnabled: boolean; commissionRateBps: number; commissionPaisa: string; status: string; createdAt: string };
type AttributionList = { commission: { enabled: boolean; rateBps: number; payable: boolean }; attributions: Attribution[] };

const tabs = ["Overview", "Posts", "Comments", "Post reports", "Comment reports", "Users", "Appeals", "Creators", "Attributions"] as const;
type Tab = (typeof tabs)[number];

export default function SocialModerationPage() {
  const [tab, setTab] = useState<Tab>("Overview");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentReports, setCommentReports] = useState<CommentReport[]>([]);
  const [userReports, setUserReports] = useState<UserReport[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [attributionList, setAttributionList] = useState<AttributionList | null>(null);
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  const [scores, setScores] = useState<Record<string, ModerationScore | "error">>({});
  const [reportStatus, setReportStatus] = useState("OPEN");
  const [reportReason, setReportReason] = useState("");
  const [appealStatus, setAppealStatus] = useState("OPEN");
  const reasonMissing = !notes.trim();

  async function scorePosts(list: Post[]) {
    const entries = await Promise.all(list.map(async (post) => {
      try {
        const response = await fetch(`/api/social/admin/posts/${post.id}/moderation-score`, { method: "POST" });
        if (!response.ok) return [post.id, "error"] as const;
        return [post.id, await response.json() as ModerationScore] as const;
      } catch {
        return [post.id, "error"] as const;
      }
    }));
    setScores(Object.fromEntries(entries));
  }

  async function load() {
    const responses = await Promise.all([
      fetch("/api/social/admin/overview", { cache: "no-store" }),
      fetch("/api/social/admin/posts", { cache: "no-store" }),
      fetch(`/api/social/admin/reports?status=${reportStatus}${reportReason ? `&reason=${reportReason}` : ""}`, { cache: "no-store" }),
      fetch("/api/social/admin/comments", { cache: "no-store" }),
      fetch("/api/social/admin/comment-reports", { cache: "no-store" }),
      fetch("/api/social/admin/user-reports", { cache: "no-store" }),
      fetch(`/api/social/admin/appeals?status=${appealStatus}`, { cache: "no-store" }),
      fetch("/api/social/admin/creators", { cache: "no-store" }),
      fetch("/api/social/admin/attributions", { cache: "no-store" }),
    ]);
    const [overviewResponse, postResponse, reportResponse, commentResponse, commentReportResponse, userReportResponse, appealResponse, creatorResponse, attributionResponse] = responses;
    let assistantConfigured = false;
    if (overviewResponse.ok) {
      const overviewData = await overviewResponse.json() as Overview;
      setOverview(overviewData);
      assistantConfigured = Boolean(overviewData.moderationAssistant?.configured);
    }
    else if ([401, 403].includes(overviewResponse.status)) setMessage("Admin moderation access is required.");
    else setMessage("Could not load moderation data.");
    if (postResponse.ok) {
      const postList = await postResponse.json() as Post[];
      setPosts(postList);
      // Unconfigured assistant = manual queue: do not fire a doomed score
      // request per post; the overview banner states the mode honestly.
      if (assistantConfigured) void scorePosts(postList);
      else setScores({});
    }
    if (reportResponse.ok) setReports(await reportResponse.json() as Report[]);
    if (commentResponse.ok) setComments(await commentResponse.json() as Comment[]);
    if (commentReportResponse.ok) setCommentReports(await commentReportResponse.json() as CommentReport[]);
    if (userReportResponse.ok) setUserReports(await userReportResponse.json() as UserReport[]);
    if (appealResponse.ok) setAppeals(await appealResponse.json() as Appeal[]);
    if (creatorResponse.ok) setCreators(await creatorResponse.json() as Creator[]);
    if (attributionResponse.ok) setAttributionList(await attributionResponse.json() as AttributionList);
  }
  useEffect(() => { void load(); }, [reportStatus, reportReason, appealStatus]);

  async function act(key: string, path: string, method: "POST" | "PATCH", body?: Record<string, unknown>, success = "Action recorded.") {
    setBusyId(key); setMessage("");
    try {
      const response = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message ?? "Moderation action failed.");
      setMessage(success); setNotes(""); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Moderation action failed."); }
    finally { setBusyId(""); }
  }

  const card = "rounded-[4px] border border-[#EAEAEC] bg-white p-4";
  const decisionNote = (
    <label className="block text-xs font-bold">Decision reason (required for dismiss / hide / warn / suspend / reject)
      <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Reason recorded in the audit log and sent to the affected person" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-sm" />
      {reasonMissing ? <span className="mt-1 block text-[10px] font-semibold text-[#5F636E]">Write a reason to enable those actions.</span> : null}
    </label>
  );
  const queueBadge = (queue?: QueueMeta) => queue ? (
    <span className={`rounded-[3px] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[.06em] ${queue.priorityLevel === "URGENT" ? "bg-red-50 text-red-700" : queue.priorityLevel === "HIGH" ? "bg-amber-50 text-amber-800" : "bg-[#F5F5F6] text-[#535766]"}`}>
      {queue.priorityLevel} · {queue.ageHours}h old{queue.slaBreached ? ` · past ${queue.slaTargetHours}h target` : ""}{queue.openReportsForTarget > 1 ? ` · ${queue.openReportsForTarget} open reports` : ""}
    </span>
  ) : null;

  return (
    <div>
      <section className="min-w-0">
        <div className="flex items-center gap-3">
          <div className="rounded-[4px] bg-[#F5F5F6] p-3 text-brand-600"><ShieldCheck /></div>
          <div><p className="text-[9px] font-bold uppercase tracking-[.2em] text-brand-600">Trust & safety</p><h1 className="mt-1 text-[26px] font-extrabold leading-tight tracking-[-.02em] text-[#282C3F] sm:text-[30px]">Social moderation</h1></div>
        </div>
        <p className="mt-3 max-w-3xl text-sm text-[#5F636E]">Review posts, comments, user reports, copyright complaints and appeals. Every decision is written to the Social moderation audit log; reports alone never issue a permanent ban.</p>
        {message ? <p role="status" className="mt-4 rounded-[4px] bg-white p-3 text-sm text-brand-700">{message}</p> : null}

        <div className="soft-scrollbar mt-6 flex gap-1 overflow-x-auto border-b border-[#EAEAEC] pb-2">
          {tabs.map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={`shrink-0 rounded-[4px] px-3 py-2 text-[10.5px] font-extrabold ${tab === item ? "bg-brand-600 text-white" : "bg-white text-[#535766]"}`}>{item}</button>)}
        </div>

        {tab === "Overview" ? (
          <div className="mt-5 space-y-5">
            {overview?.moderationAssistant ? (
              <p className="rounded-[4px] border border-[#EAEAEC] bg-white p-3 text-xs leading-5 text-[#535766]">
                <span className="font-extrabold text-[#282C3F]">{overview.moderationAssistant.mode === "MANUAL" ? "Manual moderation queue. " : "Advisory assistant configured. "}</span>
                {overview.moderationAssistant.note}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
              {[
                ["Pending posts", overview?.pendingPosts ?? 0], ["Post reports", overview?.openPostReports ?? 0],
                ["Comment reports", overview?.openCommentReports ?? 0], ["User reports", overview?.openUserReports ?? 0],
                ["Open appeals", overview?.openAppeals ?? 0], ["Unverified creators", overview?.unverifiedCreators ?? 0],
                ["Reports past review target", overview?.queueHealth?.slaBreachedReports ?? 0],
                ["Oldest open report (hours)", overview?.queueHealth?.oldestOpenReportAgeHours ?? "—"],
              ].map(([label, value]) => <div key={String(label)} className={card}><p className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">{label}</p><p className="mt-2 text-2xl font-black">{value}</p></div>)}
            </div>
            <section className={card}>
              <h2 className="flex items-center gap-2 font-extrabold"><ShieldAlert size={16} className="text-brand-600" /> Recent moderation actions</h2>
              <ul className="mt-3 divide-y divide-[#F5F5F6]">
                {(overview?.recentActions ?? []).map((action) => <li key={action.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]"><span className="font-bold text-[#282C3F]">{action.action}</span><span className="text-[#5F636E]">{action.targetType} · {action.targetId.slice(0, 12)} · {new Date(action.createdAt).toLocaleString("en-BD")}</span>{action.notes ? <span className="w-full text-[10px] text-[#5F636E]">{action.notes}</span> : null}</li>)}
                {!overview?.recentActions.length ? <li className="py-6 text-center text-xs text-[#5F636E]">No moderation actions yet.</li> : null}
              </ul>
            </section>
          </div>
        ) : null}

        {tab === "Posts" ? <div className="mt-5 space-y-4">
          {decisionNote}
          {posts.map((post) => <article key={post.id} className="grid gap-4 rounded-[4px] border border-[#EAEAEC] bg-white p-4 sm:grid-cols-[220px_1fr]">
            <div className="aspect-video overflow-hidden rounded-[4px] bg-[#F5F5F6]">{post.mediaType === "IMAGE" ? <img src={post.mediaUrl} alt="" className="h-full w-full object-cover" /> : <video src={post.mediaUrl} controls playsInline className="h-full w-full object-cover" />}</div>
            <div>
              <p className="text-xs font-bold text-brand-600">@{post.creator.handle} · {post.creator.displayName}</p>
              <p className="mt-2 text-sm leading-6">{post.caption || "No caption"}</p>
              <p className="mt-2 text-xs text-[#5F636E]">{post.contentType ?? "IMAGE"} · {post.audience ?? "PUBLIC"} {post.location ? `· ${post.location}` : ""} · {post.status}</p>
              {post.moderationNotes ? <p className="mt-2 rounded-[4px] bg-[#F5F5F6] p-2 text-[11px] text-[#535766]">{post.moderationNotes}</p> : null}
              {scores[post.id] && scores[post.id] !== "error" ? (
                <p className="mt-2 rounded-[4px] bg-[#F5F5F6] p-2 text-[11px] text-[#535766]">
                  AI risk: {(scores[post.id] as ModerationScore).risk.toFixed(2)} · {(scores[post.id] as ModerationScore).recommendedAction}
                  {(scores[post.id] as ModerationScore).labels.length ? ` · ${(scores[post.id] as ModerationScore).labels.join(", ")}` : ""}
                  <span className="ml-2 text-[10px]">(advisory; human decision required)</span>
                </p>
              ) : null}
              {scores[post.id] === "error" ? <p className="mt-2 text-[10px] text-[#5F636E]">Risk score unavailable — decide from the post and reports; nothing is auto-approved.</p> : null}
              {post.mediaUrl.includes("/social/quarantine/") ? <p className="mt-2 rounded-[4px] bg-amber-50 p-2 text-xs text-amber-800">Media is quarantined. Process it before approval.</p> : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {post.mediaUrl.includes("/social/quarantine/") ? <button disabled={busyId === post.id} onClick={() => void act(post.id, `/api/social/admin/posts/${post.id}/process-media`, "POST", undefined, "Media processed.")} className="rounded-[4px] border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 disabled:opacity-50">Scan & process</button> : null}
                <button disabled={busyId === post.id || post.mediaUrl.includes("/social/quarantine/")} onClick={() => void act(post.id, `/api/social/admin/posts/${post.id}`, "PATCH", { action: "APPROVE", notes }, "Post approved.")} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Approve</button>
                <button disabled={busyId === post.id || reasonMissing} onClick={() => void act(post.id, `/api/social/admin/posts/${post.id}`, "PATCH", { action: "REJECT", notes }, "Post rejected.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700 disabled:opacity-50">Reject</button>
              </div>
            </div>
          </article>)}
          {posts.length === 0 ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-14 text-center text-sm text-[#5F636E]">No posts are waiting for review.</p> : null}
        </div> : null}

        {tab === "Comments" ? <div className="mt-5 space-y-3">
          {decisionNote}
          {comments.map((comment) => <article key={comment.id} className={card}>
            <p className="text-sm leading-6">{comment.body}</p>
            <p className="mt-2 text-xs text-[#5F636E]">{comment.user.name || "ANAN member"} · @{comment.post.creator.handle} · {comment.status ?? "PENDING_REVIEW"} · {comment.post.caption || "Post without caption"}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busyId === comment.id} onClick={() => void act(comment.id, `/api/social/admin/comments/${comment.id}`, "PATCH", { action: "APPROVE", notes }, "Comment approved.")} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Approve</button>
              <button disabled={busyId === comment.id || reasonMissing} onClick={() => void act(comment.id, `/api/social/admin/comments/${comment.id}`, "PATCH", { action: "HIDE", notes }, "Comment hidden.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700">Hide</button>
              <button disabled={busyId === comment.id || reasonMissing} onClick={() => void act(comment.id, `/api/social/admin/comments/${comment.id}`, "PATCH", { action: "REMOVE", notes }, "Comment removed.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700">Remove</button>
            </div>
          </article>)}
          {comments.length === 0 ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-10 text-center text-sm text-[#5F636E]">No comments in the queue.</p> : null}
        </div> : null}

        {tab === "Post reports" ? <div className="mt-5 space-y-4">
          {decisionNote}
          <div className="flex flex-wrap gap-2">
            <label className="text-xs font-bold">Status
              <select value={reportStatus} onChange={(event) => setReportStatus(event.target.value)} className="ml-2 rounded-[4px] border border-[#EAEAEC] bg-white px-2 py-1.5 text-xs">
                <option value="OPEN">Open</option><option value="DISMISSED">Dismissed</option><option value="ACTION_TAKEN">Action taken</option>
              </select>
            </label>
            <label className="text-xs font-bold">Reason
              <select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="ml-2 rounded-[4px] border border-[#EAEAEC] bg-white px-2 py-1.5 text-xs">
                <option value="">All reasons</option>
                {["SPAM", "HARASSMENT", "HATE", "VIOLENCE", "SEXUAL_CONTENT", "MISINFORMATION", "COPYRIGHT", "OTHER"].map((r) => <option key={r} value={r}>{r.replaceAll("_", " ")}</option>)}
              </select>
            </label>
            <span className="self-center text-[10px] text-[#5F636E]">Sorted by priority: severity, waiting time, repeat reports.</span>
          </div>
          {reports.map((report) => <article key={report.id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex items-center gap-1 text-sm font-bold text-brand-700"><Flag size={14} /> {report.reason.replaceAll("_", " ")}</p><span className="flex items-center gap-2 text-xs text-[#5F636E]">{queueBadge(report.queue)}{report.status}</span></div>
            <p className="mt-2 text-xs text-brand-700">@{report.post.creator.handle} · {report.post.creator.displayName}</p>
            <p className="mt-2 text-sm">{report.post.caption || "No caption"}</p>
            {report.details ? <p className="mt-2 rounded-[4px] bg-[#F5F5F6] p-3 text-sm text-[#5F636E]">Reporter note: {report.details}</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button disabled={busyId === report.id || reasonMissing} onClick={() => void act(report.id, `/api/social/admin/reports/${report.id}`, "PATCH", { action: "HIDE_POST", notes }, "Post hidden and report resolved.")} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Hide post</button>
              <button disabled={busyId === report.id || reasonMissing} onClick={() => void act(report.id, `/api/social/admin/reports/${report.id}`, "PATCH", { action: "DISMISS", notes }, "Report dismissed.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700">Dismiss</button>
            </div>
          </article>)}
          {reports.length === 0 ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-12 text-center text-sm text-[#5F636E]">No post reports match this filter.</p> : null}
        </div> : null}

        {tab === "Comment reports" ? <div className="mt-5 space-y-3">
          {decisionNote}
          {commentReports.map((report) => <article key={report.id} className={card}>
            <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-brand-700">{report.reason.replaceAll("_", " ")} · {report.comment.post.creator.handle} {queueBadge(report.queue)}</p>
            <p className="mt-2 text-sm">{report.comment.body}</p>
            {report.details ? <p className="mt-2 text-[11px] text-[#5F636E]">Reporter: {report.details}</p> : null}
            <div className="mt-3 flex gap-2">
              <button disabled={busyId === report.id || reasonMissing} onClick={() => void act(report.id, `/api/social/admin/comment-reports/${report.id}`, "PATCH", { action: "HIDE_COMMENT", notes }, "Comment hidden.")} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Hide comment</button>
              <button disabled={busyId === report.id || reasonMissing} onClick={() => void act(report.id, `/api/social/admin/comment-reports/${report.id}`, "PATCH", { action: "DISMISS", notes }, "Report dismissed.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700">Dismiss</button>
            </div>
          </article>)}
          {commentReports.length === 0 ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-10 text-center text-sm text-[#5F636E]">No open comment reports.</p> : null}
        </div> : null}

        {tab === "Users" ? <div className="mt-5 space-y-3">
          <p className="text-xs text-[#5F636E]">User reports are reviewed individually. Suspension is reversible and logged; it is never automatic. Warnings and suspensions are sent to the user as an in-app notification with your reason.</p>
          {decisionNote}
          {userReports.map((report) => <article key={report.id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold text-brand-700">{report.reason.replaceAll("_", " ")}</p><span className="flex items-center gap-2 text-xs text-[#5F636E]">{queueBadge(report.queue)}{report.status}</span></div>
            <p className="mt-2 text-[11px] text-[#5F636E]">Reported user: {report.reportedUserId} · Reporter: {report.reporterUserId}</p>
            {report.details ? <p className="mt-2 text-sm">{report.details}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busyId === report.id || reasonMissing} onClick={() => void act(report.id, `/api/social/admin/user-reports/${report.id}`, "PATCH", { action: "DISMISS", notes }, "User report dismissed.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700">Dismiss</button>
              <button disabled={busyId === report.id || reasonMissing} onClick={() => void act(report.id, `/api/social/admin/user-reports/${report.id}`, "PATCH", { action: "WARN", notes }, "Warning recorded.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700">Warn</button>
              <button disabled={busyId === report.id || reasonMissing} onClick={() => void act(report.id, `/api/social/admin/user-reports/${report.id}`, "PATCH", { action: "SUSPEND", notes }, "User suspended.")} className="rounded-[4px] bg-[#282C3F] px-4 py-2 text-xs font-bold text-white">Suspend</button>
            </div>
          </article>)}
          {userReports.length === 0 ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-10 text-center text-sm text-[#5F636E]">No open user reports.</p> : null}
        </div> : null}

        {tab === "Appeals" ? <div className="mt-5 space-y-3">
          {decisionNote}
          <label className="block text-xs font-bold">Status
            <select value={appealStatus} onChange={(event) => setAppealStatus(event.target.value)} className="ml-2 rounded-[4px] border border-[#EAEAEC] bg-white px-2 py-1.5 text-xs">
              <option value="OPEN">Open</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option>
            </select>
          </label>
          {appeals.map((appeal) => <article key={appeal.id} className={card}>
            <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-brand-700">{appeal.targetType} appeal · {appeal.targetId} {queueBadge(appeal.queue)}</p>
            <p className="mt-2 whitespace-pre-line text-sm">{appeal.message}</p>
            <p className="mt-1 text-[10.5px] text-[#5F636E]">{new Date(appeal.createdAt).toLocaleString("en-BD")}</p>
            <div className="mt-3 flex gap-2">
              <button disabled={busyId === appeal.id} onClick={() => void act(appeal.id, `/api/social/admin/appeals/${appeal.id}`, "PATCH", { action: "APPROVE", notes }, "Appeal approved.")} className="rounded-[4px] bg-brand-600 px-4 py-2 text-xs font-bold text-white">Approve</button>
              <button disabled={busyId === appeal.id || reasonMissing} onClick={() => void act(appeal.id, `/api/social/admin/appeals/${appeal.id}`, "PATCH", { action: "REJECT", notes }, "Appeal rejected.")} className="rounded-[4px] border border-[#EAEAEC] px-4 py-2 text-xs font-bold text-brand-700">Reject</button>
            </div>
          </article>)}
          {appeals.length === 0 ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-10 text-center text-sm text-[#5F636E]">No appeals match this filter.</p> : null}
        </div> : null}

        {tab === "Creators" ? <div className="mt-5 space-y-3">
          <label className="block text-xs font-bold">Verification note<input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional audit note" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-sm" /></label>
          {creators.map((creator) => <article key={creator.id} className="flex flex-wrap items-center gap-3 rounded-[4px] border border-[#EAEAEC] bg-white p-4">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-[#F5F5F6] text-sm font-black">{creator.displayName.charAt(0)}</span>
            <div className="min-w-0 flex-1"><p className="flex items-center gap-1 text-sm font-extrabold">{creator.displayName}{creator.verifiedAt ? <BadgeCheck size={14} className="text-brand-600" /> : null}</p><p className="text-[10.5px] text-[#5F636E]">@{creator.handle} · {creator._count.posts} posts · {creator._count.followers} followers · {creator.user.isActive ? "active" : "suspended"}</p></div>
            <div className="flex gap-2">
              <button disabled={busyId === creator.id} onClick={() => void act(creator.id, `/api/social/admin/creators/${creator.id}`, "PATCH", { verified: !creator.verifiedAt, notes }, creator.verifiedAt ? "Creator unverified." : "Creator verified.")} className={`rounded-[4px] px-3 py-2 text-[10px] font-bold ${creator.verifiedAt ? "border border-[#EAEAEC] text-brand-700" : "bg-brand-600 text-white"}`}>{creator.verifiedAt ? "Unverify" : "Verify"}</button>
              <button disabled={busyId === creator.id || (creator.user.isActive && reasonMissing)} onClick={() => void act(creator.id, `/api/social/admin/users/${creator.userId ?? ""}`, "PATCH", { suspended: creator.user.isActive, notes }, creator.user.isActive ? "User suspended." : "User reinstated.")} className="rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[10px] font-bold text-brand-700">{creator.user.isActive ? "Suspend" : "Reinstate"}</button>
            </div>
          </article>)}
          {creators.length === 0 ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-10 text-center text-sm text-[#5F636E]">No creator profiles yet.</p> : null}
        </div> : null}

        {tab === "Attributions" ? <div className="mt-5 space-y-3">
          <p className="text-xs leading-5 text-[#5F636E]">
            Sales credited to a social post through a tagged-product click. Creator commission is{" "}
            {attributionList?.commission.enabled
              ? `recording at ${(attributionList.commission.rateBps / 100).toFixed(2)}% for reporting only`
              : "switched off"}
            {" "}— amounts below are records, not payable balances. No creator payout exists yet.
          </p>
          {(attributionList?.attributions ?? []).map((row) => <article key={row.id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-extrabold">@{row.creatorHandle} · {row.creatorDisplayName}</p>
              <span className="text-[10px] font-bold uppercase tracking-[.08em] text-[#5F636E]">{row.status.replaceAll("_", " ")}</span>
            </div>
            <p className="mt-2 text-xs text-[#5F636E]">{row.productNameEn} · order {row.orderId.slice(0, 12)} · post {row.postId.slice(0, 12)} · {new Date(row.createdAt).toLocaleString("en-BD")}</p>
            <p className="mt-2 text-xs">Attributed sale {formatTaka(row.attributedAmountPaisa)} · recorded commission {formatTaka(row.commissionPaisa)}{row.commissionEnabled ? ` (${(row.commissionRateBps / 100).toFixed(2)}%)` : " (commission off)"}</p>
          </article>)}
          {!attributionList?.attributions.length ? <p className="rounded-[4px] border border-dashed border-[#EAEAEC] bg-white py-10 text-center text-sm text-[#5F636E]">No attributed sales yet.</p> : null}
        </div> : null}
      </section>
    </div>
  );
}
