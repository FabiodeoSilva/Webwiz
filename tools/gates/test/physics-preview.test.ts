import { describe, expect, it } from "vitest";
import { labSites, previewSites } from "../physics-preview.ts";

describe("physics preview gate", () => {
  it("passes a p1 build", () => {
    expect(previewSites([["game.js", 'notePreview("not a marker")']])).toEqual([]);
    expect(labSites({ action: {} })).toEqual([]);
  });
  it("fails a build that carries a preview module or the lab", () => {
    expect(previewSites([["game.js", 'a("ww-preview-paint");b("ww-preview-paint");c("ww-preview-frames")']])).toHaveLength(2);
    expect(labSites({ options_ui: { page: "options.html" } })).toHaveLength(1);
  });
});
