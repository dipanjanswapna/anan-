import { matchesAnySecret, redxCredentialValues, webhookQueryToken } from "./webhook-auth";

describe("RedX webhook credential extraction", () => {
  it("reads the documented ?token= query value", () => {
    expect(webhookQueryToken({ token: "secret-1" })).toBe("secret-1");
    expect(webhookQueryToken({ token: ["secret-1", "other"] })).toBe("secret-1");
    expect(webhookQueryToken({ token: "  " })).toBeNull();
    expect(webhookQueryToken(undefined)).toBeNull();
  });

  it("puts the query token first and still accepts the API-ACCESS-TOKEN header", () => {
    expect(redxCredentialValues({}, { token: "q" })).toEqual(["q"]);
    expect(redxCredentialValues({ "API-ACCESS-TOKEN": "Bearer hdr" }, {})).toEqual(["hdr"]);
    expect(redxCredentialValues({ authorization: "Bearer hdr" }, { token: "q" })).toEqual(["q", "hdr"]);
    expect(redxCredentialValues({}, {})).toEqual([]);
  });

  it("matches a candidate against the saved secret in constant time", () => {
    expect(matchesAnySecret(["wrong", "right"], "right")).toBe(true);
    expect(matchesAnySecret(["right-but-longer"], "right")).toBe(false);
    expect(matchesAnySecret(["right"], "")).toBe(false);
    expect(matchesAnySecret([], "right")).toBe(false);
  });
});
