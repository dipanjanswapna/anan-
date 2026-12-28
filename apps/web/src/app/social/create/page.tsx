"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clapperboard,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  UploadCloud,
  UserRound,
  Video,
} from "lucide-react";
import { SocialShell } from "@/components/social/social-shell";
import { ProductTagger, type TaggableProduct } from "@/components/social/product-tagger";
import { Avatar, formatPaisa } from "@/components/social/social-ui";
import {
  socialCommerceNotice,
  socialMediaNotice,
  type CapabilityOverviewLike,
} from "@/lib/capability-copy";
import {
  MAX_LOCAL_VIDEO_BYTES,
  MAX_POST_IMAGES,
  isVideoFile,
  prepareImage,
  readFileAsDataUrl,
} from "@/components/social/media-utils";

type Mode = "POST" | "REEL" | "STORY";
type Step = 1 | 2 | 3;
type DraftMedia = {
  id: string;
  mediaType: "IMAGE" | "VIDEO";
  preview: string;
  dataBase64?: string;
  file?: File;
  altText: string;
};

type Profile = {
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  verified?: boolean;
} | null;

const modes: { id: Mode; label: string; hint: string; icon: typeof ImagePlus }[] = [
  { id: "POST", label: "Post", hint: "Up to 10 photos or one video", icon: ImagePlus },
  { id: "REEL", label: "Reel", hint: "One vertical video, shoppable", icon: Clapperboard },
  { id: "STORY", label: "Story", hint: "24 hours, product tag optional", icon: Sparkles },
];

const audiences = [
  { value: "PUBLIC", label: "Everyone" },
  { value: "FOLLOWERS", label: "Followers only" },
  { value: "UNLISTED", label: "Unlisted (link only)" },
  { value: "PRIVATE", label: "Only me" },
];

const stepTitles = ["Choose media", "Add details", "Share"];

export default function SocialCreatePage() {
  const [mode, setMode] = useState<Mode>("POST");
  const [step, setStep] = useState<Step>(1);
  const [media, setMedia] = useState<DraftMedia[]>([]);
  const [caption, setCaption] = useState("");
  const [location, setLocation] = useState("");
  const [audience, setAudience] = useState("PUBLIC");
  const [language, setLanguage] = useState("en");
  const [products, setProducts] = useState<TaggableProduct[]>([]);
  const [profile, setProfile] = useState<Profile>(null);
  const [platform, setPlatform] = useState<CapabilityOverviewLike>(null);
  const [authState, setAuthState] = useState<"checking" | "signed-out" | "ready">("checking");
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [assistOpen, setAssistOpen] = useState(false);
  const [assistTopic, setAssistTopic] = useState("");
  const [assistTone, setAssistTone] = useState<"friendly" | "short">("friendly");
  const [assistLoading, setAssistLoading] = useState(false);
  const [assistError, setAssistError] = useState("");
  const [assistCaptions, setAssistCaptions] = useState<string[]>([]);
  const [assistHashtags, setAssistHashtags] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const cameraInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetch("/api/social/me/profile", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          setAuthState("signed-out");
          return null;
        }
        if (!response.ok) throw new Error("profile");
        return (await response.json().catch(() => null)) as Profile;
      })
      .then((value) => {
        if (value === null) return;
        setProfile(value);
        // Every account is a creator; an empty response still means ready —
        // the API provisions the identity on the first write.
        setAuthState("ready");
      })
      .catch(() => setAuthState("signed-out"));
  }, []);

  useEffect(() => {
    void fetch("/api/platform", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => { if (payload) setPlatform(payload as CapabilityOverviewLike); })
      .catch(() => undefined);
  }, []);

  const resetMedia = useCallback(() => {
    setMedia([]);
    setCarouselIndex(0);
    if (fileInput.current) fileInput.current.value = "";
  }, []);

  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      setError("");
      const picked = Array.from(files);
      if (!picked.length) return;
      try {
        if (mode === "POST" && picked.some(isVideoFile)) {
          const video = picked.find(isVideoFile);
          if (!video) return;
          if (video.size > MAX_LOCAL_VIDEO_BYTES) throw new Error("Videos must be 11 MB or smaller while the local media driver is active.");
          setMedia([{ id: crypto.randomUUID(), mediaType: "VIDEO", preview: URL.createObjectURL(video), file: video, altText: "" }]);
          setCarouselIndex(0);
          return;
        }
        if (mode === "REEL") {
          const video = picked.find(isVideoFile);
          if (!video) throw new Error("Reels need an MP4 or WebM video.");
          if (video.size > MAX_LOCAL_VIDEO_BYTES) throw new Error("Reels must be 11 MB or smaller while the local media driver is active.");
          setMedia([{ id: crypto.randomUUID(), mediaType: "VIDEO", preview: URL.createObjectURL(video), file: video, altText: "" }]);
          setCarouselIndex(0);
          return;
        }
        if (mode === "STORY") {
          const file = picked[0];
          if (isVideoFile(file)) {
            if (file.size > MAX_LOCAL_VIDEO_BYTES) throw new Error("Story videos must be 11 MB or smaller.");
            setMedia([{ id: crypto.randomUUID(), mediaType: "VIDEO", preview: URL.createObjectURL(file), file, altText: "" }]);
          } else {
            const prepared = await prepareImage(file);
            setMedia([{ id: crypto.randomUUID(), mediaType: "IMAGE", ...prepared, altText: "" }]);
          }
          setCarouselIndex(0);
          return;
        }
        const images = picked.filter((file) => file.type.startsWith("image/"));
        if (!images.length) throw new Error("Choose JPG, PNG or WebP photos.");
        const room = MAX_POST_IMAGES - media.length;
        if (room <= 0) throw new Error(`A post can hold up to ${MAX_POST_IMAGES} photos.`);
        const prepared = await Promise.all(images.slice(0, room).map(prepareImage));
        setMedia((current) => [
          ...current,
          ...prepared.map((item) => ({
            id: crypto.randomUUID(),
            mediaType: "IMAGE" as const,
            ...item,
            altText: "",
          })),
        ]);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "That file could not be added.");
      }
    },
    [mode, media.length],
  );

  const removeMedia = (id: string) => {
    setMedia((current) => current.filter((item) => item.id !== id));
    setCarouselIndex(0);
  };

  const changeMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    resetMedia();
    setProducts([]);
    setError("");
    setStep(1);
  };

  const canPublish = media.length > 0 && (mode === "STORY" || products.length > 0) && !publishing;
  const productRequired = mode !== "STORY";

  async function publish() {
    if (!media.length) {
      setError("Add at least one photo or video first.");
      setStep(1);
      return;
    }
    if (productRequired && !products.length) {
      setError("Tag at least one ANAN product so shoppers can buy this look.");
      setStep(2);
      return;
    }
    setPublishing(true);
    setError("");
    try {
      if (mode === "STORY") {
        const item = media[0];
        const dataBase64 = item.file ? await readFileAsDataUrl(item.file) : item.dataBase64;
        if (!dataBase64) throw new Error("That story media could not be read.");
        const response = await fetch("/api/social/me/stories", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            mediaType: item.mediaType,
            dataBase64,
            caption: caption.trim() || undefined,
            storyType: "MEDIA",
            productId: products[0]?.id,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.message ?? "Could not publish this story.");
        setStep(3);
        return;
      }

      const payload = await Promise.all(
        media.map(async (item) => ({
          mediaType: item.mediaType,
          dataBase64: item.file ? await readFileAsDataUrl(item.file) : item.dataBase64,
          altText: item.altText.trim() || undefined,
        })),
      );
      const contentType = media[0].mediaType;
      const response = await fetch("/api/social/me/posts/compose", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contentType,
          audience,
          caption: caption.trim() || undefined,
          location: location.trim() || undefined,
          language,
          clientPostId: crypto.randomUUID(),
          productIds: products.map((product) => product.id),
          media: payload,
        }),
      });
      const created = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(created?.message ?? "Could not create this post.");

      const submitted = await fetch(`/api/social/me/posts/${encodeURIComponent(created.id)}`, { method: "POST" });
      const result = await submitted.json().catch(() => ({}));
      if (!submitted.ok) throw new Error(result?.message ?? "The draft was saved, but it could not be sent for review.");
      setStep(3);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not publish. Try again.");
    } finally {
      setPublishing(false);
    }
  }

  const suggestCaptions = useCallback(async () => {
    if (assistTopic.trim().length < 3) {
      setAssistError("Topic must be at least 3 characters.");
      return;
    }
    setAssistLoading(true);
    setAssistError("");
    try {
      const response = await fetch("/api/social/me/assistant/caption", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ topic: assistTopic.trim(), tone: assistTone, language }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.message ?? "The caption assistant did not answer.");
      setAssistCaptions(Array.isArray(data?.captions) ? data.captions : []);
      setAssistHashtags(Array.isArray(data?.hashtags) ? data.hashtags : []);
      if (!Array.isArray(data?.captions) || !data.captions.length) setAssistError("No suggestions returned.");
    } catch (cause) {
      setAssistError(cause instanceof Error ? cause.message : "The caption assistant did not answer.");
      setAssistCaptions([]);
      setAssistHashtags([]);
    } finally {
      setAssistLoading(false);
    }
  }, [assistTopic, assistTone, language]);

  const restart = () => {
    resetMedia();
    setProducts([]);
    setCaption("");
    setLocation("");
    setAudience("PUBLIC");
    setError("");
    setStep(1);
  };

  const activeMedia = media[Math.min(carouselIndex, Math.max(media.length - 1, 0))];

  return (
    <SocialShell>
      <div className="mx-auto w-full max-w-[1120px] px-3 pb-10 pt-4 sm:px-5 sm:pt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Link href="/social" className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-brand-700">
              <ArrowLeft size={14} aria-hidden /> Back to feed
            </Link>
            <h1 className="mt-1.5 text-[22px] font-extrabold tracking-[-.4px] text-[#282C3F] sm:text-2xl">Create</h1>
            <p className="mt-0.5 text-[12px] text-[#5F636E]">{socialCommerceNotice(platform)}</p>
          </div>
          {authState === "ready" && profile ? (
            <div className="hidden items-center gap-2 sm:flex">
              <Avatar src={profile.avatarUrl} name={profile.displayName} size={34} />
              <div className="leading-tight">
                <p className="text-[12px] font-extrabold text-[#282C3F]">{profile.displayName}</p>
                <p className="text-[10.5px] text-[#5F636E]">@{profile.handle}</p>
              </div>
            </div>
          ) : null}
        </div>

        {authState === "checking" ? (
          <div className="mt-6 grid place-items-center rounded-[6px] border border-[#EAEAEC] bg-white py-20 text-[12px] text-[#5F636E]">
            <Loader2 size={20} className="animate-spin" aria-hidden />
          </div>
        ) : authState !== "ready" ? (
          <section className="mx-auto mt-6 max-w-md rounded-[8px] border border-[#EAEAEC] bg-white p-6 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FFF0F4] text-brand-600">
              <UserRound size={22} aria-hidden />
            </span>
            <h2 className="mt-3 text-base font-extrabold text-[#282C3F]">Sign in to create</h2>
            <p className="mt-1.5 text-[12px] leading-5 text-[#5F636E]">
              Every ANAN account is already a creator: sign in and your profile and handle exist automatically. Then upload media, tag a product and share the look.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link href="/login?next=/social/create" className="rounded-[4px] bg-brand-600 px-4 py-2.5 text-[12px] font-extrabold text-white">
                Sign in
              </Link>
              <Link href="/social" className="rounded-[4px] border border-[#D4D5D9] px-4 py-2.5 text-[12px] font-bold text-[#535766]">
                Browse instead
              </Link>
            </div>
          </section>
        ) : step === 3 ? (
          <section className="mx-auto mt-6 max-w-lg rounded-[8px] border border-[#EAEAEC] bg-white p-7 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-600">
              <Check size={26} aria-hidden />
            </span>
            <h2 className="mt-4 text-lg font-extrabold text-[#282C3F]">
              {mode === "STORY" ? "Story is live for 24 hours" : "Sent for moderation"}
            </h2>
            <p className="mt-1.5 text-[12.5px] leading-5 text-[#5F636E]">
              {mode === "STORY"
                ? "Your story appears in the tray now and disappears after 24 hours. Save it to Highlights from your profile."
                : "ANAN reviews every post before it reaches the feed. You can follow the status on your profile."}
            </p>
            {products.length ? (
              <div className="mt-4 rounded-[6px] border border-[#EAEAEC] bg-[#FFF7F9] p-3 text-left">
                <p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-brand-700">Tagged products</p>
                <ul className="mt-1.5 space-y-1">
                  {products.map((product) => (
                    <li key={product.id} className="flex items-center justify-between gap-2 text-[11.5px] font-semibold text-[#282C3F]">
                      <span className="truncate">{product.nameEn}</span>
                      <span className="shrink-0 text-brand-700">{formatPaisa(product.pricePaisa)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Link href="/social/me" className="rounded-[4px] bg-brand-600 px-4 py-2.5 text-[12px] font-extrabold text-white">
                Open your profile
              </Link>
              <button type="button" onClick={restart} className="rounded-[4px] border border-[#D4D5D9] px-4 py-2.5 text-[12px] font-bold text-[#535766]">
                Create another
              </button>
              <Link href="/social" className="rounded-[4px] border border-[#D4D5D9] px-4 py-2.5 text-[12px] font-bold text-[#535766]">
                Back to feed
              </Link>
            </div>
          </section>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {modes.map((item) => {
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => changeMode(item.id)}
                    aria-pressed={active}
                    className={`flex min-h-[42px] items-center gap-2 rounded-[6px] border px-3 py-2 text-left transition ${
                      active ? "border-brand-600 bg-[#FFF0F4] text-brand-700" : "border-[#EAEAEC] bg-white text-[#535766] hover:border-[#D4D5D9]"
                    }`}
                  >
                    <item.icon size={17} aria-hidden />
                    <span>
                      <span className="block text-[12px] font-extrabold leading-tight">{item.label}</span>
                      <span className="block text-[9.5px] font-semibold opacity-70">{item.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <ol className="mt-4 flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[.1em]">
              {stepTitles.map((title, index) => {
                const value = (index + 1) as Step;
                const active = step === value;
                const done = step > value;
                return (
                  <li key={title} className="flex flex-1 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => value < step && setStep(value)}
                      disabled={value > step}
                      className={`flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-[4px] px-2 ${
                        active ? "bg-[#282C3F] text-white" : done ? "bg-[#FFF0F4] text-brand-700" : "bg-[#F5F5F6] text-[#5F636E]"
                      }`}
                    >
                      <span className={`grid h-4 w-4 place-items-center rounded-full text-[9px] ${active ? "bg-white/20" : done ? "bg-brand-600 text-white" : "bg-white"}`}>
                        {done ? <Check size={9} aria-hidden /> : value}
                      </span>
                      <span className="hidden sm:inline">{title}</span>
                    </button>
                  </li>
                );
              })}
            </ol>

            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
              <section className="order-1 rounded-[8px] border border-[#EAEAEC] bg-white p-3 sm:p-4">
                {media.length === 0 ? (
                  <div
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragging(false);
                      void addFiles(event.dataTransfer.files);
                    }}
                    className={`grid place-items-center rounded-[6px] border-2 border-dashed px-4 py-14 text-center transition ${
                      dragging ? "border-brand-500 bg-[#FFF7F9]" : "border-[#D4D5D9] bg-[#FAFBFC]"
                    }`}
                  >
                    <UploadCloud size={30} className="text-brand-500" aria-hidden />
                    <p className="mt-3 text-[13px] font-extrabold text-[#282C3F]">
                      {mode === "REEL" ? "Drop a vertical video" : mode === "STORY" ? "Drop a photo or video" : "Drop photos or a video"}
                    </p>
                    <p className="mt-1 text-[11px] text-[#5F636E]">
                      {mode === "POST"
                        ? `Up to ${MAX_POST_IMAGES} photos, or one MP4/WebM clip (max 11 MB locally).`
                        : mode === "REEL"
                          ? "MP4 or WebM, max 11 MB locally. Vertical 9:16 looks best."
                          : "A photo or a short video. Disappears after 24 hours."}
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInput.current?.click()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-4 py-2 text-[12px] font-extrabold text-white"
                      >
                        <ImagePlus size={14} aria-hidden /> Choose from device
                      </button>
                      <button
                        type="button"
                        onClick={() => cameraInput.current?.click()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-4 py-2 text-[12px] font-bold text-[#535766]"
                      >
                        <Video size={14} aria-hidden /> Camera
                      </button>
                    </div>
                    <input
                      ref={fileInput}
                      type="file"
                      hidden
                      multiple={mode === "POST"}
                      accept={mode === "POST" ? "image/*,video/mp4,video/webm" : mode === "REEL" ? "video/mp4,video/webm" : "image/*,video/mp4,video/webm"}
                      onChange={(event) => event.target.files && void addFiles(event.target.files)}
                    />
                    <input
                      ref={cameraInput}
                      type="file"
                      hidden
                      accept="image/*,video/mp4,video/webm"
                      capture="environment"
                      onChange={(event) => event.target.files && void addFiles(event.target.files)}
                    />
                  </div>
                ) : (
                  <>
                    <div className="relative overflow-hidden rounded-[6px] bg-[#282C3F]">
                      <div className={mode === "POST" ? "aspect-[4/5]" : "aspect-[9/16] max-h-[520px] mx-auto"}>
                        {activeMedia ? (
                          activeMedia.mediaType === "VIDEO" ? (
                            <video src={activeMedia.preview} controls playsInline className="h-full w-full object-contain" />
                          ) : (
                            <img src={activeMedia.preview} alt="" className="h-full w-full object-contain" />
                          )
                        ) : null}
                      </div>
                      {media.length > 1 ? (
                        <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
                          {media.map((item, index) => (
                            <button
                              key={item.id}
                              type="button"
                              aria-label={`Show media ${index + 1}`}
                              onClick={() => setCarouselIndex(index)}
                              className={`h-1.5 rounded-full transition-all ${index === carouselIndex ? "w-5 bg-white" : "w-1.5 bg-white/50"}`}
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {media.map((item, index) => (
                        <div key={item.id} className="relative">
                          <button
                            type="button"
                            onClick={() => setCarouselIndex(index)}
                            aria-label={`Select media ${index + 1}`}
                            className={`block h-14 w-14 overflow-hidden rounded-[4px] border-2 ${index === carouselIndex ? "border-brand-600" : "border-transparent"}`}
                          >
                            {item.mediaType === "VIDEO" ? (
                              <video src={item.preview} muted className="h-full w-full object-cover" />
                            ) : (
                              <img src={item.preview} alt="" className="h-full w-full object-cover" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeMedia(item.id)}
                            aria-label={`Remove media ${index + 1}`}
                            className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-[#282C3F] text-white"
                          >
                            <Trash2 size={10} aria-hidden />
                          </button>
                        </div>
                      ))}
                      {mode === "POST" && media.length < MAX_POST_IMAGES && media[0]?.mediaType !== "VIDEO" ? (
                        <button
                          type="button"
                          onClick={() => fileInput.current?.click()}
                          aria-label="Add more photos"
                          className="grid h-14 w-14 place-items-center rounded-[4px] border border-dashed border-[#D4D5D9] text-[#5F636E] hover:border-brand-400 hover:text-brand-700"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <button type="button" onClick={resetMedia} className="text-[10.5px] font-bold text-[#5F636E] underline underline-offset-2">
                        Replace media
                      </button>
                      <span className="text-[10.5px] text-[#5F636E]">
                        {media.length} {media.length === 1 ? "item" : "items"} · compressed in your browser
                      </span>
                    </div>
                  </>
                )}
                {error ? (
                  <p role="alert" className="mt-3 rounded-[4px] border border-brand-100 bg-[#FFF7F9] px-3 py-2 text-[11.5px] font-semibold text-brand-700">
                    {error}
                  </p>
                ) : null}
              </section>

              <section className="order-2 space-y-3">
                {step === 1 ? (
                  <div className="rounded-[8px] border border-[#EAEAEC] bg-white p-4">
                    <h2 className="text-[13px] font-extrabold text-[#282C3F]">Media first</h2>
                    <p className="mt-1 text-[11.5px] leading-5 text-[#5F636E]">
                      Pick your best shot — it becomes the cover. Photos are resized to 1600px and reviewed by ANAN moderation before publishing.
                    </p>
                    <ul className="mt-3 space-y-2 text-[11.5px] text-[#535766]">
                      <li className="flex items-start gap-2"><Check size={13} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden /> {socialMediaNotice(platform)}</li>
                      <li className="flex items-start gap-2"><Check size={13} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden /> Alt text per photo for screen readers</li>
                    </ul>
                    <button
                      type="button"
                      disabled={!media.length}
                      onClick={() => setStep(2)}
                      className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[4px] bg-brand-600 px-4 py-2.5 text-[12.5px] font-extrabold text-white disabled:opacity-50"
                    >
                      Continue <ArrowRight size={14} aria-hidden />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-[8px] border border-[#EAEAEC] bg-white p-4">
                    <h2 className="text-[13px] font-extrabold text-[#282C3F]">
                      {mode === "STORY" ? "Story details" : "Post details"}
                    </h2>
                    <div className="mt-3 space-y-3">
                      <label className="block text-[11px] font-extrabold text-[#535766]">
                        Caption
                        <textarea
                          value={caption}
                          onChange={(event) => setCaption(event.target.value.slice(0, 3000))}
                          rows={3}
                          placeholder={mode === "STORY" ? "Say something about this story…" : "What is this look? #hashtags and @mentions work here"}
                          className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-3 py-2 text-[12.5px] font-normal text-[#282C3F] outline-none transition focus:border-brand-400"
                        />
                        <span className="mt-0.5 block text-right text-[10px] font-semibold text-[#5F636E]">{caption.length}/3000</span>
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => setAssistOpen((value) => !value)}
                            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#D4D5D9] px-2.5 py-1.5 text-[11px] font-bold text-[#535766] hover:border-brand-400 hover:text-brand-700"
                            aria-expanded={assistOpen}
                          >
                            <Sparkles size={12} aria-hidden /> Suggest caption
                          </button>
                        </div>
                        {assistOpen ? (
                          <div className="mt-2 rounded-[6px] border border-[#EAEAEC] bg-[#FAFBFC] p-2.5">
                            <label className="block text-[10.5px] font-extrabold text-[#535766]">
                              Topic
                              <input
                                value={assistTopic}
                                onChange={(event) => setAssistTopic(event.target.value.slice(0, 120))}
                                placeholder="What is this look about?"
                                className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-2.5 py-1.5 text-[12px] font-normal text-[#282C3F] outline-none focus:border-brand-400"
                              />
                            </label>
                            <div className="mt-2 flex items-center gap-2">
                              <label className="block text-[10.5px] font-extrabold text-[#535766]">
                                Tone
                                <select
                                  value={assistTone}
                                  onChange={(event) => setAssistTone(event.target.value === "short" ? "short" : "friendly")}
                                  className="ml-1 rounded-[4px] border border-[#EAEAEC] px-2 py-1 text-[11.5px] font-normal"
                                >
                                  <option value="friendly">Friendly</option>
                                  <option value="short">Short</option>
                                </select>
                              </label>
                              <button
                                type="button"
                                onClick={() => void suggestCaptions()}
                                disabled={assistLoading || assistTopic.trim().length < 3}
                                className="ml-auto inline-flex min-h-[32px] items-center gap-1.5 rounded-[4px] bg-brand-600 px-3 py-1.5 text-[11.5px] font-extrabold text-white disabled:opacity-50"
                              >
                                {assistLoading ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Sparkles size={12} aria-hidden />}
                                {assistLoading ? "Thinking…" : "Get suggestions"}
                              </button>
                            </div>
                            {assistError ? (
                              <p role="alert" className="mt-2 rounded-[4px] border border-brand-100 bg-[#FFF7F9] px-2.5 py-1.5 text-[11px] font-semibold text-brand-700">{assistError}</p>
                            ) : null}
                            {assistCaptions.length ? (
                              <ul className="mt-2 space-y-1.5">
                                {assistCaptions.map((item, index) => (
                                  <li key={index}>
                                    <button
                                      type="button"
                                      onClick={() => setCaption(item.slice(0, 3000))}
                                      className="w-full rounded-[4px] border border-[#EAEAEC] bg-white px-2.5 py-2 text-left text-[11.5px] text-[#282C3F] hover:border-brand-400"
                                    >
                                      {item}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                            {assistHashtags.length ? (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {assistHashtags.map((tag) => (
                                  <button
                                    key={tag}
                                    type="button"
                                    onClick={() => setCaption((current) => (current.includes("#" + tag) ? current : `${current.trim()} #${tag}`.trim()).slice(0, 3000))}
                                    className="rounded-full border border-brand-200 bg-[#FFF0F4] px-2 py-0.5 text-[10px] font-bold text-brand-700"
                                  >
                                    #{tag}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                            <p className="mt-2 text-[9.5px] font-semibold text-[#5F636E]">Suggestions only. Edit before publishing; nothing is posted automatically.</p>
                          </div>
                        ) : null}
                      </label>

                      {mode !== "STORY" ? (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block text-[11px] font-extrabold text-[#535766]">
                            Audience
                            <select
                              value={audience}
                              onChange={(event) => setAudience(event.target.value)}
                              className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-[12px] font-normal"
                            >
                              {audiences.map((item) => (
                                <option key={item.value} value={item.value}>{item.label}</option>
                              ))}
                            </select>
                          </label>
                          <label className="block text-[11px] font-extrabold text-[#535766]">
                            Language
                            <select
                              value={language}
                              onChange={(event) => setLanguage(event.target.value)}
                              className="mt-1 w-full rounded-[4px] border border-[#EAEAEC] px-2 py-2 text-[12px] font-normal"
                            >
                              <option value="en">English</option>
                              <option value="bn">বাংলা</option>
                            </select>
                          </label>
                        </div>
                      ) : null}

                      <label className="block text-[11px] font-extrabold text-[#535766]">
                        Location
                        <span className="relative mt-1 block">
                          <MapPin size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#5F636E]" aria-hidden />
                          <input
                            value={location}
                            onChange={(event) => setLocation(event.target.value.slice(0, 160))}
                            placeholder="Dhaka, Bangladesh"
                            className="w-full rounded-[4px] border border-[#EAEAEC] py-2 pl-8 pr-3 text-[12.5px] font-normal text-[#282C3F] outline-none transition focus:border-brand-400"
                          />
                        </span>
                      </label>

                      <ProductTagger
                        value={products}
                        onChange={setProducts}
                        required={productRequired}
                        hint={
                          mode === "STORY"
                            ? "Optional for stories. Tag a product and viewers get a shop link on the story."
                            : mode === "REEL"
                              ? "Shoppable reel: viewers get a buy button next to the video."
                              : "Shoppable post: a buy card appears under your post."
                        }
                      />

                      {products.length ? (
                        <div className="rounded-[6px] border border-[#EAEAEC] bg-[#FFF7F9] p-2.5">
                          <p className="text-[9.5px] font-extrabold uppercase tracking-[.12em] text-brand-700">Buy this look preview</p>
                          <ul className="mt-1.5 space-y-1.5">
                            {products.map((product) => (
                              <li key={product.id} className="flex items-center gap-2">
                                <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-white">
                                  {product.imageUrl ?? product.images?.[0]?.url ? (
                                    <img src={product.imageUrl ?? product.images?.[0]?.url ?? ""} alt="" className="h-full w-full object-cover" />
                                  ) : (
                                    <ShoppingBag size={13} className="text-[#5F636E]" aria-hidden />
                                  )}
                                </span>
                                <span className="min-w-0 flex-1 text-[11px] font-bold text-[#282C3F]">
                                  <span className="block truncate">{product.nameEn}</span>
                                  <span className="block text-[10px] font-extrabold text-brand-700">{formatPaisa(product.pricePaisa)}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#282C3F] px-2 py-1 text-[9px] font-extrabold uppercase tracking-[.06em] text-white">
                                  <Tag size={9} aria-hidden /> Shop
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setStep(1)}
                          className="inline-flex min-h-[42px] items-center gap-1 rounded-[4px] border border-[#D4D5D9] px-3 py-2 text-[12px] font-bold text-[#535766]"
                        >
                          <ArrowLeft size={13} aria-hidden /> Back
                        </button>
                        <button
                          type="button"
                          onClick={() => void publish()}
                          disabled={!canPublish}
                          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-[4px] bg-brand-600 px-4 py-2 text-[12.5px] font-extrabold text-white disabled:opacity-50"
                        >
                          {publishing ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />}
                          {publishing ? "Sharing…" : mode === "STORY" ? "Share story" : "Share for review"}
                        </button>
                      </div>
                      {productRequired && !products.length ? (
                        <p className="text-[10.5px] font-semibold text-brand-700">
                          Product tag is required to publish a {mode === "REEL" ? "reel" : "post"}.
                        </p>
                      ) : null}
                    </div>
                  </div>
                )}

                <aside className="rounded-[8px] border border-[#EAEAEC] bg-white p-4">
                  <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[#5F636E]">How it works</p>
                  <ol className="mt-2 space-y-1.5 text-[11px] leading-5 text-[#535766]">
                    <li className="flex gap-2"><span className="font-extrabold text-brand-700">1</span> Pick a photo or video.</li>
                    <li className="flex gap-2"><span className="font-extrabold text-brand-700">2</span> Write a caption and tag the product you are wearing or using.</li>
                    <li className="flex gap-2"><span className="font-extrabold text-brand-700">3</span> ANAN moderation reviews it, then it reaches the feed.</li>
                  </ol>
                  <p className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold text-[#5F636E]">
                    <Search size={11} aria-hidden /> Tagged products link straight to the storefront.
                  </p>
                </aside>
              </section>
            </div>
          </>
        )}
      </div>
    </SocialShell>
  );
}
