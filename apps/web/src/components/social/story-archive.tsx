"use client";

import { Eye, Film, Loader2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type ArchivedStory = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  caption: string | null;
  storyType: "MEDIA" | "TEXT";
  textContent: string | null;
  backgroundColor: string | null;
  createdAt: string;
  expiresAt: string;
  status: string;
  expired: boolean;
  product?: { id: string; nameEn: string } | null;
  _count?: { views: number; reactions?: number };
  highlights?: Array<{ id: string; title: string }>;
};
type Highlight = { id: string; title: string; coverUrl: string | null; _count?: { items: number } };
type Viewer = { userId: string; name: string | null; viewedAt: string };

const API = "/api/social";

export function StoryArchivePanel() {
  const [stories, setStories] = useState<ArchivedStory[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [textStory, setTextStory] = useState("");
  const [textColor, setTextColor] = useState("#282C3F");
  const [productId, setProductId] = useState("");

  const load = useCallback(async () => {
    const [archive, mine] = await Promise.all([
      fetch(`${API}/me/stories/archive`, { cache: "no-store" }),
      fetch(`${API}/me/highlights`, { cache: "no-store" }),
    ]);
    if (archive.ok) setStories(await archive.json() as ArchivedStory[]);
    if (mine.ok) setHighlights(await mine.json() as Highlight[]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createHighlight() {
    if (!title.trim()) { setMessage("Give the highlight a name."); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`${API}/me/highlights`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: title.trim(), storyIds: selected }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data as { message?: string }).message ?? "Could not create the highlight.");
      setTitle(""); setSelected([]); setMessage("Highlight saved to your public profile.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create the highlight."); }
    finally { setBusy(false); }
  }

  async function removeHighlight(id: string) {
    setBusy(true);
    try {
      await fetch(`${API}/me/highlights/${id}`, { method: "DELETE" });
      await load();
    } finally { setBusy(false); }
  }

  async function showViewers(id: string) {
    setViewers([]);
    const response = await fetch(`${API}/me/stories/${id}/viewers`, { cache: "no-store" });
    if (response.ok) {
      const data = await response.json() as { viewers: Viewer[] };
      setViewers(data.viewers ?? []);
    }
  }

  async function publishText() {
    if (!textStory.trim()) { setMessage("Write something for the text story."); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`${API}/me/stories`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ storyType: "TEXT", textContent: textStory.trim(), backgroundColor: textColor, productId: productId.trim() || undefined }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data as { message?: string }).message ?? "Could not publish the text story.");
      setTextStory(""); setProductId(""); setMessage("Text story published for 24 hours.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not publish the text story."); }
    finally { setBusy(false); }
  }

  function toggle(id: string) {
    setSelected((previous) => previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id]);
  }

  return (
    <section className="rounded-[4px] border border-[#EAEAEC] bg-white p-5">
      <div className="mb-3 flex items-center gap-2 font-extrabold"><Film size={18} className="text-brand-600" /> Story archive &amp; highlights</div>
      {message ? <p role="status" className="mb-3 rounded-[4px] bg-[#FAFBFC] px-3 py-2 text-[11.5px] text-brand-700">{message}</p> : null}

      <div className="rounded-[4px] border border-[#EAEAEC] bg-[#FAFBFC] p-3">
        <p className="text-[10.5px] font-bold uppercase tracking-[.06em] text-[#535766]">New text story</p>
        <textarea
          value={textStory}
          onChange={(event) => setTextStory(event.target.value)}
          maxLength={600}
          rows={3}
          placeholder="Write a text story…"
          className="mt-2 w-full rounded-[4px] border border-[#EAEAEC] bg-white px-3 py-2 text-[12px]"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input type="color" value={textColor} onChange={(event) => setTextColor(event.target.value)} aria-label="Text story background" className="h-8 w-10 rounded border border-[#D4D5D9] bg-white p-0.5" />
          <input value={productId} onChange={(event) => setProductId(event.target.value)} placeholder="Product ID (optional sticker)" className="min-w-0 flex-1 rounded-[4px] border border-[#EAEAEC] bg-white px-2 py-1.5 text-[11px]" />
          <button type="button" onClick={() => void publishText()} disabled={busy || !textStory.trim()} className="rounded-[4px] bg-[#282C3F] px-3 py-2 text-[10.5px] font-bold uppercase tracking-[.04em] text-white disabled:opacity-50">
            Publish text story
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={40} placeholder="Highlight name" className="h-9 min-w-[150px] flex-1 rounded-[4px] border border-[#EAEAEC] px-3 text-[12px]" />
        <button type="button" onClick={() => void createHighlight()} disabled={busy || !title.trim()} className="inline-flex h-9 items-center gap-1 rounded-[4px] bg-brand-600 px-3 text-[10.5px] font-bold uppercase tracking-[.04em] text-white disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Save highlight ({selected.length})
        </button>
      </div>

      {stories.length ? (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {stories.map((story) => (
            <button key={story.id} type="button" onClick={() => toggle(story.id)} className={`overflow-hidden rounded-[4px] border text-left ${selected.includes(story.id) ? "border-brand-600 ring-2 ring-brand-600/20" : "border-[#EAEAEC]"}`}>
              <span className="relative block aspect-[9/13] bg-[#F5F5F6]">
                {story.storyType === "TEXT" ? (
                  <span className="flex h-full w-full items-center justify-center p-2 text-center text-[10px] font-bold text-white" style={{ backgroundColor: story.backgroundColor || "#282C3F" }}>{story.textContent}</span>
                ) : story.mediaType === "IMAGE" ? (
                  <img src={story.mediaUrl} alt={story.caption ?? "Archived story"} className="h-full w-full object-cover" />
                ) : (
                  <video src={story.mediaUrl} muted className="h-full w-full object-cover" />
                )}
                <span className="absolute left-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[8.5px] font-bold text-white">{story.expired ? "Expired" : "Active"}</span>
              </span>
              <span className="block px-1.5 py-1 text-[9px] text-[#94969F]">
                {story._count?.views ?? 0} views{story.highlights?.length ? ` · ${story.highlights.length} highlight${story.highlights.length === 1 ? "" : "s"}` : ""}
              </span>
            </button>
          ))}
        </div>
      ) : <p className="mt-3 text-[11.5px] text-[#94969F]">Your published stories appear here after the 24-hour window.</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        {stories.slice(0, 6).map((story) => (
          <button key={story.id} type="button" onClick={() => void showViewers(story.id)} className="inline-flex items-center gap-1 rounded-[4px] border border-[#EAEAEC] px-2 py-1 text-[10px] font-semibold text-[#535766]">
            <Eye size={11} /> {story._count?.views ?? 0} viewers
          </button>
        ))}
      </div>
      {viewers ? (
        <div className="mt-2 rounded-[4px] border border-[#EAEAEC] p-2">
          <p className="text-[9.5px] font-bold uppercase tracking-[.06em] text-[#94969F]">Viewer list (owner only)</p>
          {viewers.length ? (
            <ul className="mt-1 space-y-1">
              {viewers.map((viewer) => <li key={`${viewer.userId}-${viewer.viewedAt}`} className="text-[11px] text-[#535766]">{viewer.name || "ANAN member"}</li>)}
            </ul>
          ) : <p className="mt-1 text-[11px] text-[#94969F]">No views recorded yet.</p>}
          <button type="button" onClick={() => setViewers(null)} className="mt-1 text-[10px] font-bold text-brand-700">Close</button>
        </div>
      ) : null}

      {highlights.length ? (
        <div className="mt-4">
          <p className="text-[9.5px] font-bold uppercase tracking-[.06em] text-[#94969F]">Your highlights</p>
          <ul className="mt-1 divide-y divide-[#F5F5F6]">
            {highlights.map((highlight) => (
              <li key={highlight.id} className="flex items-center justify-between gap-2 py-1.5 text-[11.5px] text-[#535766]">
                <span className="truncate">{highlight.title} <span className="text-[10px] text-[#94969F]">({highlight._count?.items ?? 0})</span></span>
                <button type="button" onClick={() => void removeHighlight(highlight.id)} aria-label={`Delete ${highlight.title}`} className="text-[#C7253E]"><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
