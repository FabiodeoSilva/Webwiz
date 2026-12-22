// B2-07: every movement value the tuning panel shows has a label in the locale file.
import { DEFAULT_TUNING, TUNING_FIELDS } from "@webwiz/content";
import { describe, expect, it } from "vitest";
import messages from "../public/_locales/en/messages.json";

const has = (key: string) => Object.prototype.hasOwnProperty.call(messages, key) && ((messages as Record<string, { message?: string }>)[key]?.message ?? "") !== "";

describe("tuning labels (B2-07)", () => {
  it("every tuning field has a tuning_<field> message", () => {
    expect(TUNING_FIELDS.filter((f) => !has(`tuning_${f}`))).toEqual([]);
  });

  it("every tuning key is a field on the panel (density has its own preset labels; maxSlopeDeg is one constant, not a slider)", () => {
    const keys = Object.keys(DEFAULT_TUNING).filter((k) => k !== "density" && k !== "maxSlopeDeg");
    expect(keys.filter((k) => !(TUNING_FIELDS as readonly string[]).includes(k))).toEqual([]);
    expect(["A", "B", "C"].filter((d) => !has(`tuningDensity${d}`))).toEqual([]);
  });

  it("no label for a key that doesn't exist", () => {
    const labels = Object.keys(messages).filter((k) => k.startsWith("tuning_")).map((k) => k.slice("tuning_".length));
    expect(labels.filter((k) => !(TUNING_FIELDS as readonly string[]).includes(k))).toEqual([]);
  });
});
