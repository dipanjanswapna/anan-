"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Bookmark, Camera, Clapperboard, Heart, MessageCircle, Send, Sparkles } from "lucide-react";

type ProductTag = { product: { id: string; nameEn: string; slug: string } };
type Post = {
  id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; caption?: string | null; createdAt: string;
  creator: { handle: string; displayName: string; avatarUrl?: string | null };
  products?: ProductTag[]; likeCount: number; commentCount: number; likedByMe: boolean; savedByMe: boolean;
};
type FeedResponse = { items: Post[]; nextCursor: string | null };
type FeedMode = "DISCOVER" | "FOLLOWING";
type Comment = { id: string; body: string; createdAt: string; user: { name: string | null } };

export default function SocialStudioPage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedMode, setFeedMode] = useState<FeedMode>("DISCOVER");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("SPAM");
  const [reportingId, setReportingId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [openComments, setOpenComments] = useState("");
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  async function loadFeed(mode: FeedMode, cursor?: string, append = false) {
    setLoading(true); setNotice("");
    try {
      const endpoint = mode === "DISCOVER" ? "/api/social/posts" : "/api/social/following";
      const response = await fetch(`${endpoint}?limit=30${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      const data = await response.json().catch(() => ({ items: [] }));
      if (!response.ok) throw new Error(data.message ?? (mode === "FOLLOWING" ? "Sign in to see posts from creators you follow." : "Could not load the feed."));
      const result = data as FeedResponse;
      setPosts(current => append ? [...current, ...(result.items ?? [])] : (result.items ?? []));
      setNextCursor(result.nextCursor ?? null);
    } catch (error) {
      setPosts(append ? current => current : []);
      setNextCursor(null);
      setNotice(error instanceof Error ? error.message : "Could not load the feed.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void loadFeed("DISCOVER"); }, []);

  async function togglePostAction(post: Post, action: "like" | "save") {
    setBusyId(post.id); setNotice("");
    try {
      const response = await fetch(`/api/social/posts/${post.id}/${action}`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message ?? "Please sign in and try again.");
      setPosts(current => current.map(item => item.id !== post.id ? item : action === "like"
        ? { ...item, likedByMe: Boolean(data.liked), likeCount: Number(data.likes ?? item.likeCount) }
        : { ...item, savedByMe: Boolean(data.saved) }));
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not update this post."); }
    finally { setBusyId(""); }
  }

  async function showComments(postId: string) {
    if (openComments === postId) { setOpenComments(""); return; }
    setOpenComments(postId);
    if (comments[postId]) return;
    const response = await fetch(`/api/social/posts/${postId}/comments`);
    const data = await response.json().catch(() => []);
    if (response.ok) setComments(current => ({ ...current, [postId]: data }));
  }

  async function submitComment(event: FormEvent, postId: string) {
    event.preventDefault();
    const body = (drafts[postId] ?? "").trim();
    if (!body) return;
    setBusyId(postId); setNotice("");
    try {
      const response = await fetch(`/api/social/posts/${postId}/comments`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message ?? "Could not submit comment.");
      setDrafts(current => ({ ...current, [postId]: "" }));
      setNotice("Comment submitted. It will appear after moderation approval.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not submit comment."); }
    finally { setBusyId(""); }
  }

  async function reportPost(id: string) {
    setReportingId(id); setNotice("");
    const response = await fetch(`/api/social/posts/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: reportReason }) });
    const data = await response.json().catch(() => ({}));
    setNotice(response.ok ? "Thank you. Your report was sent to the moderation team." : data.message ?? "Could not submit report.");
    setReportingId("");
  }

  return <main className="min-h-screen bg-[#faf8ff] text-[#25183a]">
    <header className="border-b border-[#eee7f8] bg-white"><div className="container-shell flex h-16 items-center justify-between">
      <Link href="/" className="text-xl font-black tracking-tight text-[#7434df]">ANAN <span className="text-sm font-semibold text-[#8c7ba5]">Social</span></Link>
      <div className="flex items-center gap-3"><Link href="/social/saved" className="text-xs font-semibold text-[#765a91]">Saved</Link><Link href="/social/notifications" className="text-xs font-semibold text-[#765a91]">Notifications</Link><Link href="/social/blocked-creators" className="text-xs font-semibold text-[#765a91]">Blocked creators</Link><Link href="/social/creator" className="inline-flex items-center gap-2 rounded-xl bg-[#7434df] px-4 py-2.5 text-sm font-bold text-white">Creator Studio <ArrowRight size={15}/></Link></div>
    </div></header>
    <section className="container-shell py-12">
      <div className="mx-auto max-w-3xl text-center"><span className="inline-flex items-center gap-2 rounded-full bg-[#eee7ff] px-3 py-1.5 text-xs font-bold text-[#6c35c4]"><Sparkles size={14}/> Community & creativity</span><h1 className="mt-5 text-4xl font-black tracking-tight sm:text-5xl">Discover creators on ANAN</h1><p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-[#766987]">Original ideas, useful discoveries and creator storefronts. Posts appear after moderation review.</p><div className="mt-7 flex justify-center gap-3"><Link href="/social/creator" className="rounded-xl bg-[#7434df] px-5 py-3 text-sm font-bold text-white">Start creating</Link><Link href="/products" className="rounded-xl border border-[#e8e0f2] bg-white px-5 py-3 text-sm font-bold">Explore marketplace</Link></div></div>
      <div className="mt-14 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-extrabold">Community feed</h2><div className="mt-3 flex gap-2"><button onClick={()=>{setFeedMode("DISCOVER");void loadFeed("DISCOVER");}} className={`rounded-full px-3 py-1.5 text-xs font-bold ${feedMode==="DISCOVER"?"bg-[#7434df] text-white":"bg-white text-[#765a91] ring-1 ring-[#eee7f8]"}`}>Discover</button><button onClick={()=>{setFeedMode("FOLLOWING");void loadFeed("FOLLOWING");}} className={`rounded-full px-3 py-1.5 text-xs font-bold ${feedMode==="FOLLOWING"?"bg-[#7434df] text-white":"bg-white text-[#765a91] ring-1 ring-[#eee7f8]"}`}>Following</button></div></div><div className="flex items-center gap-2"><label htmlFor="report-reason" className="text-xs text-[#897d98]">Report reason</label><select id="report-reason" value={reportReason} onChange={event=>setReportReason(event.target.value)} className="rounded-lg border border-[#e7dff0] bg-white px-2 py-1.5 text-xs"><option value="SPAM">Spam</option><option value="HARASSMENT">Harassment</option><option value="HATE">Hate</option><option value="VIOLENCE">Violence</option><option value="SEXUAL_CONTENT">Sexual content</option><option value="MISINFORMATION">Misinformation</option><option value="COPYRIGHT">Copyright</option><option value="OTHER">Other</option></select><span className="text-xs text-[#897d98]">{posts.length} posts</span></div></div>
      {notice && <p role="status" className="mt-3 rounded-xl bg-white p-3 text-sm text-[#6841a5]">{notice}</p>}
      {loading ? <p className="py-16 text-center text-sm text-[#897d98]">Loading community…</p> : posts.length === 0 ? <div className="mt-5 rounded-3xl border border-dashed border-[#d9cdea] bg-white px-6 py-16 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f0eaff] text-[#7434df]"><Camera/></div><h3 className="mt-4 font-bold">The feed is getting ready</h3><p className="mt-2 text-sm text-[#897d98]">Approved creator posts will appear here.</p></div> : <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {posts.map(post => <article key={post.id} className="overflow-hidden rounded-2xl border border-[#eee7f8] bg-white">
          <div className="aspect-[4/3] bg-[#f0eaff]">{post.mediaType === "IMAGE" ? <img src={post.mediaUrl} alt={post.caption || "Creator post"} className="h-full w-full object-cover"/> : <video src={post.mediaUrl} controls playsInline preload="metadata" className="h-full w-full object-cover"/>}</div>
          <div className="p-4"><div className="flex items-center justify-between gap-2"><Link href={`/social/creators/${post.creator.handle}`} className="text-sm font-bold text-[#6630b8]">@{post.creator.handle}</Link><button disabled={reportingId===post.id} onClick={()=>void reportPost(post.id)} className="text-xs font-semibold text-[#8a536a] underline disabled:opacity-50">{reportingId===post.id ? "Sending…" : "Report"}</button></div>
            {post.caption && <p className="mt-2 line-clamp-3 text-sm leading-6 text-[#5e536b]">{post.caption}</p>}
            {post.products?.length ? <div className="mt-3 flex flex-wrap gap-2">{post.products.map(({product})=><Link key={product.id} href={`/products/${product.slug}`} className="rounded-full bg-[#f1eaff] px-3 py-1.5 text-[11px] font-bold text-[#6532b5]">Shop: {product.nameEn}</Link>)}</div> : null}
            <div className="mt-4 flex items-center gap-3 border-t border-[#f2edf8] pt-3"><button disabled={busyId===post.id} aria-pressed={post.likedByMe} onClick={()=>void togglePostAction(post,"like")} className={`inline-flex items-center gap-1.5 text-xs font-bold ${post.likedByMe?"text-rose-600":"text-[#766987]"}`}><Heart size={15} fill={post.likedByMe?"currentColor":"none"}/>{post.likeCount}</button><button onClick={()=>void showComments(post.id)} className="inline-flex items-center gap-1.5 text-xs font-bold text-[#766987]"><MessageCircle size={15}/>{post.commentCount}</button><button disabled={busyId===post.id} aria-pressed={post.savedByMe} onClick={()=>void togglePostAction(post,"save")} className={`ml-auto inline-flex items-center gap-1.5 text-xs font-bold ${post.savedByMe?"text-brand-700":"text-[#766987]"}`}><Bookmark size={15} fill={post.savedByMe?"currentColor":"none"}/>{post.savedByMe?"Saved":"Save"}</button></div>
            {openComments===post.id ? <div className="mt-3 border-t border-[#f2edf8] pt-3"><div className="space-y-2">{(comments[post.id]??[]).map(comment=><p key={comment.id} className="text-xs leading-5 text-[#6f637e]"><strong>{comment.user.name || "ANAN member"}:</strong> {comment.body}</p>)}{(comments[post.id]??[]).length===0 && <p className="text-xs text-[#9b91a8]">No approved comments yet.</p>}</div><form onSubmit={event=>void submitComment(event,post.id)} className="mt-3 flex gap-2"><input value={drafts[post.id]??""} onChange={event=>setDrafts(current=>({...current,[post.id]:event.target.value}))} maxLength={1000} placeholder="Write a comment…" className="min-w-0 flex-1 rounded-lg border border-[#e7dff0] px-3 py-2 text-xs"/><button disabled={busyId===post.id || !(drafts[post.id]??"").trim()} className="rounded-lg bg-[#7434df] px-3 text-white disabled:opacity-50" aria-label="Submit comment"><Send size={14}/></button></form><p className="mt-1 text-[10px] text-[#9b91a8]">Comments appear publicly after moderation approval.</p></div> : null}
          </div>
        </article>)}
      </div>}
      {!loading && nextCursor ? <div className="mt-8 text-center"><button onClick={()=>void loadFeed(feedMode,nextCursor,true)} className="rounded-xl border border-[#e5dcf1] bg-white px-5 py-2.5 text-xs font-bold text-[#6b35c2]">Load more posts</button></div> : null}
    </section><footer className="border-t border-[#eee7f8] bg-white py-6 text-center text-xs text-[#968aa5]"><Clapperboard className="mr-1 inline" size={14}/> ANAN Social Studio · Organic creator content</footer>
  </main>;
}
