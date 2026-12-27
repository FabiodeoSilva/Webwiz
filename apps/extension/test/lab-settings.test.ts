import { describe, expect, it } from "vitest";
import { JAY_HEIGHT_M, createLabSettings, pxPerMetreFor } from "../lib/lab-settings";

const CUES = ["all-in-one", "fireflies", "dripping"] as const;
const defs = [
  { id: "cue", options: CUES, shipped: "all-in-one" },
  { id: "boxes", options: ["on", "off"], shipped: "on" },
  { id: "quiet", options: ["on", "off"], shipped: "on" },
  { id: "height", range: { min: 1.5, max: 2.1, step: 0.01 }, shipped: "1.75" },
] as const;

describe("lab settings and their defaults (owner, 2026-12-27)", () => {
  it("measures from Jay's height: 220 px drawn is 1.75 m by default", () => {
    expect(JAY_HEIGHT_M).toBe(1.75);
    expect(pxPerMetreFor(220, 1.75)).toBeCloseTo(125.714, 3);
    expect(pxPerMetreFor(220, 2)).toBe(110);
  });
  it("starts from the shipped defaults, and reads what the URL carries", () => {
    const s = createLabSettings(defs, new URLSearchParams(""));
    expect(s.value("cue")).toBe("all-in-one");
    expect(s.value("height")).toBe("1.75");
    const u = createLabSettings(defs, new URLSearchParams("set=cue:fireflies,height:1.80&defaults=quiet:off"));
    expect(u.value("cue")).toBe("fireflies");
    expect(u.value("height")).toBe("1.80");
    expect(u.proposed("quiet")).toBe("off");
    expect(u.proposed("cue")).toBe("all-in-one"); // not proposed: the shipped default
  });
  it("refuses values outside a setting's options or range, keeping the default", () => {
    const s = createLabSettings(defs, new URLSearchParams("set=cue:purple,height:9&defaults=boxes:maybe"));
    expect(s.value("cue")).toBe("all-in-one");
    expect(s.value("height")).toBe("1.75");
    expect(s.proposed("boxes")).toBe("on");
  });
  it("writes back only what differs from the shipped defaults", () => {
    const s = createLabSettings(defs, new URLSearchParams(""));
    s.set("cue", "dripping");
    s.set("height", "1.82");
    s.propose("cue", "fireflies");
    expect(s.params()).toEqual({ set: "cue:dripping,height:1.82", defaults: "cue:fireflies" });
    s.set("cue", "all-in-one");
    s.propose("cue", "all-in-one");
    expect(s.params()).toEqual({ set: "height:1.82", defaults: "" });
  });
  it("lists the proposed defaults for the report: what ships now, and the new default", () => {
    const s = createLabSettings(defs, new URLSearchParams("defaults=cue:fireflies,height:1.80"));
    expect(s.changes()).toEqual([
      { id: "cue", from: "all-in-one", to: "fireflies" },
      { id: "height", from: "1.75", to: "1.80" },
    ]);
  });
  it("writes a range value one way, as many decimals as its step: 0.4 and 0.40 are one value, and the shipped one isn't carried", () => {
    const ramp = [{ id: "ramp", range: { min: 0, max: 2, step: 0.05 }, shipped: "0.4" }, { id: "run", range: { min: 60, max: 600, step: 10 }, shipped: "290" }] as const;
    const s = createLabSettings(ramp, new URLSearchParams("set=ramp:0.40,run:300.0"));
    expect(s.value("ramp")).toBe("0.40");
    expect(s.shipped("ramp")).toBe("0.40");
    expect(s.params()).toEqual({ set: "run:300", defaults: "" });
    s.propose("ramp", "0.4");
    expect(s.changes()).toEqual([]);
  });
});
