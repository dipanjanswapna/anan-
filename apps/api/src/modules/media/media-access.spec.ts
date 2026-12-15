import {
  isPrivateMediaKey,
  localMediaCacheControl,
  localMediaRequestAllowed,
} from "./media-access";

/**
 * Signed URL expiry: an old URL must stop giving access.
 *
 * `GET /media/*` is the open local-media route. It served every file under the
 * media root with an immutable one-year browser cache, so a chat attachment or
 * a quarantined upload stayed readable forever by its URL, even after the
 * reader lost access to the conversation and even after the object was meant
 * to be deleted.
 *
 * The route now refuses private keys. Private media is served only by the
 * authenticated route that checks the reader (`/api/chat/attachments/:id`),
 * which also sends `no-store` so the browser keeps no copy.
 */

describe("local media access", () => {
  it("refuses a chat attachment key on the open route", () => {
    const key = "chat/user-1/9f8c1e2a-0000-4000-8000-000000000000.jpg";
    expect(isPrivateMediaKey(key)).toBe(true);
    expect(localMediaRequestAllowed(key)).toBe(false);
  });

  it("refuses a quarantined social upload and a local social file", () => {
    expect(localMediaRequestAllowed("social/quarantine/creator-1/a.jpg")).toBe(false);
    expect(localMediaRequestAllowed("social/local/creator-1/a.jpg")).toBe(false);
  });

  it("keeps public catalogue and CMS media open", () => {
    expect(localMediaRequestAllowed("products/seller-1/product-1/a.jpg")).toBe(true);
    expect(localMediaRequestAllowed("cms/2026/12/banner.png")).toBe(true);
    expect(localMediaRequestAllowed("social/approved/creator-1/a.jpg")).toBe(true);
  });

  it("refuses a key that could escape the media root", () => {
    expect(localMediaRequestAllowed("../etc/passwd")).toBe(false);
    expect(localMediaRequestAllowed("/etc/passwd")).toBe(false);
    expect(localMediaRequestAllowed("products/../../secret.jpg")).toBe(false);
    expect(localMediaRequestAllowed("")).toBe(false);
  });

  it("caches public media forever but never caches a private response", () => {
    expect(localMediaCacheControl("products/seller-1/product-1/a.jpg")).toBe("public, max-age=31536000, immutable");
    expect(localMediaCacheControl("chat/user-1/a.jpg")).toBe("private, no-store");
  });
});
