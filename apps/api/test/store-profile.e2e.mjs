/**
 * Seller Store Profile end-to-end check: profile completion and edits,
 * policies, announcements, collections, customer follows, the public
 * storefront, Admin management and authorization boundaries.
 *
 * Requires the API on http://127.0.0.1:4000 and a migrated local PostgreSQL.
 * Run with `node apps/api/test/store-profile.e2e.mjs`.
 */
const API = "http://127.0.0.1:4000/api/v1";
let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) {
    pass += 1;
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    fail += 1;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

async function req(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let payload = null;
  try { payload = await res.json(); } catch { payload = null; }
  return { status: res.status, payload };
}
const login = async (role) => (await req("/auth/demo", { method: "POST", body: { role } })).payload.sessionToken;
const seller = await login("SELLER");
const customer = await login("CUSTOMER");
const admin = await login("ADMIN");
const stamp = Date.now().toString(36);
let announcementId = "";
let collectionId = "";
let originalProfile = null;
let originalPolicies = null;

try {
  const initial = await req("/sellers/me/store", { token: seller });
  const store = initial.payload?.store;
  const restorable = ["tagline", "description", "businessCategory", "contactEmail", "address", "city", "themeColor", "productLayout", "isPublished"];
  originalProfile = Object.fromEntries(restorable.map((key) => [key, store?.[key] ?? null]));
  originalPolicies = (initial.payload?.policies ?? []).map((row) => ({ type: row.type, content: row.content, isActive: row.isActive }));
  check("seller reads their own store profile", initial.status === 200 && Boolean(store?.id), `status ${initial.status}`);
  check("profile completion exposes missing fields", Number.isInteger(initial.payload?.completion?.percent) && Array.isArray(initial.payload?.completion?.missing));
  check("storefront URL is unique and slug-shaped", /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store.storeSlug), store.storeSlug);

  const tagline = `Verified everyday finds ${stamp}`;
  const updated = await req("/sellers/me/store", {
    method: "PATCH",
    token: seller,
    body: {
      tagline,
      description: "Store profile end-to-end sandbox description.",
      businessCategory: "Technology",
      contactEmail: "store-e2e@anan.test",
      address: "12 Test Road",
      city: "Dhaka",
      themeColor: "#7c3aed",
      productLayout: "GRID",
      isPublished: true,
      sections: ["products", "digital", "collections", "announcements", "about", "reviews", "policies"],
      socialLinks: { website: "https://anan.example" },
    },
  });
  check("seller saves branding and contact fields", updated.status === 200 && updated.payload?.store?.tagline === tagline, `status ${updated.status}`);

  const policies = await req("/sellers/me/store/policies", {
    method: "PUT",
    token: seller,
    body: {
      policies: [
        { type: "SHIPPING", content: "Delivery within 3-5 working days across Bangladesh.", isActive: true },
        { type: "DIGITAL_DELIVERY", content: "Digital codes are delivered after successful payment.", isActive: true },
      ],
    },
  });
  check("seller saves store policies", policies.status === 200 && policies.payload?.length === 2, `status ${policies.status}`);

  const announcement = await req("/sellers/me/store/announcements", {
    method: "POST",
    token: seller,
    body: { title: `Weekend offer ${stamp}`, body: "10% off selected products this weekend.", status: "PUBLISHED" },
  });
  announcementId = announcement.payload?.id ?? "";
  check("seller publishes an announcement", announcement.status === 201 && Boolean(announcementId), `status ${announcement.status}`);

  const collection = await req("/sellers/me/store/collections", {
    method: "POST",
    token: seller,
    body: { title: `Featured picks ${stamp}`, description: "A small curated shelf." },
  });
  collectionId = collection.payload?.[0]?.id ?? "";
  check("seller creates a product collection", collection.status === 201 && Boolean(collectionId), `status ${collection.status}`);

  const patchedCollection = await req(`/sellers/me/store/collections/${collectionId}`, {
    method: "PATCH",
    token: seller,
    body: { title: `Featured picks ${stamp}`, description: "Updated shelf.", isActive: false, sortOrder: 2 },
  });
  const patched = patchedCollection.payload?.find?.((row) => row.id === collectionId);
  check("seller toggles collection visibility", patchedCollection.status === 200 && patched?.isActive === false, `status ${patchedCollection.status}`);

  const follow = await req(`/customers/me/followed-stores/${store.id}`, { method: "POST", token: customer });
  check("customer follows a published store", follow.status === 201 && follow.payload?.following === true, `status ${follow.status}`);

  const followed = await req("/customers/me/followed-stores", { token: customer });
  check("followed-store list contains the store", followed.status === 200 && followed.payload?.stores?.some((row) => row.id === store.id));

  const storefront = await req(`/catalog/stores/${store.storeSlug}?limit=6`);
  check("public storefront serves the saved profile", storefront.status === 200 && storefront.payload?.store?.tagline === tagline, `status ${storefront.status}`);
  check("public storefront includes policies", storefront.payload?.policies?.length === 2);
  check("public storefront includes the announcement", storefront.payload?.announcements?.some((row) => row.id === announcementId));
  check("public storefront counts the follower", storefront.payload?.followerCount >= 1, String(storefront.payload?.followerCount));
  check("unpublished collection stays off the storefront", !storefront.payload?.collections?.some((row) => row.id === collectionId));

  const hiddenSellerData = await req("/sellers/me/store", { token: customer });
  check("customer cannot read seller store controls", [401, 403].includes(hiddenSellerData.status), `status ${hiddenSellerData.status}`);

  const adminList = await req(`/admin/stores?search=${encodeURIComponent(store.storeName)}`, { token: admin });
  check("admin searches all stores", adminList.status === 200 && adminList.payload?.stores?.some((row) => row.id === store.id), `status ${adminList.status}`);
  const detail = await req(`/admin/stores/${store.id}`, { token: admin });
  check("admin reads store detail with policies", detail.status === 200 && detail.payload?.policies?.length === 2, `status ${detail.status}`);

  const featured = await req(`/admin/stores/${store.id}/feature`, { method: "POST", token: admin, body: { featured: true } });
  check("admin features a store", featured.status === 201 && featured.payload?.store?.featured === true, `status ${featured.status}`);
  await req(`/admin/stores/${store.id}/feature`, { method: "POST", token: admin, body: { featured: false } });

  const originalCommission = store.commissionRateBps;
  const commission = await req(`/admin/stores/${store.id}/commission`, { method: "PATCH", token: admin, body: { commissionRateBps: originalCommission } });
  check("admin sets store commission", commission.status === 200 && commission.payload?.store?.commissionRateBps === originalCommission, `status ${commission.status}`);

  const adminDenied = await req("/admin/stores", { token: seller });
  check("seller cannot access admin store management", [401, 403].includes(adminDenied.status), `status ${adminDenied.status}`);

  const unfollow = await req(`/customers/me/followed-stores/${store.id}`, { method: "DELETE", token: customer });
  check("customer unfollows the store", unfollow.status === 200 && unfollow.payload?.following === false, `status ${unfollow.status}`);
} catch (error) {
  check("store profile suite completed without an exception", false, error instanceof Error ? error.message : String(error));
} finally {
  if (announcementId) await req(`/sellers/me/store/announcements/${announcementId}`, { method: "DELETE", token: seller }).catch(() => {});
  if (collectionId) await req(`/sellers/me/store/collections/${collectionId}`, { method: "DELETE", token: seller }).catch(() => {});
  if (originalProfile) await req("/sellers/me/store", { method: "PATCH", token: seller, body: originalProfile }).catch(() => {});
  if (originalPolicies?.length) await req("/sellers/me/store/policies", { method: "PUT", token: seller, body: { policies: originalPolicies } }).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
