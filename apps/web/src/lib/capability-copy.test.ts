import { describe, expect, it } from "vitest";
import {
  capabilityCopy,
  digitalDeliveryLabel,
  digitalSlaText,
  DIGITAL_PAYMENT_NOTICE,
  PAYOUT_MANUAL_NOTICE,
  WALLET_NOT_SPENDABLE_NOTICE,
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

describe("unbuilt-feature notices", () => {
  it("wallet notice says top-up and spend are not enabled", () => {
    expect(WALLET_NOT_SPENDABLE_NOTICE).toMatch(/top-ups? .*not enabled/i);
    expect(WALLET_NOT_SPENDABLE_NOTICE).toMatch(/cannot be spent|not spendable/i);
  });

  it("payout notice says disbursement is a manual record, not automatic", () => {
    expect(PAYOUT_MANUAL_NOTICE).toMatch(/does not (send|move) money automatically/i);
    expect(PAYOUT_MANUAL_NOTICE).toMatch(/records? the external transfer/i);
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
