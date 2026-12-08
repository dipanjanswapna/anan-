"use client";

import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { Archive, ArrowLeft, Bookmark, Film, ImagePlus, Layers, Plus, Send, Sparkles, Trash2, UserRound, Users } from "lucide-react";
import { contentTypeLabel, formatPaisa } from "@/components/social/social-ui";
import { SocialShell } from "@/components/social/social-shell";
import { StoryArchivePanel } from "@/components/social/story-archive";

type Profile = {
  handle: string; displayName: string; bio?: string | null; avatarUrl?: string | null; coverUrl?: string | null;
  verified?: boolean; followers?: number; postsCount?: number; collectionsCount?: number;
  store?: { id: string; storeName: string; storeSlug: string; status: string } | null;
} | null;
type MediaItem = { id: string; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; altText?: string | null; sortOrder: number };
type Post = {
  id: string; caption?: string | null; mediaType: "IMAGE" | "VIDEO"; mediaUrl: string; status: string; contentType?: string;
  audience?: string; location?: string | null; language?: string; createdAt: string; archivedAt?: string | null; deletedAt?: string | null;
  editedAt?: string | null; moderationNotes?: string | null; media?: MediaItem[];
  hashtags?: Array<{ hashtag: { tag: string } }>;
  products?: Array<{ product: { id: string; nameEn: string; slug: string; pricePaisa: string } }>;
};
type ProductOption = { id: string; nameEn: string; slug: string; pricePaisa: string };
type ProductResponse = { items: ProductOption[] };
type Analytics = {
  audience: { followers: number; newFollowers30d: number }; content: { publishedPosts: number; pendingPosts: number; rejectedPosts: number; totalViews: number; totalShares: number };
  engagement: { likes30d: number; comments30d: number; interactions30d: number; productClicks?: number };
  commerce?: { productClicks30d: number }; note: string;
} | null;
type Collection = { id: string; name: string; description?: string | null; isPublic: boolean; _count?: { items: number } };
type Seller = { id: string; storeName: string; storeSlug: string; logoUrl?: string | null };
type Collaboration = { id: string; sellerId: string; title: string; brief?: string | null; status: string; createdAt: string };
type DraftMedia = { id: string; dataBase64: string; altText: string; preview: string };
type PostTab = "ALL" | "PUBLISHED" | "DRAFT" | "PENDING_REVIEW" | "REJECTED" | "ARCHIVED";

async function compressImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const max = 1500;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not read that image.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

export default function CreatorDashboardPage() {
  const [profile, setProfile] = useState<Profile>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [analytics, setAnalytics] = useState<Analytics>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [collaborations, setCollaborations] = useState<Collaboration[]>([]);
  const [productOptions, setProductOptions] = useState<ProductOption[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [productIds, setProductIds] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<PostTab>("ALL");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [contentType, setContentType] = useState("IMAGE");
  const [audience, setAudience] = useState("PUBLIC");
  const [caption, setCaption] = useState("");
  const [location, setLocation] = useState("");
  const [language, setLanguage] = useState("en");
  const [draftMedia, setDraftMedia] = useState<DraftMedia[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [storyFile, setStoryFile] = useState<File | null>(null);
  const [storyCaption, setStoryCaption] = useState("");
  const [collectionName, setCollectionName] = useState("");
  const [collectionDescription, setCollectionDescription] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [collectionPostId, setCollectionPostId] = useState("");
  const [collabSeller, setCollabSeller] = useState("");
  const [collabTitle, setCollabTitle] = useState("");
  const [collabBrief, setCollabBrief] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCaption, setEditCaption] = useState("");
  const [editAudience, setEditAudience] = useState("PUBLIC");
  const [editContentType, setEditContentType] = useState("IMAGE");
  const [editLanguage, setEditLanguage] = useState("en");
  const [editLocation, setEditLocation] = useState("");
  const [editProducts, setEditProducts] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ id: string; mediaType: "IMAGE" | "VIDEO"; previewUrl: string } | null>(null);

  async function load() {
    const [p, list, insight, col, sel, collab, catalogue] = await Promise.all([
      fetch("/api/social/me/profile", { cache: "no-store" }), fetch("/api/social/me/posts", { cache: "no-store" }),
      fetch("/api/social/me/analytics", { cache: "no-store" }), fetch("/api/social/collections", { cache: "no-store" }),
      fetch("/api/social/sellers", { cache: "no-store" }), fetch("/api/social/collaborations", { cache: "no-store" }),
      fetch("/api/social/products?limit=48&sort=newest", { cache: "no-store" }),
    ]);
    if (p.ok) {
      const value = await p.json() as Profile;
      setProfile(value);
      if (value) { setHandle(value.handle); setDisplayName(value.displayName); setBio(value.bio ?? ""); setCoverUrl(value.coverUrl ?? ""); }
    }
    if (list.ok) setPosts(await list.json() as Post[]);
    if (insight.ok) setAnalytics(await insight.json() as Analytics);
    if (col.ok) setCollections(await col.json() as Collection[]);
    if (sel.ok) setSellers(await sel.json() as Seller[]);
    if (collab.ok) setCollaborations(await collab.json() as Collaboration[]);
    if (catalogue.ok) setProductOptions(((await catalogue.json()) as ProductResponse).items ?? []);
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetch(`/api/social/products?limit=48&sort=newest&search=${encodeURIComponent(productSearch)}`, { cache: "no-store" })
        .then((response) => response.ok ? response.json() as Promise<ProductResponse> : null)
        .then((result) => { if (result) setProductOptions(result.items ?? []); })
        .catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [productSearch]);

  async function saveProfile(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    const response = await fetch("/api/social/me/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle, displayName, bio, coverUrl: coverUrl || undefined }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Creator profile saved." : data.message ?? "Could not save profile.");
    if (response.ok) await load();
    setBusy(false);
  }

  async function addImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).slice(0, 10 - draftMedia.length);
    setMessage("");
    try {
      const next = await Promise.all(files.map(async (file) => {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Use JPEG, PNG or WebP images.");
        const dataBase64 = await compressImage(file);
        return { id: crypto.randomUUID(), dataBase64, altText: "", preview: dataBase64 };
      }));
      setDraftMedia((current) => [...current, ...next].slice(0, 10));
      if (contentType !== "VIDEO") setContentType("IMAGE");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not read images."); }
    event.target.value = "";
  }

  async function createPost(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      if (contentType === "VIDEO") {
        if (!videoFile) throw new Error("Choose one MP4 or WebM video.");
        const prepared = await fetch("/api/social/me/posts/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mediaType: "VIDEO", contentType: videoFile.type, sizeBytes: videoFile.size }) });
        const upload = await prepared.json();
        if (!prepared.ok) throw new Error(upload.message ?? "Could not prepare video upload.");
        let response: Response;
        if (upload.mode === "LOCAL") {
          if (videoFile.size > 11 * 1024 * 1024) throw new Error("Local videos must be 11 MB or smaller. Configure S3 for longer videos.");
          const dataBase64 = await readFileAsDataUrl(videoFile);
          response = await fetch("/api/social/me/posts/compose", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ contentType: "VIDEO", audience, caption, location: location || undefined, language, clientPostId: crypto.randomUUID(), productIds,
              media: [{ mediaType: "VIDEO", dataBase64 }] }),
          });
        } else {
          if (!upload.uploadUrl) throw new Error("Could not prepare video upload.");
          const stored = await fetch(upload.uploadUrl, { method: "PUT", headers: { "content-type": videoFile.type }, body: videoFile });
          if (!stored.ok) throw new Error("Video upload failed. Check S3 CORS.");
          response = await fetch("/api/social/me/posts/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ storageKey: upload.storageKey, mediaType: "VIDEO", contentType: videoFile.type, sizeBytes: videoFile.size, caption, productIds }) });
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Could not create video draft.");
        setMessage("Video draft saved. Submit it for review when ready.");
        setVideoFile(null);
      } else {
        if (!draftMedia.length) throw new Error("Add at least one image.");
        if (draftMedia.reduce((sum, item) => sum + item.dataBase64.length, 0) > 14 * 1024 * 1024) throw new Error("These images are too large together. Remove one and try again.");
        const response = await fetch("/api/social/me/posts/compose", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contentType, audience, caption, location: location || undefined, language,
            clientPostId: crypto.randomUUID(), productIds,
            media: draftMedia.map((item) => ({ mediaType: "IMAGE", dataBase64: item.dataBase64, altText: item.altText || undefined })),
          }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Could not create post.");
        setMessage("Draft saved. Submit it for moderation when ready.");
        setDraftMedia([]);
      }
      setCaption(""); setLocation(""); setProductIds([]); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create post."); }
    finally { setBusy(false); }
  }

  async function submit(id: string) {
    setBusy(true); const response = await fetch(`/api/social/me/posts/${id}`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Submitted for moderation." : data.message ?? "Could not submit post."); await load(); setBusy(false);
  }
  async function archive(post: Post) {
    setBusy(true);
    const response = await fetch(`/api/social/me/posts/${post.id}/archive`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: !post.archivedAt }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? (post.archivedAt ? "Post restored." : "Post archived.") : data.message ?? "Could not archive post.");
    await load(); setBusy(false);
  }
  async function remove(post: Post) {
    if (!window.confirm("Delete this post? It will disappear from your public profile.")) return;
    setBusy(true); const response = await fetch(`/api/social/me/posts/${post.id}/delete`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Post deleted." : data.message ?? "Could not delete post."); await load(); setBusy(false);
  }
  async function appeal(post: Post) {
    const message = window.prompt("Why should ANAN review this moderation decision?", "Please review this decision.");
    if (!message?.trim()) return;
    setBusy(true);
    const response = await fetch("/api/social/appeals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ targetType: "POST", targetId: post.id, message }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Appeal submitted for admin review." : data.message ?? "Could not submit appeal."); setBusy(false);
  }
  async function openPreview(post: Post) {
    setBusy(true);
    const response = await fetch(`/api/social/me/posts/${post.id}/preview`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    if (response.ok) setPreview({ id: post.id, mediaType: post.mediaType, previewUrl: data.previewUrl });
    else setMessage(data.message ?? "Private preview is unavailable for this media.");
    setBusy(false);
  }
  function beginEdit(post: Post) {
    setEditingId(post.id); setEditCaption(post.caption ?? ""); setEditAudience(post.audience ?? "PUBLIC");
    setEditContentType(post.contentType ?? "IMAGE"); setEditLanguage(post.language ?? "en");
    setEditLocation(post.location ?? ""); setEditProducts((post.products ?? []).map((item) => item.product.id));
  }
  async function saveEdit(id: string) {
    setBusy(true);
    const response = await fetch(`/api/social/me/posts/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ caption: editCaption, audience: editAudience, contentType: editContentType, language: editLanguage, location: editLocation, productIds: editProducts }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) setMessage(data.message ?? "Could not update post.");
    else setMessage(data.republishedForReview ? "Post updated and sent back for moderation." : "Post updated.");
    setEditingId(null); await load(); setBusy(false);
  }

  async function createStory(event: FormEvent) {
    event.preventDefault();
    if (!storyFile) { setMessage("Choose a story image or video."); return; }
    setBusy(true); setMessage("");
    try {
      const isVideo = storyFile.type === "video/mp4" || storyFile.type === "video/webm";
      if (isVideo && storyFile.size > 11 * 1024 * 1024) throw new Error("Local story videos must be 11 MB or smaller.");
      const dataBase64 = isVideo ? await readFileAsDataUrl(storyFile) : await compressImage(storyFile);
      const response = await fetch("/api/social/me/stories", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mediaType: isVideo ? "VIDEO" : "IMAGE", dataBase64, caption: storyCaption }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message ?? "Could not publish story.");
      setMessage("Story published for 24 hours."); setStoryFile(null); setStoryCaption("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not publish story."); }
    finally { setBusy(false); }
  }

  async function createCollection(event: FormEvent) {
    event.preventDefault(); setBusy(true);
    const response = await fetch("/api/social/collections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: collectionName, description: collectionDescription || undefined }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Collection created." : data.message ?? "Could not create collection.");
    if (response.ok) { setCollectionName(""); setCollectionDescription(""); await load(); }
    setBusy(false);
  }
  async function addToCollection() {
    if (!collectionId || !collectionPostId) return;
    setBusy(true); const response = await fetch(`/api/social/collections/${collectionId}/items`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ postId: collectionPostId }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Added to collection." : data.message ?? "Could not add to collection."); await load(); setBusy(false);
  }

  async function requestCollaboration(event: FormEvent) {
    event.preventDefault(); setBusy(true);
    const response = await fetch("/api/social/collaborations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sellerId: collabSeller, title: collabTitle, brief: collabBrief || undefined }) });
    const data = await response.json().catch(() => ({}));
    setMessage(response.ok ? "Collaboration request sent." : data.message ?? "Could not create collaboration.");
    if (response.ok) { setCollabTitle(""); setCollabBrief(""); await load(); }
    setBusy(false);
  }

  const visiblePosts = posts.filter((post) => {
    if (post.deletedAt) return false;
    if (tab === "ARCHIVED") return Boolean(post.archivedAt);
    if (post.archivedAt) return false;
    return tab === "ALL" || post.status === tab;
  });

  return (
    <SocialShell>
    <main className="min-h-[100dvh] bg-[#F5F5F6] text-[#282C3F]">
      <header className="border-b border-[#EAEAEC] bg-white">
        <div className="container-shell flex h-16 items-center justify-between gap-3">
          <Link href="/social" className="inline-flex items-center gap-2 text-sm font-bold text-brand-700"><ArrowLeft size={16} /> Social Studio</Link>
          {profile ? <Link href={`/social/creators/${profile.handle}`} className="rounded-[4px] bg-[#F5F5F6] px-3 py-2 text-[11px] font-extrabold text-brand-700">View public profile</Link> : null}
        </div>
      </header>

      <div className="container-shell max-w-6xl py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[.2em] text-brand-600">Creator workspace</p>
            <h1 className="mt-2 text-3xl font-black tracking-[-.8px]">Create, publish and grow</h1>
            <p className="mt-2 max-w-2xl text-sm text-[#94969F]">Build multi-image posts, tag ANAN products, publish 24-hour stories and manage every draft, rejection and archived post in one place.</p>
          </div>
          <div className="flex items-center gap-2 rounded-[4px] bg-white px-3 py-2 text-[11px] font-bold text-[#535766]">
            <Sparkles size={14} className="text-brand-600" /> {profile?.verified ? "Verified creator" : "Creator profile"} · {profile?.followers ?? 0} followers
          </div>
        </div>

        {message ? <p role="status" className="mb-5 rounded-[4px] border border-[#EAEAEC] bg-white p-3 text-sm text-brand-700">{message}</p> : null}

        <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
          <div className="space-y-6">
            <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="mb-4 flex items-center gap-2 font-extrabold"><UserRound size={18} className="text-brand-600" /> Creator profile</div>
              <form onSubmit={saveProfile} className="space-y-3">
                <label className="block text-xs font-bold">Public handle<input required minLength={3} maxLength={30} pattern="[a-z0-9][a-z0-9_]+" value={handle} onChange={(event) => setHandle(event.target.value)} placeholder="your_creator_name" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm" /></label>
                <label className="block text-xs font-bold">Display name<input required maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm" /></label>
                <label className="block text-xs font-bold">Bio<textarea maxLength={500} value={bio} onChange={(event) => setBio(event.target.value)} rows={3} className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm" /></label>
                <label className="block text-xs font-bold">Cover image URL<input value={coverUrl} onChange={(event) => setCoverUrl(event.target.value)} placeholder="https://…" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm" /></label>
                <button disabled={busy} className="rounded-[4px] bg-brand-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? "Saving…" : "Save profile"}</button>
              </form>
              {profile?.store ? <p className="mt-3 text-xs text-[#94969F]">Linked store: <Link href={`/stores/${profile.store.storeSlug}`} className="font-bold text-brand-700">{profile.store.storeName}</Link></p> : null}
            </section>

            <section id="story" className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="mb-3 flex items-center gap-2 font-extrabold"><Film size={18} className="text-brand-600" /> 24-hour story</div>
              <form onSubmit={createStory} className="space-y-3">
                <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={(event) => setStoryFile(event.target.files?.[0] ?? null)} className="block w-full text-xs" />
                <input value={storyCaption} onChange={(event) => setStoryCaption(event.target.value)} maxLength={300} placeholder="Story caption" className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs" />
                <button disabled={busy || !storyFile || !profile} className="rounded-[4px] bg-[#282C3F] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Publish story</button>
              </form>
            </section>

            <StoryArchivePanel />

            <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="mb-3 flex items-center gap-2 font-extrabold"><Layers size={18} className="text-brand-600" /> Collections</div>
              <form onSubmit={createCollection} className="space-y-2">
                <input required value={collectionName} onChange={(event) => setCollectionName(event.target.value)} placeholder="Collection name" className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs" />
                <input value={collectionDescription} onChange={(event) => setCollectionDescription(event.target.value)} placeholder="Short description" className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs" />
                <button disabled={busy} className="inline-flex items-center gap-1 rounded-[4px] bg-brand-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><Plus size={13} /> Create collection</button>
              </form>
              <div className="mt-3 flex gap-2">
                <select value={collectionId} onChange={(event) => setCollectionId(event.target.value)} className="min-w-0 flex-1 rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-[11px]">
                  <option value="">Collection…</option>{collections.map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
                </select>
                <select value={collectionPostId} onChange={(event) => setCollectionPostId(event.target.value)} className="min-w-0 flex-1 rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-[11px]">
                  <option value="">Published post…</option>{posts.filter((post) => post.status === "PUBLISHED" && !post.deletedAt).map((post) => <option key={post.id} value={post.id}>{post.caption?.slice(0, 30) || post.id.slice(0, 8)}</option>)}
                </select>
                <button type="button" onClick={() => void addToCollection()} className="rounded-[4px] border border-[#EAEAEC] px-2 text-[11px] font-bold text-brand-700">Add</button>
              </div>
            </section>

            <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="mb-3 flex items-center gap-2 font-extrabold"><Users size={18} className="text-brand-600" /> Brand collaboration</div>
              <form onSubmit={requestCollaboration} className="space-y-2">
                <select required value={collabSeller} onChange={(event) => setCollabSeller(event.target.value)} className="w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs"><option value="">Choose an ANAN store</option>{sellers.map((seller) => <option key={seller.id} value={seller.id}>{seller.storeName}</option>)}</select>
                <input required value={collabTitle} onChange={(event) => setCollabTitle(event.target.value)} placeholder="Campaign title" className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs" />
                <textarea value={collabBrief} onChange={(event) => setCollabBrief(event.target.value)} rows={2} placeholder="What will you create?" className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs" />
                <button disabled={busy || !collabSeller} className="rounded-[4px] bg-[#282C3F] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Send request</button>
              </form>
              <ul className="mt-3 space-y-1 text-[10.5px] text-[#94969F]">{collaborations.slice(0, 4).map((item) => <li key={item.id} className="flex justify-between gap-2"><span className="truncate">{item.title}</span><span className="font-bold text-brand-700">{item.status}</span></li>)}</ul>
            </section>
          </div>

          <div className="space-y-6">
            <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="mb-4 flex items-center gap-2 font-extrabold"><ImagePlus size={18} className="text-brand-600" /> Create a post</div>
              <form onSubmit={createPost} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="block text-xs font-bold">Content type<select value={contentType} onChange={(event) => setContentType(event.target.value)} className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm">{[...Object.entries(contentTypeLabel)].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  <label className="block text-xs font-bold">Audience<select value={audience} onChange={(event) => setAudience(event.target.value)} className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm"><option value="PUBLIC">Public</option><option value="FOLLOWERS">Followers</option><option value="PRIVATE">Private</option><option value="UNLISTED">Unlisted</option></select></label>
                  <label className="block text-xs font-bold">Language<select value={language} onChange={(event) => setLanguage(event.target.value)} className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm"><option value="en">English</option><option value="bn">বাংলা</option></select></label>
                </div>
                <label className="block text-xs font-bold">Caption<textarea maxLength={3000} value={caption} onChange={(event) => setCaption(event.target.value)} rows={4} placeholder="Tell the story… use #hashtags and @creator_mentions" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm" /></label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-bold">Location<input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={160} placeholder="Dhaka, Bangladesh" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm" /></label>
                  <label className="block text-xs font-bold">Product tags <span className="font-normal text-brand-700">(required · {productIds.length}/5)</span>
                    <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Search approved products" className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2.5 text-sm" />
                  </label>
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-[4px] border border-[#EAEAEC] p-2">
                  {productOptions.filter((item) => item.nameEn.toLowerCase().includes(productSearch.toLowerCase())).slice(0, 12).map((item) => (
                    <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1.5 text-xs hover:bg-[#F5F5F6]">
                      <input type="checkbox" checked={productIds.includes(item.id)} disabled={!productIds.includes(item.id) && productIds.length >= 5} onChange={(event) => setProductIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
                      <span className="min-w-0 flex-1 truncate">{item.nameEn}</span><span className="text-[10px] text-brand-700">{formatPaisa(item.pricePaisa)}</span>
                    </label>
                  ))}
                </div>

                {contentType === "VIDEO" ? (
                  <label className="block rounded-[4px] border border-dashed border-[#D4D5D9] p-4 text-xs font-bold">MP4 / WebM video<input type="file" accept="video/mp4,video/webm" onChange={(event) => setVideoFile(event.target.files?.[0] ?? null)} className="mt-2 block w-full text-xs font-normal" /><span className="mt-1 block text-[10px] font-normal text-[#94969F]">MP4 or WebM. Local development supports up to 11 MB; S3 enables longer videos with safety processing.</span></label>
                ) : (
                  <>
                    <label className="block rounded-[4px] border border-dashed border-[#D4D5D9] p-4 text-xs font-bold">Add up to 10 images<input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(event) => void addImages(event)} className="mt-2 block w-full text-xs font-normal" /><span className="mt-1 block text-[10px] font-normal text-[#94969F]">Images are compressed in your browser, validated again by the API and stored privately.</span></label>
                    {draftMedia.length ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{draftMedia.map((item, index) => <div key={item.id} className="rounded-[4px] border border-[#EAEAEC] p-2"><img src={item.preview} alt="" className="aspect-square w-full rounded-[4px] object-cover" /><input value={item.altText} onChange={(event) => setDraftMedia((current) => current.map((media) => media.id === item.id ? { ...media, altText: event.target.value } : media))} placeholder="Alt text" aria-label={`Alt text for image ${index + 1}`} className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-2 py-1 text-[10px]" /><button type="button" onClick={() => setDraftMedia((current) => current.filter((media) => media.id !== item.id))} className="mt-1 text-[10px] font-bold text-brand-700">Remove</button></div>)}</div> : null}
                  </>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button disabled={busy || !profile || !productIds.length} className="inline-flex items-center gap-2 rounded-[4px] bg-brand-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Send size={14} /> Save draft</button>
                  {!profile ? <span className="text-xs text-brand-700">Save your creator profile first.</span> : null}
                  {profile && !productIds.length ? <span className="text-xs font-semibold text-brand-700">Tag at least one product so shoppers can buy this look.</span> : null}
                  <span className="text-[10px] text-[#94969F]">Every post and reel needs a product tag. Drafts are reviewed by ANAN before they appear publicly.</span>
                </div>
              </form>
            </section>

            {analytics ? (
              <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
                <div className="flex items-center justify-between"><h2 className="font-extrabold">Creator performance</h2><span className="text-[10px] text-[#94969F]">Last 30 days</span></div>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Followers</p><p className="mt-1 text-xl font-black">{analytics.audience.followers}</p><p className="text-[10px] text-brand-700">+{analytics.audience.newFollowers30d} new</p></div>
                  <div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Published</p><p className="mt-1 text-xl font-black">{analytics.content.publishedPosts}</p></div>
                  <div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Views</p><p className="mt-1 text-xl font-black">{analytics.content.totalViews}</p></div>
                  <div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Interactions</p><p className="mt-1 text-xl font-black">{analytics.engagement.interactions30d}</p></div>
                  <div className="rounded-[4px] bg-[#F5F5F6] p-3"><p className="text-[10px] text-[#94969F]">Product clicks</p><p className="mt-1 text-xl font-black">{analytics.commerce?.productClicks30d ?? analytics.engagement.productClicks ?? 0}</p></div>
                </div>
                <p className="mt-3 text-[10px] leading-5 text-[#94969F]">{analytics.note}</p>
              </section>
            ) : null}

            <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-extrabold">Your posts</h2><span className="text-[10px] text-[#94969F]">{posts.filter((post) => !post.deletedAt).length} total</span></div>
              <div className="soft-scrollbar mt-3 flex gap-1 overflow-x-auto border-b border-[#F5F5F6] pb-2">
                {(["ALL", "PUBLISHED", "DRAFT", "PENDING_REVIEW", "REJECTED", "ARCHIVED"] as PostTab[]).map((value) => <button key={value} type="button" onClick={() => setTab(value)} className={`shrink-0 rounded-[4px] px-2.5 py-1.5 text-[10px] font-extrabold ${tab === value ? "bg-brand-600 text-white" : "bg-[#F5F5F6] text-[#535766]"}`}>{value === "PENDING_REVIEW" ? "IN REVIEW" : value}</button>)}
              </div>
              {visiblePosts.length === 0 ? <p className="py-10 text-center text-sm text-[#94969F]">No posts in this tab.</p> : (
                <div className="mt-3 divide-y divide-[#F5F5F6]">
                  {visiblePosts.map((post) => (
                    <div key={post.id} className="py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex min-w-0 gap-3">
                          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-[4px] bg-[#F5F5F6]">
                            {post.mediaType === "IMAGE" ? <img src={post.media?.[0]?.mediaUrl ?? post.mediaUrl} alt="" className="h-full w-full object-cover" /> : <video src={post.media?.[0]?.mediaUrl ?? post.mediaUrl} muted className="h-full w-full object-cover" />}
                          </div>
                          <div className="min-w-0">
                            <p className="line-clamp-2 text-sm font-semibold">{post.caption || `${post.mediaType} post`}</p>
                            <p className="mt-1 text-[10.5px] text-[#94969F]">{contentTypeLabel[post.contentType ?? "IMAGE"] ?? post.contentType} · {post.status.replaceAll("_", " ")} · {post.audience ?? "PUBLIC"} {post.archivedAt ? "· archived" : ""}</p>
                            {post.moderationNotes ? <p className="mt-1 rounded-[4px] bg-amber-50 px-2 py-1 text-[10px] text-amber-800">Review note: {post.moderationNotes}</p> : null}
                            {post.products?.length ? <p className="mt-1 text-[10.5px] text-brand-700">Tagged: {post.products.map((item) => item.product.nameEn).join(", ")}</p> : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {["DRAFT", "REJECTED"].includes(post.status) && !post.archivedAt ? <button disabled={busy} onClick={() => void submit(post.id)} className="rounded-[4px] bg-brand-600 px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">Submit</button> : null}
                          {!post.archivedAt ? <button disabled={busy} onClick={() => beginEdit(post)} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-brand-700">Edit</button> : null}
                          {post.status === "REJECTED" ? <button disabled={busy} onClick={() => void appeal(post)} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-[#535766]">Appeal</button> : null}
                          {["DRAFT", "REJECTED"].includes(post.status) ? <button disabled={busy} onClick={() => void openPreview(post)} className="rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-brand-700">Preview</button> : null}
                          <button disabled={busy} onClick={() => void archive(post)} className="inline-flex items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-[#535766]"><Archive size={11} /> {post.archivedAt ? "Restore" : "Archive"}</button>
                          <button disabled={busy} onClick={() => void remove(post)} className="inline-flex items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[10px] font-bold text-brand-700"><Trash2 size={11} /> Delete</button>
                        </div>
                      </div>
                      {editingId === post.id ? (
                        <div className="mt-3 rounded-[4px] border border-[#EAEAEC] bg-[#F5F5F6] p-3">
                          <textarea value={editCaption} onChange={(event) => setEditCaption(event.target.value)} rows={3} maxLength={3000} className="w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-xs" />
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <select value={editContentType} onChange={(event) => setEditContentType(event.target.value)} aria-label="Content type" className="rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs">{[...Object.entries(contentTypeLabel)].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                            <select value={editAudience} onChange={(event) => setEditAudience(event.target.value)} aria-label="Audience" className="rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs"><option value="PUBLIC">Public</option><option value="FOLLOWERS">Followers</option><option value="PRIVATE">Private</option><option value="UNLISTED">Unlisted</option></select>
                            <select value={editLanguage} onChange={(event) => setEditLanguage(event.target.value)} aria-label="Language" className="rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs"><option value="en">English</option><option value="bn">বাংলা</option></select>
                            <input value={editLocation} onChange={(event) => setEditLocation(event.target.value)} placeholder="Location" className="rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-xs" />
                          </div>
                          <div className="mt-2 max-h-28 space-y-1 overflow-y-auto rounded-[4px] bg-white p-2">{productOptions.slice(0, 20).map((item) => <label key={item.id} className="flex items-center gap-2 text-[10.5px]"><input type="checkbox" checked={editProducts.includes(item.id)} disabled={!editProducts.includes(item.id) && editProducts.length >= 5} onChange={(event) => setEditProducts((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /><span className="truncate">{item.nameEn}</span></label>)}</div>
                          <div className="mt-2 flex gap-2"><button disabled={busy} onClick={() => void saveEdit(post.id)} className="rounded-[4px] bg-brand-600 px-3 py-2 text-[10px] font-bold text-white">Save changes</button><button onClick={() => setEditingId(null)} className="rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[10px] font-bold">Cancel</button></div>
                          {post.status === "PUBLISHED" ? <p className="mt-1 text-[9.5px] text-[#94969F]">Editing a published post sends it back to moderation.</p> : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {preview ? <div role="dialog" aria-modal="true" aria-label="Private post preview" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setPreview(null)}><div className="w-full max-w-2xl rounded-[4px] bg-white p-4" onClick={(event) => event.stopPropagation()}><div className="mb-3 flex items-center justify-between"><div><p className="font-extrabold">Private media preview</p><p className="text-xs text-[#94969F]">Temporary secure link · expires in 60 seconds</p></div><button onClick={() => setPreview(null)} className="rounded-[4px] border px-3 py-2 text-xs font-bold">Close</button></div>{preview.mediaType === "IMAGE" ? <img src={preview.previewUrl} alt="Your private draft media" className="mx-auto max-h-[70vh] rounded-[4px] object-contain" /> : <video src={preview.previewUrl} controls playsInline className="mx-auto max-h-[70vh] w-full rounded-[4px]" />}</div></div> : null}
    </main>
    </SocialShell>
  );
}
