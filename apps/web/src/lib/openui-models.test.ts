import { describe, expect, it } from "vitest";
import { DEFAULT_OPENUI_MODEL, openUIModelChoices, resolveOpenUIModel } from "./openui-models";

describe("resolveOpenUIModel", () => {
  it("uses the server default when the browser sends no model", () => {
    expect(resolveOpenUIModel(undefined, undefined)).toEqual({ ok: true, model: DEFAULT_OPENUI_MODEL });
    expect(resolveOpenUIModel("", "google/gemini-3.1-flash-lite-free")).toEqual({
      ok: true,
      model: "google/gemini-3.1-flash-lite-free",
    });
  });

  it("accepts allowlisted models and refuses unknown ids", () => {
    expect(resolveOpenUIModel("openai/gpt-6.2-sol")).toEqual({ ok: true, model: "openai/gpt-6.2-sol" });
    expect(resolveOpenUIModel("custom/model", "custom/model")).toEqual({ ok: true, model: "custom/model" });
    expect(resolveOpenUIModel("other/model").ok).toBe(false);
    expect(resolveOpenUIModel(123).ok).toBe(false);
  });
});

describe("openUIModelChoices", () => {
  it("shows the built-in choices and prepends an env default when needed", () => {
    expect(openUIModelChoices(DEFAULT_OPENUI_MODEL)[0]?.id).toBe(DEFAULT_OPENUI_MODEL);
    const choices = openUIModelChoices("custom/model");
    expect(choices[0]).toEqual({ id: "custom/model", name: "custom/model", group: "Default" });
    expect(choices.some((choice) => choice.id === DEFAULT_OPENUI_MODEL)).toBe(true);
  });
});
