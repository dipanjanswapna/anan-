/**
 * CMS workflow end-to-end check: Admin content create → submit → approve →
 * publish for a page and a hero slide, plus the public home payload.
 *
 * Requires: API on http://127.0.0.1:4000 (development demo login enabled) and a
 * migrated + seeded local PostgreSQL. Run with
 * `node apps/api/test/cms-workflow.e2e.mjs`.
 *
 * Regression focus: `20261201140000_schema_drift_alignment` renamed
 * `approvedByUserId` to `approvedById` on six CMS tables while `CmsHeroSlide`
 * kept the old name, so these transitions exercise both column spellings.
 */
const API = "http://127.0.0.1:4000/api/v1";
let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) { pass += 1; console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`); }
  else { fail += 1; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
};
const okStatus = (status) => status === 200 || status === 201;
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

const admin = (await req("/auth/demo", { method: "POST", body: { role: "ADMIN" } })).payload.sessionToken;
check("demo admin session", Boolean(admin));

const stamp = Date.now().toString(36);
const page = await req("/cms/admin/content/pages", {
  method: "POST",
  token: admin,
  body: { titleEn: `Drift check ${stamp}`, slug: `drift-check-${stamp}`, contentEn: "Approval column regression check." },
});
check("admin creates a CMS page", okStatus(page.status), `status ${page.status}`);
const pageId = page.payload?.id ?? page.payload?.page?.id;

if (pageId) {
  const submit = await req(`/cms/admin/content/pages/${pageId}/submit`, { method: "POST", token: admin, body: {} });
  const approve = await req(`/cms/admin/content/pages/${pageId}/approve`, { method: "POST", token: admin, body: {} });
  const publish = await req(`/cms/admin/content/pages/${pageId}/publish`, { method: "POST", token: admin, body: {} });
  check("submit moves a page to REVIEW", okStatus(submit.status) && submit.payload?.status === "REVIEW", `status ${submit.status} ${submit.payload?.status ?? ""}`);
  check("approve writes the approver on a renamed table", okStatus(approve.status) && approve.payload?.status === "APPROVED", `status ${approve.status} ${approve.payload?.status ?? ""}`);
  check("publish writes the approver and publishedAt", okStatus(publish.status) && publish.payload?.status === "PUBLISHED" && Boolean(publish.payload?.publishedAt), `status ${publish.status} ${publish.payload?.status ?? ""}`);
}

const slide = await req("/cms/admin/content/hero", {
  method: "POST",
  token: admin,
  body: { title: `Hero check ${stamp}`, desktopImageUrl: "/media/hero-check.jpg" },
});
check("admin creates a hero slide", okStatus(slide.status), `status ${slide.status}`);
const slideId = slide.payload?.id ?? slide.payload?.slide?.id;
const slideApprove = slideId
  ? await req(`/cms/admin/content/hero/${slideId}/approve`, { method: "POST", token: admin, body: {} })
  : { status: 0, payload: null };
check("hero approve uses its own approvedByUserId column", okStatus(slideApprove.status) && slideApprove.payload?.status === "APPROVED", `status ${slideApprove.status} ${slideApprove.payload?.status ?? ""}`);

const home = await req("/cms/public/home");
check("public home still renders hero slides", home.status === 200 && Array.isArray(home.payload?.heroSlides));

console.log(JSON.stringify({ pageId, slideId }));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
