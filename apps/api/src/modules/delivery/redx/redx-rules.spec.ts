import {
  REDX_CREDENTIAL_FIELDS,
  missingRedxFields,
  normalizeRedxEnvironment,
  parseRedxStoreRows,
  redxTokenHealth,
  savedRedxFields,
} from "./redx-rules";

describe("RedX central account rules", () => {
  it("names the stored credential fields", () => {
    expect(REDX_CREDENTIAL_FIELDS).toEqual(["REDX_API_KEY", "REDX_ENVIRONMENT"]);
    expect(savedRedxFields("REDX_API_KEY,SOMETHING_ELSE")).toEqual(["REDX_API_KEY"]);
  });

  it("requires the API token and accepts only documented environment words", () => {
    expect(missingRedxFields({})).toEqual(["REDX_API_KEY"]);
    expect(missingRedxFields({ REDX_API_KEY: "  " })).toEqual(["REDX_API_KEY"]);
    expect(missingRedxFields({ REDX_API_KEY: "token" })).toEqual([]);
    expect(normalizeRedxEnvironment("")).toBe("production");
    expect(normalizeRedxEnvironment("sandbox")).toBe("sandbox");
    expect(normalizeRedxEnvironment("live")).toBe("production");
    expect(normalizeRedxEnvironment("staging")).toBeNull();
  });

  it("never reports a saved token as OK without a real provider test", () => {
    const tested = new Date("2026-12-26T10:00:00Z");
    expect(redxTokenHealth({ hasToken: false, lastTestedAt: tested })).toBe("MISSING");
    expect(redxTokenHealth({ hasToken: true })).toBe("UNTESTED");
    expect(redxTokenHealth({ hasToken: true, lastTestedAt: tested, lastTestError: null })).toBe("OK");
    expect(redxTokenHealth({ hasToken: true, lastTestedAt: tested, lastTestError: "401" })).toBe("FAILED");
  });

  it("keeps valid provider store rows, drops bad rows and duplicates", () => {
    const rows = parseRedxStoreRows([
      { id: 10, name: " Dhaka Store ", address: "Banani", area_id: "5", area_name: "Banani", phone: "017" },
      { id: 10, name: "Duplicate" },
      { id: 0, name: "No id" },
      { id: 11, name: "" },
      { id: "12", name: "No area", area_id: "bad" },
      null,
    ]);
    expect(rows).toEqual([
      { storeId: "10", name: "Dhaka Store", address: "Banani", areaName: "Banani", areaId: 5, phone: "017" },
      { storeId: "12", name: "No area", address: "", areaName: null, areaId: null, phone: null },
    ]);
    expect(parseRedxStoreRows("nope")).toEqual([]);
  });
});
