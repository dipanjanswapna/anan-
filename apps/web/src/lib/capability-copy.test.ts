import { describe, expect, it } from "vitest";
import {
  capabilityCopy,
  digitalDeliveryLabel,
  digitalSlaText,
  DIGITAL_PAYMENT_NOTICE,
  PAYOUT_CAPABILITY_KEY,
  PAYOUT_NOTICE_FALLBACK,
  WALLET_CAPABILITY_KEY,
  WALLET_NOTICE_FALLBACK,
  payoutNotice,
  SOCIAL_COMMERCE_CAPABILITY_KEY,
  SOCIAL_COMMERCE_NOTICE_FALLBACK,
  SOCIAL_MEDIA_CAPABILITY_KEY,
  SOCIAL_MEDIA_NOTICE_FALLBACK,
  socialCommerceNotice,
  socialMediaNotice,
  walletNotice,
  type CapabilityLike,
} from "./capability-copy";

const overview = (capabilities: CapabilityLike[]) => ({ capabilities });

describe("capability registry copy", () => {
  it("falls back to honest copy when the registry cannot be read", () => {
    expect(capabilityCopy(null, "digital.fulfilment", "Delivery is confirmed on the order page."))
      .toBe("Delivery is confirmed on the order page.");
    expect(capabilityCopy(overview([]), "seller.earnings_release", "Earnings are shown in Seller Centre."))
      .toBe("Earnings are shown in Seller Centre.");
  });

  it("uses the registry summary for live and partially-live capabilities", () => {
    const platform = overview([
      { key: "digital.fulfilment", status: "PARTIAL", summary: "Codes are issued after staff verify payment." },
    ]);
    expect(capabilityCopy(platform, "digital.fulfilment", "fallback"))
      .toBe("Codes are issued after staff verify payment.");
  });

  it("never presents a planned or target capability as available", () => {
    const platform = overview([
      { key: "digital.supplier_api", status: "PLANNED", summary: "Supplier top-ups." },
      { key: "support.sla", status: "TARGET", summary: "Fast replies." },
    ]);
    expect(capabilityCopy(platform, "digital.supplier_api", "fallback")).toMatch(/not available yet/i);
    expect(capabilityCopy(platform, "support.sla", "fallback")).toMatch(/not available yet/i);
  });

  it("ignores a blank registry summary instead of rendering empty copy", () => {
    const platform = overview([{ key: "legal.documents", status: "LIVE", summary: "   " }]);
    expect(capabilityCopy(platform, "legal.documents", "Policies are being prepared."))
      .toBe("Policies are being prepared.");
  });
});

describe("wallet/payout registry notices", () => {
  it("reads the seeded wallet row from the registry when present", () => {
    const platform = overview([
      { key: WALLET_CAPABILITY_KEY, status: "PARTIAL", summary: "Registry wallet wording." },
    ]);
    expect(walletNotice(platform)).toBe("Registry wallet wording.");
    expect(WALLET_CAPABILITY_KEY).toBe("customer.wallet_spend");
  });

  it("reads the seeded payout row from the registry when present", () => {
    const platform = overview([
      { key: PAYOUT_CAPABILITY_KEY, status: "PARTIAL", summary: "Registry payout wording." },
    ]);
    expect(payoutNotice(platform)).toBe("Registry payout wording.");
    expect(PAYOUT_CAPABILITY_KEY).toBe("seller.payout_disbursement");
  });

  it("falls back to the honest notice when the registry cannot be read", () => {
    expect(walletNotice(null)).toBe(WALLET_NOTICE_FALLBACK);
    expect(payoutNotice(overview([]))).toBe(PAYOUT_NOTICE_FALLBACK);
  });

  it("never presents a planned wallet/payout row as available", () => {
    const platform = overview([
      { key: WALLET_CAPABILITY_KEY, status: "PLANNED", summary: "Spendable wallet." },
      { key: PAYOUT_CAPABILITY_KEY, status: "PLANNED", summary: "Automatic payouts." },
    ]);
    expect(walletNotice(platform)).toMatch(/not available yet/i);
    expect(payoutNotice(platform)).toMatch(/not available yet/i);
  });
});

describe("unbuilt-feature notice fallbacks", () => {
  it("wallet notice says top-up and spend are not enabled", () => {
    expect(WALLET_NOTICE_FALLBACK).toMatch(/top-ups? .*not enabled/i);
    expect(WALLET_NOTICE_FALLBACK).toMatch(/cannot be spent|not spendable/i);
  });

  it("payout notice says disbursement is a manual record, not automatic", () => {
    expect(PAYOUT_NOTICE_FALLBACK).toMatch(/does not (send|move) money automatically/i);
    expect(PAYOUT_NOTICE_FALLBACK).toMatch(/records? the external transfer/i);
  });

  it("digital payment notice says staff verify payment; no online gateway claim", () => {
    expect(DIGITAL_PAYMENT_NOTICE).toMatch(/staff verify/i);
    expect(DIGITAL_PAYMENT_NOTICE).not.toMatch(/pay online|instant payment|card payment/i);
  });
});

describe("digital delivery copy", () => {
  it("labels never promise instant or provider delivery", () => {
    for (const mode of ["CODE_POOL", "MANUAL", "PROVIDER_API", "INSTANT_DOWNLOAD"] as const) {
      expect(digitalDeliveryLabel(mode)).not.toMatch(/instant/i);
    }
    expect(digitalDeliveryLabel("PROVIDER_API")).toMatch(/operator|confirmed/i);
  });

  it("SLA copy is a target after staff verification, not a guarantee", () => {
    const text = digitalSlaText(30);
    expect(text).toMatch(/target/i);
    expect(text).toMatch(/staff verify/i);
    expect(text).not.toMatch(/^within/i);
  });
});

describe("social registry notices", () => {
  it("reads the corrected social rows from the registry when present", () => {
    const platform = overview([
      { key: SOCIAL_MEDIA_CAPABILITY_KEY, status: "PARTIAL", summary: "Registry media wording." },
      { key: SOCIAL_COMMERCE_CAPABILITY_KEY, status: "PARTIAL", summary: "Registry commerce wording." },
    ]);
    expect(socialMediaNotice(platform)).toBe("Registry media wording.");
    expect(socialCommerceNotice(platform)).toBe("Registry commerce wording.");
    expect(SOCIAL_MEDIA_CAPABILITY_KEY).toBe("social.one_media");
    expect(SOCIAL_COMMERCE_CAPABILITY_KEY).toBe("social.commerce");
  });

  it("falls back to copy that matches the create UI when the registry cannot be read", () => {
    expect(socialMediaNotice(null)).toBe(SOCIAL_MEDIA_NOTICE_FALLBACK);
    expect(SOCIAL_MEDIA_NOTICE_FALLBACK).toMatch(/up to 10 photos, or one video/);
    expect(socialCommerceNotice(overview([]))).toBe(SOCIAL_COMMERCE_NOTICE_FALLBACK);
  });

  it("never shows the stale one-media-per-post summary before the corrected seed runs", () => {
    const platform = overview([
      { key: SOCIAL_MEDIA_CAPABILITY_KEY, status: "LIVE", summary: "One media item per post." },
    ]);
    expect(socialMediaNotice(platform)).toBe(SOCIAL_MEDIA_NOTICE_FALLBACK);
  });

  it("never presents a planned social row as available", () => {
    const platform = overview([
      { key: SOCIAL_MEDIA_CAPABILITY_KEY, status: "PLANNED", summary: "Carousel posts." },
      { key: SOCIAL_COMMERCE_CAPABILITY_KEY, status: "TARGET", summary: "Shoppable posts." },
    ]);
    expect(socialMediaNotice(platform)).toMatch(/not available yet/i);
    expect(socialCommerceNotice(platform)).toMatch(/not available yet/i);
  });
});
