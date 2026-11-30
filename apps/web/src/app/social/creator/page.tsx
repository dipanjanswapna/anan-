"use client";

import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { ArrowLeft, ImagePlus, Send, UserRound } from "lucide-react";

type Profile = { handle: string; displayName: string; bio?: string | null; avatarUrl?: string | null } | null;
type Post = { id: string; caption?: string | null; mediaType: "IMAGE" | "VIDEO"; status: string; mediaUrl: string; products?: { product: { id: string; nameEn: string; slug: string } }[] };
type ProductOption = { id: string; nameEn: string; slug: string; pricePaisa: string };
type ProductResponse = { items: ProductOption[] };
type Analytics = { audience: { followers: number; newFollowers30d: number }; content: { publishedPosts: number; pendingPosts: number; rejectedPosts: number }; engagement: { likes30d: number; comments30d: number; interactions30d: number }; note: string } | null;

export default function CreatorDashboardPage() {
  const [profile, setProfile] = useState<Profile>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [message, setMessage] = useState("");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [mediaType, setMediaType] = useState<"IMAGE" | "VIDEO">("IMAGE");
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingProductIds, setEditingProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [analytics, setAnalytics] = useState<Analytics>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ id: string; mediaType: "IMAGE" | "VIDEO"; previewUrl: string } | null>(null);
  const [previewBusyId, setPreviewBusyId] = useState<string | null>(null);

  async function load() {
    const [p, list, catalogue, insight] = await Promise.all([fetch("/api/social/me/profile"), fetch("/api/social/me/posts"), fetch("/api/social/products?limit=48&sort=newest"), fetch("/api/social/me/analytics")]);
    if (p.ok) { const value = await p.json(); setProfile(value); if (value) { setHandle(value.handle); setDisplayName(value.displayName); setBio(value.bio ?? ""); } }
    if (list.ok) setPosts(await list.json());
    if (catalogue.ok) { const result = await catalogue.json() as ProductResponse; setProductOptions(result.items ?? []); }
    if (insight.ok) setAnalytics(await insight.json());
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      fetch(`/api/social/products?limit=48&sort=newest&search=${encodeURIComponent(productSearch)}`, { signal: controller.signal })
        .then(async response => response.ok ? await response.json() as ProductResponse : null)
        .then(result => { if (result) setProductOptions(result.items ?? []); })
        .catch(() => undefined);
    }, 250);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [productSearch]);

  async function saveProfile(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    const response = await fetch("/api/social/me/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle, displayName, bio }) });
    const data = await response.json(); setMessage(response.ok ? "Creator profile saved." : data.message ?? "Could not save profile.");
    if (response.ok) await load(); setBusy(false);
  }
  function selectMedia(event: ChangeEvent<HTMLInputElement>) { setMediaFile(event.target.files?.[0] ?? null); }
  async function createPost(event: FormEvent) {
    event.preventDefault();
    if (!mediaFile) { setMessage("Choose one image or video first."); return; }
    setBusy(true); setMessage("");
    try {
      const prepared = await fetch("/api/social/me/posts/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mediaType, contentType: mediaFile.type, sizeBytes: mediaFile.size }) });
      const upload = await prepared.json();
      if (!prepared.ok) throw new Error(upload.message ?? "Could not prepare upload.");
      const stored = await fetch(upload.uploadUrl, { method: "PUT", headers: { "content-type": mediaFile.type }, body: mediaFile });
      if (!stored.ok) throw new Error("Media upload failed. Check S3 CORS and try again.");
      const response = await fetch("/api/social/me/posts/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ storageKey: upload.storageKey, mediaType, contentType: mediaFile.type, sizeBytes: mediaFile.size, caption, productIds }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not verify uploaded media.");
      setMessage("Upload verified. Draft saved; submit it for moderation when ready.");
      setMediaFile(null); setCaption(""); setProductIds([]); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Upload failed."); }
    finally { setBusy(false); }
  }
  function beginEditTags(post: Post) {
    setEditingPostId(post.id);
    setEditingProductIds((post.products ?? []).map(item => item.product.id));
  }
  async function savePostTags(postId: string) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/social/me/posts/${postId}/products`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ productIds: editingProductIds }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not update product tags.");
      setMessage("Product tags updated. Submit the post again if it was rejected.");
      setEditingPostId(null); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update product tags."); }
    finally { setBusy(false); }
  }

  async function openPreview(post: Post) {
    setPreviewBusyId(post.id); setMessage("");
    try {
      const response = await fetch(`/api/social/me/posts/${post.id}/preview`, { method: "POST", cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not create private preview.");
      setPreview({ id: post.id, mediaType: post.mediaType, previewUrl: data.previewUrl });
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create private preview."); }
    finally { setPreviewBusyId(null); }
  }

  async function submit(id: string) {
    setBusy(true); const response = await fetch(`/api/social/me/posts/${id}`, { method: "POST" });
    const data = await response.json(); setMessage(response.ok ? "Submitted for moderation." : data.message ?? "Could not submit post."); await load(); setBusy(false);
  }

  return <main className="min-h-screen bg-[#F5F5F6] text-[#E6325C]"><header className="border-b border-[#F5F5F6] bg-white"><div className="container-shell flex h-16 items-center"><Link href="/social" className="inline-flex items-center gap-2 text-sm font-bold text-[#E6325C]"><ArrowLeft size={16}/> Social Studio</Link></div></header>
    <div className="container-shell max-w-5xl py-10"><div className="mb-8"><p className="text-xs font-bold uppercase tracking-[.18em] text-[#E6325C]">Creator workspace</p><h1 className="mt-2 text-3xl font-black">Your Creator Studio</h1><p className="mt-2 text-sm text-[#94969F]">Create a profile and submit one image or one video per post. Every post is reviewed before it becomes public.</p></div>
    {message && <p role="status" className="mb-5 rounded-[4px] bg-white p-3 text-sm text-[#E6325C]">{message}</p>}
    <div className="grid gap-6 lg:grid-cols-2"><section className="rounded-[4px] border border-[#F5F5F6] bg-white p-5"><div className="mb-4 flex items-center gap-2 font-extrabold"><UserRound size={18} className="text-[#FF3F6C]"/> Creator profile</div><form onSubmit={saveProfile} className="space-y-3"><label className="block text-xs font-bold">Public handle<input required minLength={3} maxLength={30} pattern="[a-z0-9][a-z0-9_]+" value={handle} onChange={e=>setHandle(e.target.value)} placeholder="your_creator_name" className="mt-1 w-full rounded-[4px] border border-[#F5F5F6] px-3 py-2.5 text-sm"/></label><label className="block text-xs font-bold">Display name<input required maxLength={80} value={displayName} onChange={e=>setDisplayName(e.target.value)} className="mt-1 w-full rounded-[4px] border border-[#F5F5F6] px-3 py-2.5 text-sm"/></label><label className="block text-xs font-bold">Bio<textarea maxLength={500} value={bio} onChange={e=>setBio(e.target.value)} rows={3} className="mt-1 w-full rounded-[4px] border border-[#F5F5F6] px-3 py-2.5 text-sm"/></label><button disabled={busy} className="rounded-[4px] bg-[#FF3F6C] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? "Saving…" : "Save profile"}</button></form>{profile && <p className="mt-3 text-xs text-[#94969F]">Your storefront: /social/creators/{profile.handle}</p>}</section>
    <section className="rounded-[4px] border border-[#F5F5F6] bg-white p-5"><div className="mb-4 flex items-center gap-2 font-extrabold"><ImagePlus size={18} className="text-[#FF3F6C]"/> Create a post</div><form onSubmit={createPost} className="space-y-3"><label className="block text-xs font-bold">Media type<select value={mediaType} onChange={e=>setMediaType(e.target.value as "IMAGE"|"VIDEO")} className="mt-1 w-full rounded-[4px] border border-[#F5F5F6] px-3 py-2.5 text-sm"><option value="IMAGE">Single image</option><option value="VIDEO">Single video</option></select></label><label className="block text-xs font-bold">Choose one media file<input required type="file" accept={mediaType === "IMAGE" ? "image/jpeg,image/png,image/webp" : "video/mp4,video/webm"} onChange={selectMedia} className="mt-1 block w-full rounded-[4px] border border-[#F5F5F6] px-3 py-2.5 text-sm"/><span className="mt-1 block text-[11px] font-normal text-[#94969F]">{mediaType === "IMAGE" ? "JPEG, PNG or WebP · up to 10 MB" : "MP4 or WebM · up to 100 MB"}</span></label><label className="block text-xs font-bold">Caption<textarea maxLength={2000} value={caption} onChange={e=>setCaption(e.target.value)} rows={3} className="mt-1 w-full rounded-[4px] border border-[#F5F5F6] px-3 py-2.5 text-sm"/></label>
      <div className="rounded-[4px] border border-[#F5F5F6] p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-extrabold">Tag ANAN products <span className="font-normal text-[#94969F]">(up to 5)</span></p><span className="text-[10px] text-[#94969F]">{productIds.length}/5 selected</span></div><input value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search approved marketplace products" className="mt-2 w-full rounded-[4px] border border-[#F5F5F6] px-3 py-2 text-xs"/><div className="mt-2 max-h-36 space-y-1 overflow-y-auto">{productOptions.filter(item=>item.nameEn.toLowerCase().includes(productSearch.toLowerCase())).slice(0,12).map(item=><label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1.5 text-xs hover:bg-[#F5F5F6]"><input type="checkbox" checked={productIds.includes(item.id)} disabled={!productIds.includes(item.id)&&productIds.length>=5} onChange={e=>setProductIds(current=>e.target.checked?[...current,item.id]:current.filter(id=>id!==item.id))}/><span className="min-w-0 flex-1 truncate">{item.nameEn}</span><Link href={`/products/${item.slug}`} target="_blank" className="text-[10px] text-[#FF3F6C]">View</Link></label>)}</div><p className="mt-1 text-[10px] text-[#94969F]">Tagged products appear beside your approved post in the Shop and on each product details page. No paid placement or commission is implied.</p></div><button disabled={busy || !profile || !mediaFile} className="inline-flex items-center gap-2 rounded-[4px] bg-[#FF3F6C] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Send size={14}/> Save draft</button>{!profile && <p className="text-xs text-[#E6325C]">Save your creator profile first.</p>}</form></section></div>
    {analytics ? <section className="mt-7 rounded-[4px] border border-[#F5F5F6] bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-extrabold">Creator performance</h2><span className="text-[10px] text-[#94969F]">Last 30 days for engagement</span></div><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Followers</p><p className="mt-1 text-xl font-black">{analytics.audience.followers}</p><p className="text-[10px] text-[#FF3F6C]">+{analytics.audience.newFollowers30d} new</p></div><div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Published</p><p className="mt-1 text-xl font-black">{analytics.content.publishedPosts}</p></div><div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Likes</p><p className="mt-1 text-xl font-black">{analytics.engagement.likes30d}</p></div><div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Approved comments</p><p className="mt-1 text-xl font-black">{analytics.engagement.comments30d}</p></div></div><p className="mt-3 text-[10px] leading-5 text-[#94969F]">{analytics.note}</p></section> : null}
    {preview && <div role="dialog" aria-modal="true" aria-label="Private post preview" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={()=>setPreview(null)}><div className="w-full max-w-2xl rounded-[4px] bg-white p-4" onClick={event=>event.stopPropagation()}><div className="mb-3 flex items-center justify-between"><div><p className="font-extrabold">Private media preview</p><p className="text-xs text-[#94969F]">Temporary secure link · expires in 60 seconds</p></div><button onClick={()=>setPreview(null)} className="rounded-[4px] border px-3 py-2 text-xs font-bold">Close</button></div>{preview.mediaType==="IMAGE" ? <img src={preview.previewUrl} alt="Your private draft media" className="mx-auto max-h-[70vh] rounded-[4px] object-contain"/> : <video src={preview.previewUrl} controls playsInline className="mx-auto max-h-[70vh] w-full rounded-[4px]"/>}</div></div>}
    <section className="mt-7 rounded-[4px] border border-[#F5F5F6] bg-white p-5"><h2 className="font-extrabold">Your posts</h2>{posts.length === 0 ? <p className="py-8 text-center text-sm text-[#94969F]">No posts yet.</p> : <div className="mt-4 divide-y divide-[#F5F5F6]">{posts.map(post=><div key={post.id} className="py-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold">{post.caption || post.mediaType + " post"}</p><p className="mt-1 text-xs text-[#94969F]">{post.mediaType} · {post.status.replace("_"," ")}</p>{post.products?.length ? <p className="mt-1 text-[11px] text-[#FF3F6C]">Tagged: {post.products.map(item=>item.product.nameEn).join(", ")}</p> : <p className="mt-1 text-[11px] text-[#94969F]">No products tagged</p>}</div><div className="flex gap-2">{["DRAFT","REJECTED"].includes(post.status) && <button disabled={busy || previewBusyId===post.id} onClick={()=>void openPreview(post)} className="rounded-[4px] border border-[#F5F5F6] px-3 py-2 text-xs font-bold text-[#E6325C]">{previewBusyId===post.id?"Preparing…":"Private preview"}</button>}{["DRAFT","REJECTED"].includes(post.status) && <button disabled={busy} onClick={()=>editingPostId===post.id?setEditingPostId(null):beginEditTags(post)} className="rounded-[4px] border border-[#F5F5F6] px-3 py-2 text-xs font-bold text-[#E6325C]">{editingPostId===post.id?"Close editor":"Edit product tags"}</button>}{post.status === "DRAFT" && <button disabled={busy} onClick={()=>void submit(post.id)} className="rounded-[4px] border border-[#F5F5F6] px-3 py-2 text-xs font-bold text-[#E6325C]">Submit for review</button>}</div></div>{editingPostId===post.id && <div className="mt-3 rounded-[4px] border border-[#F5F5F6] bg-[#F5F5F6] p-3"><p className="text-xs font-bold">Update tagged products ({editingProductIds.length}/5)</p><div className="mt-2 max-h-40 space-y-1 overflow-y-auto">{productOptions.map(item=><label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1.5 text-xs hover:bg-white"><input type="checkbox" checked={editingProductIds.includes(item.id)} disabled={!editingProductIds.includes(item.id)&&editingProductIds.length>=5} onChange={e=>setEditingProductIds(current=>e.target.checked?[...current,item.id]:current.filter(id=>id!==item.id))}/><span className="min-w-0 flex-1 truncate">{item.nameEn}</span><Link href={`/products/${item.slug}`} target="_blank" className="text-[10px] text-[#FF3F6C]">View</Link></label>)}</div><div className="mt-3 flex gap-2"><button disabled={busy} onClick={()=>void savePostTags(post.id)} className="rounded-[4px] bg-[#FF3F6C] px-3 py-2 text-xs font-bold text-white">Save tags</button><button disabled={busy} onClick={()=>setEditingPostId(null)} className="rounded-[4px] border border-[#F5F5F6] px-3 py-2 text-xs font-bold">Cancel</button></div></div>}</div>)}</div>}</section>
    </div></main>;
}
