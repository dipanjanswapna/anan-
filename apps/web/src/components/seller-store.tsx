"use client";

/* intentionally: next/image rule suppressed */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck, BarChart3, BookOpen, ChevronRight, CircleAlert, ExternalLink, ImagePlus,
  LayoutGrid, LoaderCircle, MessageSquare, Package, Pencil, Plus, Save, Sparkles, Star,
  Store, Trash2, Users,
} from "lucide-react";
import { formatDate, formatTaka, prettyStatus } from "@/lib/format";
import { confirmAction } from "@/components/confirm-dialog";
import { BangladeshAddressPicker, type GeoPatch } from "@/components/bangladesh-address-picker";

type StoreProfile = {
  id: string; storeName: string; storeSlug: string; status: string; tagline: string | null;
  description: string | null; logoUrl: string | null; bannerUrl: string | null;
  businessCategory: string | null; contactEmail: string | null; contactPhone: string | null;
  address: string | null; city: string | null;
  division: string | null; district: string | null; upazila: string | null; postalCode: string | null;
  divisionId: number | null; districtId: number | null; upazilaId: number | null; postcodeId: number | null;
  socialLinks: Record<string, string> | null;
  themeColor: string; productLayout: "GRID" | "LIST" | string; sections: string[] | null;
  isPublished: boolean; featured: boolean; verifiedAt: string | null; commissionRateBps: number;
  joinedAt: string; rating: { average: number; count: number }; followerCount: number;
};
type Verification = {
  id: string; status: "PENDING" | "APPROVED" | "REJECTED"; businessName: string; businessType: string;
  documentUrl: string | null; note: string | null; decisionNote: string | null;
  submittedAt: string; reviewedAt: string | null;
};
type Policy = { id: string; type: string; content: string; isActive: boolean; updatedAt: string };
type Payload = {
  store: StoreProfile;
  verification: Verification | null;
  verificationHistory: Verification[];
  policies: Policy[];
  slugHistory: { id: string; oldSlug: string; createdAt: string }[];
  completion: { percent: number; missing: string[] };
  stats: {
    products: number; approvedProducts: number; pendingProducts: number; digitalProducts: number;
    orders: number; deliveredRevenuePaisa: string; followers: number; reviews: number;
  };
};
type Collection = {
  id: string; title: string; slug: string; description: string | null; isActive: boolean; sortOrder: number;
  items: { id: string; product: { id: string; nameEn: string; pricePaisa: string; status: string; imageUrl: string | null } }[];
};
type Announcement = { id: string; title: string; body: string; status: string; publishedAt: string | null; expiresAt: string | null; createdAt: string };
type Review = {
  id: string; rating: number; title: string | null; body: string | null; createdAt: string;
  customerName: string; product: { id: string; nameEn: string; slug: string };
  reply: { id: string; body: string; createdAt: string } | null;
};
type Analytics = {
  rangeDays: number; orders: number; deliveredOrders: number; deliveredRevenuePaisa: string;
  averageDeliveredOrderPaisa: string; statuses: Record<string, number>;
  daily: { date: string; orders: number; revenuePaisa: string }[];
  topProducts: { productId: string; name: string; quantity: number; revenuePaisa: string }[];
  followers: number; rating: { average: number; count: number }; productViewsAvailable: boolean;
};
type SellerProduct = { id: string; nameEn: string; status: string; pricePaisa: string };

const POLICY_LABELS: Record<string, string> = {
  SHIPPING: "Shipping policy",
  RETURN_REFUND: "Return & refund policy",
  CANCELLATION: "Cancellation policy",
  WARRANTY: "Warranty policy",
  DIGITAL_DELIVERY: "Digital delivery policy",
  SUBSCRIPTION_RENEWAL: "Subscription renewal policy",
  SUPPORT: "Customer support policy",
  PRIVACY: "Privacy information",
};
const SECTION_LABELS: Record<string, string> = {
  products: "Physical products",
  digital: "Digital products",
  collections: "Collections",
  offers: "Offers",
  about: "About",
  reviews: "Reviews",
  policies: "Policies",
  announcements: "Announcements",
};
const TABS = [
  ["profile", "Store profile", Store],
  ["policies", "Policies", BookOpen],
  ["verification", "Verification", BadgeCheck],
  ["collections", "Collections", LayoutGrid],
  ["announcements", "Announcements", Sparkles],
  ["reviews", "Reviews", MessageSquare],
  ["analytics", "Analytics", BarChart3],
  ["followers", "Followers", Users],
] as const;

function emptyPolicies(current: Policy[]): Record<string, { content: string; isActive: boolean }> {
  return Object.fromEntries(
    Object.keys(POLICY_LABELS).map((type) => {
      const found = current.find((policy) => policy.type === type);
      return [type, { content: found?.content ?? "", isActive: found?.isActive ?? true }];
    }),
  );
}

export function SellerStore() {
  const [data, setData] = useState<Payload | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("profile");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState("");
  const [form, setForm] = useState({
    storeName: "", storeSlug: "", tagline: "", description: "", logoUrl: "", bannerUrl: "",
    businessCategory: "", contactEmail: "", contactPhone: "", address: "", city: "",
    division: "", district: "", upazila: "", postalCode: "",
    divisionId: undefined as number | undefined, districtId: undefined as number | undefined,
    upazilaId: undefined as number | undefined, postcodeId: undefined as number | undefined,
    themeColor: "#7C3AED", productLayout: "GRID", isPublished: true,
    sections: [] as string[],
    socialLinks: { facebook: "", instagram: "", tiktok: "", youtube: "", x: "", linkedin: "", website: "", whatsapp: "" },
  });
  const [policies, setPolicies] = useState<Record<string, { content: string; isActive: boolean }>>({});
  const [verificationForm, setVerificationForm] = useState({ businessName: "", businessType: "", documentUrl: "", note: "" });
  const [collections, setCollections] = useState<Collection[]>([]);
  const [products, setProducts] = useState<SellerProduct[]>([]);
  const [collectionForm, setCollectionForm] = useState({ title: "", description: "", productIds: [] as string[] });
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementForm, setAnnouncementForm] = useState({ id: "", title: "", body: "", status: "PUBLISHED", expiresAt: "" });
  const [reviews, setReviews] = useState<Review[]>([]);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [followers, setFollowers] = useState<{ count: number; followers: { id: string; name: string; followedAt: string }[] } | null>(null);

  const apply = (payload: Payload) => {
    setData(payload);
    const store = payload.store;
    setForm({
      storeName: store.storeName,
      storeSlug: store.storeSlug,
      tagline: store.tagline ?? "",
      description: store.description ?? "",
      logoUrl: store.logoUrl ?? "",
      bannerUrl: store.bannerUrl ?? "",
      businessCategory: store.businessCategory ?? "",
      contactEmail: store.contactEmail ?? "",
      contactPhone: store.contactPhone ?? "",
      address: store.address ?? "",
      city: store.city ?? "",
      division: store.division ?? "",
      district: store.district ?? "",
      upazila: store.upazila ?? "",
      postalCode: store.postalCode ?? "",
      divisionId: store.divisionId ?? undefined,
      districtId: store.districtId ?? undefined,
      upazilaId: store.upazilaId ?? undefined,
      postcodeId: store.postcodeId ?? undefined,
      themeColor: store.themeColor ?? "#7C3AED",
      productLayout: store.productLayout === "LIST" ? "LIST" : "GRID",
      isPublished: store.isPublished,
      sections: store.sections ?? Object.keys(SECTION_LABELS),
      socialLinks: Object.fromEntries(
        Object.keys(form.socialLinks).map((key) => [key, store.socialLinks?.[key] ?? ""]),
      ) as typeof form.socialLinks,
    });
    setPolicies(emptyPolicies(payload.policies));
    setVerificationForm({
      businessName: payload.verification?.businessName ?? store.storeName,
      businessType: payload.verification?.businessType ?? store.businessCategory ?? "",
      documentUrl: payload.verification?.documentUrl ?? "",
      note: "",
    });
  };

  const load = async () => {
    const response = await fetch("/api/seller/store", { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/seller/login");
      return;
    }
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Unable to load your store.");
    apply(payload as Payload);
  };

  useEffect(() => {
    void load()
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load your store."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!data) return;
    setNotice("");
    const base = "/api/seller/store";
    void (async () => {
      try {
        if (tab === "collections") {
          const [collectionResponse, productResponse] = await Promise.all([
            fetch(`${base}/collections`, { cache: "no-store" }),
            fetch("/api/seller/products?limit=48", { cache: "no-store" }),
          ]);
          const collectionPayload = await collectionResponse.json();
          const productPayload = await productResponse.json();
          setCollections(Array.isArray(collectionPayload) ? collectionPayload : collectionPayload.collections ?? []);
          setProducts(productPayload.products ?? []);
        } else if (tab === "announcements") {
          const response = await fetch(`${base}/announcements`, { cache: "no-store" });
          const payload = await response.json();
          setAnnouncements(Array.isArray(payload) ? payload : []);
        } else if (tab === "reviews") {
          const response = await fetch(`${base}/reviews`, { cache: "no-store" });
          const payload = await response.json();
          setReviews(payload.reviews ?? []);
        } else if (tab === "analytics") {
          const response = await fetch(`${base}/analytics`, { cache: "no-store" });
          const payload = await response.json();
          if (response.ok) setAnalytics(payload);
        } else if (tab === "followers") {
          const response = await fetch(`${base}/followers`, { cache: "no-store" });
          const payload = await response.json();
          if (response.ok) setFollowers(payload);
        }
      } catch {
        setError("This section could not be loaded. Try again.");
      }
    })();
  }, [tab, data?.store.id]);

  const missing = useMemo(() => data?.completion.missing ?? [], [data]);

  async function request(path: string, method: string, body?: unknown) {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || "Request failed.");
    return payload;
  }

  async function saveProfile() {
    setSaving("profile"); setError(""); setNotice("");
    try {
      const payload = await request("/api/seller/store", "PATCH", {
        ...form,
        tagline: form.tagline || null,
        description: form.description || null,
        logoUrl: form.logoUrl || null,
        bannerUrl: form.bannerUrl || null,
        businessCategory: form.businessCategory || null,
        contactEmail: form.contactEmail || null,
        contactPhone: form.contactPhone || null,
        address: form.address || null,
        city: form.city || (form.district ? `${form.upazila ? `${form.upazila}, ` : ""}${form.district}` : null),
        division: form.division || null,
        district: form.district || null,
        upazila: form.upazila || null,
        postalCode: form.postalCode || null,
        divisionId: form.divisionId ?? null,
        districtId: form.districtId ?? null,
        upazilaId: form.upazilaId ?? null,
        postcodeId: form.postcodeId ?? null,
        socialLinks: Object.fromEntries(Object.entries(form.socialLinks).filter(([, value]) => value.trim())),
      });
      apply(payload as Payload);
      setNotice("Store profile saved. Your public page is updated.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the store.");
    } finally { setSaving(""); }
  }

  async function upload(kind: "logo" | "banner", file: File | undefined) {
    if (!file) return;
    setSaving(kind); setError("");
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Could not read that image."));
        reader.readAsDataURL(file);
      });
      const payload = await request("/api/seller/store/media", "POST", { kind, contentType: file.type, dataBase64 });
      setForm((current) => ({ ...current, [kind === "logo" ? "logoUrl" : "bannerUrl"]: payload.url }));
      setNotice(`${kind === "logo" ? "Logo" : "Banner"} uploaded. Save the profile to publish it.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed. Use an https image URL instead.");
    } finally { setSaving(""); }
  }

  async function savePolicies() {
    setSaving("policies"); setError(""); setNotice("");
    try {
      const entries = Object.entries(policies).filter(([, value]) => value.content.trim());
      if (!entries.length) throw new Error("Write at least one policy before saving.");
      const response = await request("/api/seller/store/policies", "PUT", {
        policies: entries.map(([type, value]) => ({ type, content: value.content, isActive: value.isActive })),
      });
      setPolicies(emptyPolicies(Array.isArray(response) ? response : []));
      setNotice("Store policies saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save policies.");
    } finally { setSaving(""); }
  }

  async function submitVerification() {
    setSaving("verification"); setError(""); setNotice("");
    try {
      const payload = await request("/api/seller/store/verification", "POST", {
        ...verificationForm,
        documentUrl: verificationForm.documentUrl || null,
        note: verificationForm.note || null,
      });
      setNotice(payload.message);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not submit verification.");
    } finally { setSaving(""); }
  }

  async function createCollection() {
    setSaving("collection"); setError(""); setNotice("");
    try {
      const payload = await request("/api/seller/store/collections", "POST", {
        title: collectionForm.title,
        description: collectionForm.description || null,
        productIds: collectionForm.productIds,
      });
      setCollections(Array.isArray(payload) ? payload : []);
      setCollectionForm({ title: "", description: "", productIds: [] });
      setNotice("Collection created.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the collection.");
    } finally { setSaving(""); }
  }

  async function deleteCollection(id: string) {
    if (!(await confirmAction({ title: "Delete this collection?", message: "Products stay in your store.", confirmLabel: "Delete collection", danger: true }))) return;
    try {
      await request(`/api/seller/store/collections/${id}`, "DELETE");
      setCollections((current) => current.filter((collection) => collection.id !== id));
      setNotice("Collection deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete the collection.");
    }
  }

  async function toggleCollection(collection: Collection) {
    try {
      const payload = await request(`/api/seller/store/collections/${collection.id}`, "PATCH", {
        title: collection.title,
        description: collection.description,
        isActive: !collection.isActive,
        sortOrder: collection.sortOrder,
      });
      setCollections(Array.isArray(payload) ? payload : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the collection.");
    }
  }

  async function saveAnnouncement() {
    setSaving("announcement"); setError(""); setNotice("");
    try {
      const body = {
        title: announcementForm.title,
        body: announcementForm.body,
        status: announcementForm.status,
        expiresAt: announcementForm.expiresAt ? new Date(announcementForm.expiresAt).toISOString() : null,
      };
      if (announcementForm.id) {
        await request(`/api/seller/store/announcements/${announcementForm.id}`, "PATCH", body);
      } else {
        await request("/api/seller/store/announcements", "POST", body);
      }
      const response = await request("/api/seller/store/announcements", "GET");
      setAnnouncements(Array.isArray(response) ? response : []);
      setAnnouncementForm({ id: "", title: "", body: "", status: "PUBLISHED", expiresAt: "" });
      setNotice(announcementForm.id ? "Announcement updated." : "Announcement published.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the announcement.");
    } finally { setSaving(""); }
  }

  async function deleteAnnouncement(id: string) {
    if (!(await confirmAction({ title: "Delete this announcement?", confirmLabel: "Delete announcement", danger: true }))) return;
    try {
      await request(`/api/seller/store/announcements/${id}`, "DELETE");
      setAnnouncements((current) => current.filter((row) => row.id !== id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete the announcement.");
    }
  }

  async function reply(reviewId: string) {
    setSaving(`reply-${reviewId}`); setError("");
    try {
      const body = replies[reviewId]?.trim();
      if (!body) throw new Error("Write a reply first.");
      await request(`/api/seller/store/reviews/${reviewId}/reply`, "POST", { body });
      const response = await request("/api/seller/store/reviews", "GET");
      setReviews(response.reviews ?? []);
      setReplies((current) => ({ ...current, [reviewId]: "" }));
      setNotice("Reply published.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not publish the reply.");
    } finally { setSaving(""); }
  }

  async function removeReply(reviewId: string) {
    try {
      await request(`/api/seller/store/reviews/${reviewId}/reply`, "DELETE");
      const response = await request("/api/seller/store/reviews", "GET");
      setReviews(response.reviews ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove the reply.");
    }
  }

  if (loading) {
    return <div className="grid min-h-[60vh] place-items-center text-sm text-[#7b7089]"><LoaderCircle className="animate-spin" /> Loading your store…</div>;
  }
  if (!data) {
    return <div className="rounded-2xl border border-[#f3d2dc] bg-[#fff7f9] p-6 text-sm text-[#a32849]">{error || "Your store could not be loaded."}</div>;
  }

  const store = data.store;
  const publicUrl = `/stores/${encodeURIComponent(store.storeSlug)}`;

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-3xl border border-[#eeeaf3] bg-white">
        <div className="h-28 bg-[linear-gradient(120deg,#2d1b45_0%,#6d3bd4_55%,#d946ef_100%)]" style={store.bannerUrl ? { backgroundImage: `url(${store.bannerUrl})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined} />
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pb-5 sm:px-7">
          <div className="-mt-8 flex items-end gap-4">
            <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-3xl border-4 border-white bg-[#f5f0fb] text-2xl font-black text-brand-700 shadow-sm">
              {store.logoUrl ? <img src={store.logoUrl} alt="" className="h-full w-full object-cover" /> : store.storeName.slice(0, 1).toUpperCase()}
            </span>
            <div className="pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold text-[#271b3b]">{store.storeName}</h1>
                {store.verifiedAt ? <span className="inline-flex items-center gap-1 rounded-full bg-[#e9f8f1] px-2 py-0.5 text-[10px] font-bold text-[#067a55]"><BadgeCheck size={12} /> Verified</span> : null}
                {store.featured ? <span className="rounded-full bg-[#fff3d6] px-2 py-0.5 text-[10px] font-bold text-[#946200]">Featured</span> : null}
                <span className="rounded-full bg-[#f4f1f8] px-2 py-0.5 text-[10px] font-bold text-[#6d5d7f]">{prettyStatus(store.status)}</span>
              </div>
              <p className="mt-1 text-xs text-[#8e829e]">/stores/{store.storeSlug} · {store.businessCategory || "Store"} · Joined {formatDate(store.joinedAt, { month: "long", year: "numeric" })}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={publicUrl} target="_blank" className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dcf0] px-3 py-2 text-xs font-bold text-[#5b4675]">View public store <ExternalLink size={13} /></Link>
            <button type="button" onClick={() => void saveProfile()} disabled={saving === "profile"} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">
              {saving === "profile" ? <LoaderCircle size={13} className="animate-spin" /> : <Save size={13} />} Save changes
            </button>
          </div>
        </div>
        <div className="border-t border-[#f2eef7] px-5 py-4 sm:px-7">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <p className="font-semibold text-[#5d4a72]">Profile completion <span className="text-brand-700">{data.completion.percent}%</span></p>
            <p className="text-[11px] text-[#94889f]">{missing.length ? `Next: ${missing.slice(0, 3).join(", ")}` : "Your storefront is complete."}</p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#f1ecf7]"><div className="h-full rounded-full bg-brand-600" style={{ width: `${data.completion.percent}%` }} /></div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            {[
              [data.stats.approvedProducts, "Live products"],
              [data.stats.followers, "Followers"],
              [data.stats.reviews, "Reviews"],
              [formatTaka(data.stats.deliveredRevenuePaisa), "Delivered sales"],
            ].map(([value, label]) => (
              <div key={String(label)} className="rounded-xl bg-[#faf8fd] px-2 py-2">
                <p className="text-sm font-extrabold text-[#2d2140]">{value}</p>
                <p className="text-[10px] text-[#93879f]">{label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {error ? <div className="flex items-start gap-2 rounded-xl border border-[#f3d2dc] bg-[#fff7f9] px-4 py-3 text-xs text-[#a32849]"><CircleAlert size={15} className="mt-0.5 shrink-0" /> {error}</div> : null}
      {notice ? <div className="rounded-xl border border-[#ccefe2] bg-[#f1fbf7] px-4 py-3 text-xs font-semibold text-[#08765a]">{notice}</div> : null}

      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-[#eeeaf3] bg-white p-1.5">
        {TABS.map(([key, label, Icon]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${tab === key ? "bg-[#2d2140] text-white" : "text-[#756786] hover:bg-[#f7f4fb]"}`}>
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {tab === "profile" ? (
        <section className="grid gap-4 lg:grid-cols-[1.15fr_.85fr]">
          <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
            <h2 className="text-sm font-extrabold text-[#2d2140]">Identity & branding</h2>
            <p className="mt-1 text-[11px] text-[#93879f]">Verified badges and platform trust marks are controlled by ANAN only.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-[11px] font-bold text-[#5f5071]">Store name<input value={form.storeName} onChange={(event) => setForm({ ...form, storeName: event.target.value })} className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <label className="text-[11px] font-bold text-[#5f5071]">Store URL<span className="font-normal text-[#a89bb5]"> /stores/</span><input value={form.storeSlug} onChange={(event) => setForm({ ...form, storeSlug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <label className="text-[11px] font-bold text-[#5f5071] sm:col-span-2">Tagline<input value={form.tagline} maxLength={120} onChange={(event) => setForm({ ...form, tagline: event.target.value })} placeholder="One line that explains your store" className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <label className="text-[11px] font-bold text-[#5f5071] sm:col-span-2">Description<textarea value={form.description} rows={4} maxLength={3000} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <label className="text-[11px] font-bold text-[#5f5071]">Business category<input value={form.businessCategory} onChange={(event) => setForm({ ...form, businessCategory: event.target.value })} placeholder="e.g. AI & digital services" className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <label className="text-[11px] font-bold text-[#5f5071]">Accent colour<span className="ml-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: form.themeColor }} /><input type="color" value={form.themeColor} onChange={(event) => setForm({ ...form, themeColor: event.target.value })} className="mt-1 h-10 w-full rounded-xl border border-[#e5dff0] bg-white px-2" /></label>
              <label className="text-[11px] font-bold text-[#5f5071]">Contact email<input type="email" value={form.contactEmail} onChange={(event) => setForm({ ...form, contactEmail: event.target.value })} className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <label className="text-[11px] font-bold text-[#5f5071]">Contact phone<input value={form.contactPhone} onChange={(event) => setForm({ ...form, contactPhone: event.target.value })} className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <label className="text-[11px] font-bold text-[#5f5071] sm:col-span-2">Business address<input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} className="mt-1 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-sm font-normal outline-none focus:border-brand-500" /></label>
              <div className="sm:col-span-2">
                <p className="text-[11px] font-bold text-[#5f5071]">Store location<span className="ml-1 font-normal text-[#a89bb5]">pick division, district, upazila and post office</span></p>
                <div className="mt-2 rounded-xl border border-[#eeeaf3] bg-[#fbfafc] p-3">
                  <BangladeshAddressPicker
                    value={form}
                    onChange={(patch: GeoPatch) => setForm((current) => ({
                      ...current,
                      ...(patch.division !== undefined ? { division: patch.division } : {}),
                      ...(patch.district !== undefined ? { district: patch.district } : {}),
                      ...(patch.upazila !== undefined ? { upazila: patch.upazila } : {}),
                      ...(patch.postalCode !== undefined ? { postalCode: patch.postalCode } : {}),
                      ...(patch.divisionId !== undefined ? { divisionId: patch.divisionId } : {}),
                      ...(patch.districtId !== undefined ? { districtId: patch.districtId } : {}),
                      ...(patch.upazilaId !== undefined ? { upazilaId: patch.upazilaId } : {}),
                      ...(patch.postcodeId !== undefined ? { postcodeId: patch.postcodeId } : {}),
                    }))}
                  />
                </div>
              </div>
              <label className="text-[11px] font-bold text-[#5f5071]">Product layout<select value={form.productLayout} onChange={(event) => setForm({ ...form, productLayout: event.target.value })} className="mt-1 w-full rounded-xl border border-[#e5dff0] bg-white px-3 py-2 text-sm font-normal"><option value="GRID">Grid</option><option value="LIST">List</option></select></label>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
              <h2 className="text-sm font-extrabold text-[#2d2140]">Store images</h2>
              <div className="mt-3 flex items-center gap-3">
                <span className="grid h-16 w-16 place-items-center overflow-hidden rounded-2xl border border-[#eee6f5] bg-[#faf7fe]">{form.logoUrl ? <img src={form.logoUrl} alt="Store logo" className="h-full w-full object-cover" /> : <ImagePlus size={20} className="text-[#a99ab9]" />}</span>
                <div className="min-w-0 flex-1">
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#f5f0fb] px-3 py-1.5 text-[11px] font-bold text-[#5b3d85]"><ImagePlus size={13} /> Upload logo<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="hidden" onChange={(event) => void upload("logo", event.target.files?.[0])} /></label>
                  <p className="mt-1 text-[10px] text-[#9c90a8]">Square, up to 5 MB.</p>
                </div>
              </div>
              <div className="mt-4">
                <span className="grid h-24 w-full place-items-center overflow-hidden rounded-2xl border border-[#eee6f5] bg-[#faf7fe]">{form.bannerUrl ? <img src={form.bannerUrl} alt="Store banner" className="h-full w-full object-cover" /> : <ImagePlus size={20} className="text-[#a99ab9]" />}</span>
                <label className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#f5f0fb] px-3 py-1.5 text-[11px] font-bold text-[#5b3d85]"><ImagePlus size={13} /> Upload banner<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="hidden" onChange={(event) => void upload("banner", event.target.files?.[0])} /></label>
              </div>
              <p className="mt-2 text-[10px] text-[#9c90a8]">Image uploads need local media storage; otherwise paste a public https URL below.</p>
              <input value={form.logoUrl} onChange={(event) => setForm({ ...form, logoUrl: event.target.value })} placeholder="Logo URL" className="mt-2 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
              <input value={form.bannerUrl} onChange={(event) => setForm({ ...form, bannerUrl: event.target.value })} placeholder="Banner URL" className="mt-2 w-full rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
            </div>

            <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
              <h2 className="text-sm font-extrabold text-[#2d2140]">Social & storefront sections</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {Object.keys(form.socialLinks).map((key) => (
                  <input key={key} value={form.socialLinks[key as keyof typeof form.socialLinks]} onChange={(event) => setForm({ ...form, socialLinks: { ...form.socialLinks, [key]: event.target.value } })} placeholder={`${key} URL`} className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {Object.entries(SECTION_LABELS).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 rounded-lg bg-[#faf8fd] px-2.5 py-2 text-[11px] font-semibold text-[#5d4f6e]">
                    <input type="checkbox" checked={form.sections.includes(key)} onChange={(event) => setForm({ ...form, sections: event.target.checked ? [...form.sections, key] : form.sections.filter((section) => section !== key) })} />
                    {label}
                  </label>
                ))}
              </div>
              <label className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#eee6f5] px-3 py-2 text-xs font-bold text-[#4f3c66]">
                Store is published
                <input type="checkbox" checked={form.isPublished} onChange={(event) => setForm({ ...form, isPublished: event.target.checked })} />
              </label>
              {data.slugHistory.length ? (
                <p className="mt-3 text-[10px] text-[#9c90a8]">Old URLs redirect: {data.slugHistory.map((row) => row.oldSlug).join(", ")}</p>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {tab === "policies" ? (
        <section className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#2d2140]">Store policies</h2>
              <p className="mt-1 text-[11px] text-[#93879f]">ANAN marketplace policy always overrides a seller policy.</p>
            </div>
            <button type="button" onClick={() => void savePolicies()} disabled={saving === "policies"} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">{saving === "policies" ? <LoaderCircle size={13} className="animate-spin" /> : <Save size={13} />} Save policies</button>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {Object.entries(POLICY_LABELS).map(([type, label]) => (
              <div key={type} className="rounded-xl border border-[#f0ebf6] p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#4f3c66]">{label}</p>
                  <label className="flex items-center gap-1 text-[10px] text-[#8c7d9c]"><input type="checkbox" checked={policies[type]?.isActive ?? true} onChange={(event) => setPolicies({ ...policies, [type]: { ...policies[type], isActive: event.target.checked } })} /> Visible</label>
                </div>
                <textarea rows={4} value={policies[type]?.content ?? ""} onChange={(event) => setPolicies({ ...policies, [type]: { content: event.target.value, isActive: policies[type]?.isActive ?? true } })} placeholder={`Write your ${label.toLowerCase()}…`} className="mt-2 w-full rounded-lg border border-[#e9e2f1] px-2.5 py-2 text-xs outline-none focus:border-brand-500" />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "verification" ? (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
            <h2 className="text-sm font-extrabold text-[#2d2140]">Store verification</h2>
            <p className="mt-1 text-[11px] text-[#93879f]">The Verified badge is granted only after Admin review. It cannot be edited here.</p>
            {data.verification ? (
              <div className="mt-4 rounded-xl border border-[#f0ebf6] bg-[#faf8fd] p-3 text-xs">
                <p className="font-bold text-[#4f3c66]">{prettyStatus(data.verification.status)} · submitted {formatDate(data.verification.submittedAt)}</p>
                <p className="mt-1 text-[#8c7d9c]">{data.verification.businessName} · {data.verification.businessType}</p>
                {data.verification.decisionNote ? <p className="mt-2 rounded-lg bg-white px-2 py-1.5 text-[#a32849]">{data.verification.decisionNote}</p> : null}
              </div>
            ) : null}
            {data.verification?.status === "PENDING" ? (
              <p className="mt-4 rounded-xl bg-[#fff8e7] px-3 py-2 text-xs text-[#946200]">Your request is in the Admin queue.</p>
            ) : (
              <div className="mt-4 grid gap-2">
                <input value={verificationForm.businessName} onChange={(event) => setVerificationForm({ ...verificationForm, businessName: event.target.value })} placeholder="Legal / business name" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
                <input value={verificationForm.businessType} onChange={(event) => setVerificationForm({ ...verificationForm, businessType: event.target.value })} placeholder="Business type (sole trader, company…)" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
                <input value={verificationForm.documentUrl} onChange={(event) => setVerificationForm({ ...verificationForm, documentUrl: event.target.value })} placeholder="Document URL (trade licence, NID…)" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
                <textarea rows={2} value={verificationForm.note} onChange={(event) => setVerificationForm({ ...verificationForm, note: event.target.value })} placeholder="Anything the reviewer should know" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
                <button type="button" onClick={() => void submitVerification()} disabled={saving === "verification"} className="inline-flex w-fit items-center gap-1.5 rounded-xl bg-[#2d2140] px-4 py-2 text-xs font-bold text-white disabled:opacity-60">{saving === "verification" ? <LoaderCircle size={13} className="animate-spin" /> : <BadgeCheck size={13} />} Submit for verification</button>
              </div>
            )}
          </div>
          <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
            <h2 className="text-sm font-extrabold text-[#2d2140]">Verification history</h2>
            {data.verificationHistory.length ? (
              <ul className="mt-3 divide-y divide-[#f2edf7]">
                {data.verificationHistory.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                    <span className="text-[#5d4f6e]">{formatDate(row.submittedAt)} · {row.businessName}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.status === "APPROVED" ? "bg-[#e9f8f1] text-[#067a55]" : row.status === "REJECTED" ? "bg-[#fff0f4] text-[#c21e45]" : "bg-[#fff8e7] text-[#946200]"}`}>{prettyStatus(row.status)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-xs text-[#93879f]">No verification requests yet.</p>}
            {store.verifiedAt ? <p className="mt-3 rounded-xl bg-[#f1fbf7] px-3 py-2 text-xs text-[#08765a]">Verified since {formatDate(store.verifiedAt)}.</p> : null}
          </div>
        </section>
      ) : null}

      {tab === "collections" ? (
        <section className="grid gap-4 lg:grid-cols-[.9fr_1.1fr]">
          <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
            <h2 className="text-sm font-extrabold text-[#2d2140]">New collection</h2>
            <div className="mt-3 grid gap-2">
              <input value={collectionForm.title} onChange={(event) => setCollectionForm({ ...collectionForm, title: event.target.value })} placeholder="Collection title" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
              <textarea rows={2} value={collectionForm.description} onChange={(event) => setCollectionForm({ ...collectionForm, description: event.target.value })} placeholder="Short description" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#9c90a8]">Pick up to 24 products</p>
              <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-[#f0ebf6] p-2">
                {products.length ? products.map((product) => (
                  <label key={product.id} className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-[11px] text-[#5d4f6e] hover:bg-[#faf8fd]">
                    <input type="checkbox" checked={collectionForm.productIds.includes(product.id)} onChange={(event) => setCollectionForm({ ...collectionForm, productIds: event.target.checked ? [...collectionForm.productIds, product.id].slice(0, 24) : collectionForm.productIds.filter((id) => id !== product.id) })} />
                    <span className="min-w-0 flex-1 truncate">{product.nameEn}</span>
                    <span className="text-[10px] text-[#a89bb5]">{prettyStatus(product.status)}</span>
                  </label>
                )) : <p className="p-2 text-[11px] text-[#9c90a8]">No products yet.</p>}
              </div>
              <button type="button" onClick={() => void createCollection()} disabled={saving === "collection" || !collectionForm.title.trim()} className="inline-flex w-fit items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving === "collection" ? <LoaderCircle size={13} className="animate-spin" /> : <Plus size={13} />} Create collection</button>
            </div>
          </div>
          <div className="space-y-3">
            {collections.length ? collections.map((collection) => (
              <div key={collection.id} className="rounded-2xl border border-[#eeeaf3] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-[#2d2140]">{collection.title}</p>
                    <p className="text-[10px] text-[#9c90a8]">{collection.items.length} products · {collection.isActive ? "Visible" : "Hidden"}</p>
                  </div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => void toggleCollection(collection)} className="rounded-lg border border-[#e9e2f1] px-2 py-1 text-[10px] font-bold text-[#5d4f6e]">{collection.isActive ? "Hide" : "Show"}</button>
                    <button type="button" onClick={() => void deleteCollection(collection.id)} className="rounded-lg border border-[#f3d2dc] p-1 text-[#c21e45]"><Trash2 size={12} /></button>
                  </div>
                </div>
                <div className="mt-3 flex gap-2 overflow-x-auto">
                  {collection.items.slice(0, 6).map((item) => (
                    <span key={item.id} className="w-16 shrink-0">
                      <span className="block h-16 w-16 overflow-hidden rounded-lg bg-[#f7f4fb]">{item.product.imageUrl ? <img src={item.product.imageUrl} alt="" className="h-full w-full object-cover" /> : <Package size={16} className="m-auto mt-5 text-[#b7aac5]" />}</span>
                      <span className="mt-1 block truncate text-[9px] text-[#7b7089]">{item.product.nameEn}</span>
                    </span>
                  ))}
                </div>
              </div>
            )) : <div className="rounded-2xl border border-dashed border-[#e2d9ee] bg-white p-8 text-center text-xs text-[#93879f]">No collections yet. Group products into a curated shelf.</div>}
          </div>
        </section>
      ) : null}

      {tab === "announcements" ? (
        <section className="grid gap-4 lg:grid-cols-[.9fr_1.1fr]">
          <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
            <h2 className="text-sm font-extrabold text-[#2d2140]">{announcementForm.id ? "Edit announcement" : "New announcement"}</h2>
            <div className="mt-3 grid gap-2">
              <input value={announcementForm.title} onChange={(event) => setAnnouncementForm({ ...announcementForm, title: event.target.value })} placeholder="Title" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
              <textarea rows={4} value={announcementForm.body} onChange={(event) => setAnnouncementForm({ ...announcementForm, body: event.target.value })} placeholder="What should followers know?" className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
              <div className="grid grid-cols-2 gap-2">
                <select value={announcementForm.status} onChange={(event) => setAnnouncementForm({ ...announcementForm, status: event.target.value })} className="rounded-xl border border-[#e5dff0] bg-white px-3 py-2 text-xs"><option value="PUBLISHED">Published</option><option value="DRAFT">Draft</option><option value="ARCHIVED">Archived</option></select>
                <input type="date" value={announcementForm.expiresAt} onChange={(event) => setAnnouncementForm({ ...announcementForm, expiresAt: event.target.value })} className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs" />
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => void saveAnnouncement()} disabled={saving === "announcement" || !announcementForm.title.trim() || !announcementForm.body.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving === "announcement" ? <LoaderCircle size={13} className="animate-spin" /> : <Save size={13} />} {announcementForm.id ? "Update" : "Publish"}</button>
                {announcementForm.id ? <button type="button" onClick={() => setAnnouncementForm({ id: "", title: "", body: "", status: "PUBLISHED", expiresAt: "" })} className="rounded-xl border border-[#e5dff0] px-3 py-2 text-xs font-bold text-[#5d4f6e]">Cancel</button> : null}
              </div>
            </div>
          </div>
          <div className="space-y-3">
            {announcements.length ? announcements.map((announcement) => (
              <div key={announcement.id} className="rounded-2xl border border-[#eeeaf3] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-[#2d2140]">{announcement.title}</p>
                    <p className="text-[10px] text-[#9c90a8]">{prettyStatus(announcement.status)} · {formatDate(announcement.createdAt)}</p>
                  </div>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => setAnnouncementForm({ id: announcement.id, title: announcement.title, body: announcement.body, status: announcement.status, expiresAt: announcement.expiresAt ? announcement.expiresAt.slice(0, 10) : "" })} className="rounded-lg border border-[#e9e2f1] p-1.5 text-[#5d4f6e]"><Pencil size={12} /></button>
                    <button type="button" onClick={() => void deleteAnnouncement(announcement.id)} className="rounded-lg border border-[#f3d2dc] p-1.5 text-[#c21e45]"><Trash2 size={12} /></button>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line text-xs leading-5 text-[#7b7089]">{announcement.body}</p>
              </div>
            )) : <div className="rounded-2xl border border-dashed border-[#e2d9ee] bg-white p-8 text-center text-xs text-[#93879f]">No announcements yet.</div>}
          </div>
        </section>
      ) : null}

      {tab === "reviews" ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#eeeaf3] bg-white px-5 py-4">
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#2d2140]"><Star size={16} className="text-[#f5a623]" /> {store.rating.average || "—"} <span className="text-xs font-normal text-[#93879f]">from {store.rating.count} verified reviews</span></div>
            <p className="text-[10px] text-[#9c90a8]">Only real purchases can review. Ratings cannot be edited by sellers.</p>
          </div>
          {reviews.length ? reviews.map((review) => (
            <article key={review.id} className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[#4f3c66]">{review.customerName} · <span className="text-[#f5a623]">{"★".repeat(review.rating)}<span className="text-[#e8e1f0]">{"★".repeat(5 - review.rating)}</span></span></p>
                  <p className="mt-1 text-[10px] text-[#9c90a8]">{formatDate(review.createdAt)} · {review.product.nameEn}</p>
                </div>
                <span className="rounded-full bg-[#f1fbf7] px-2 py-0.5 text-[10px] font-bold text-[#08765a]">Verified purchase</span>
              </div>
              {review.title ? <p className="mt-3 text-sm font-bold text-[#2d2140]">{review.title}</p> : null}
              {review.body ? <p className="mt-1 text-xs leading-5 text-[#7b7089]">{review.body}</p> : null}
              {review.reply ? (
                <div className="mt-3 rounded-xl bg-[#faf8fd] p-3">
                  <p className="text-[10px] font-bold text-[#5d3d85]">Your reply · {formatDate(review.reply.createdAt)}</p>
                  <p className="mt-1 text-xs text-[#6f617f]">{review.reply.body}</p>
                  <button type="button" onClick={() => void removeReply(review.id)} className="mt-2 text-[10px] font-bold text-[#c21e45]">Remove reply</button>
                </div>
              ) : (
                <div className="mt-3 flex gap-2">
                  <input value={replies[review.id] ?? ""} onChange={(event) => setReplies({ ...replies, [review.id]: event.target.value })} placeholder="Reply publicly as the store…" className="min-w-0 flex-1 rounded-xl border border-[#e5dff0] px-3 py-2 text-xs outline-none" />
                  <button type="button" onClick={() => void reply(review.id)} disabled={saving === `reply-${review.id}`} className="rounded-xl bg-[#2d2140] px-3 py-2 text-xs font-bold text-white disabled:opacity-60">Reply</button>
                </div>
              )}
            </article>
          )) : <div className="rounded-2xl border border-dashed border-[#e2d9ee] bg-white p-8 text-center text-xs text-[#93879f]">Reviews appear after customers receive their orders.</div>}
        </section>
      ) : null}

      {tab === "analytics" ? (
        analytics ? (
          <section className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Orders (30d)", analytics.orders],
                ["Delivered", analytics.deliveredOrders],
                ["Delivered sales", formatTaka(analytics.deliveredRevenuePaisa)],
                ["Avg. order", formatTaka(analytics.averageDeliveredOrderPaisa)],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl border border-[#eeeaf3] bg-white p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-[#9c90a8]">{label}</p><p className="mt-1 text-lg font-extrabold text-[#2d2140]">{value}</p></div>
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
                <h2 className="text-sm font-extrabold text-[#2d2140]">Last 14 days</h2>
                <div className="mt-4 flex h-32 items-end gap-1">
                  {analytics.daily.map((day) => {
                    const max = Math.max(...analytics.daily.map((row) => Number(row.revenuePaisa)), 1);
                    return <div key={day.date} className="flex-1 rounded-t bg-brand-500/80" style={{ height: `${Math.max(4, (Number(day.revenuePaisa) / max) * 100)}%` }} title={`${day.date}: ${formatTaka(day.revenuePaisa)}`} />;
                  })}
                </div>
                <p className="mt-2 text-[10px] text-[#9c90a8]">Delivered revenue, by day. Product view tracking is not enabled yet.</p>
              </div>
              <div className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
                <h2 className="text-sm font-extrabold text-[#2d2140]">Best sellers</h2>
                {analytics.topProducts.length ? (
                  <ul className="mt-3 divide-y divide-[#f2edf7]">
                    {analytics.topProducts.map((product) => (
                      <li key={product.productId} className="flex items-center justify-between gap-3 py-2.5 text-xs"><span className="min-w-0 truncate text-[#5d4f6e]">{product.name}</span><span className="shrink-0 font-bold text-[#2d2140]">{product.quantity} sold</span></li>
                    ))}
                  </ul>
                ) : <p className="mt-3 text-xs text-[#93879f]">No sales in the last 30 days.</p>}
                <div className="mt-4 flex flex-wrap gap-2 text-[10px]">
                  {Object.entries(analytics.statuses).map(([status, count]) => <span key={status} className="rounded-full bg-[#f7f4fb] px-2 py-1 font-semibold text-[#6f617f]">{prettyStatus(status)}: {count}</span>)}
                </div>
              </div>
            </div>
          </section>
        ) : <div className="grid min-h-40 place-items-center text-sm text-[#93879f]"><LoaderCircle className="animate-spin" /></div>
      ) : null}

      {tab === "followers" ? (
        <section className="rounded-2xl border border-[#eeeaf3] bg-white p-5">
          <h2 className="text-sm font-extrabold text-[#2d2140]">{followers?.count ?? store.followerCount} followers</h2>
          <p className="mt-1 text-[11px] text-[#93879f]">Customers who opted in to your store updates. Notification frequency is controlled by the customer.</p>
          {followers?.followers.length ? (
            <ul className="mt-3 divide-y divide-[#f2edf7]">
              {followers.followers.map((follower) => (
                <li key={follower.id} className="flex items-center justify-between gap-3 py-2.5 text-xs"><span className="text-[#5d4f6e]">{follower.name}</span><span className="text-[10px] text-[#9c90a8]">Followed {formatDate(follower.followedAt)}</span></li>
              ))}
            </ul>
          ) : <p className="mt-3 text-xs text-[#93879f]">{followers ? "No followers yet." : "Loading followers…"}</p>}
        </section>
      ) : null}

      <div className="flex flex-wrap gap-2 rounded-2xl border border-[#eeeaf3] bg-white p-4 text-xs">
        <Link href="/seller/products" className="inline-flex items-center gap-1.5 rounded-xl bg-[#f7f4fb] px-3 py-2 font-bold text-[#5d4f6e]"><Package size={14} /> Manage products <ChevronRight size={13} /></Link>
        <Link href={publicUrl} target="_blank" className="inline-flex items-center gap-1.5 rounded-xl bg-[#f7f4fb] px-3 py-2 font-bold text-[#5d4f6e]"><ExternalLink size={14} /> Open storefront</Link>
      </div>
    </div>
  );
}
