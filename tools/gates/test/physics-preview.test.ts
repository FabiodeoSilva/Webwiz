import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GLOVE_MARKER, gloveSites, labSites, previewSites } from "../physics-preview.ts";

describe("physics preview gate", () => {
  it("passes a p1 build", () => {
    expect(previewSites([["game.js", 'notePreview("not a marker")']])).toEqual([]);
    expect(labSites({ action: {} })).toEqual([]);
  });
  it("fails a build that carries a preview module or the lab", () => {
    expect(previewSites([["game.js", 'a("ww-preview-paint");b("ww-preview-paint");c("ww-preview-frames")']])).toHaveLength(2);
    expect(labSites({ options_ui: { page: "options.html" } })).toHaveLength(1);
  });
  it("fails a build that carries the lab's glove, by the marker the sim's glove module uses", () => {
    // The very string the sim's glove module puts on its joint and ground body.
    expect(readFileSync(new URL("../../../packages/sim/src/physics/glove.ts", import.meta.url), "utf8")).toContain(`GLOVE_MARKER = "${GLOVE_MARKER}"`);
    expect(gloveSites([["game.js", "joint()"]])).toEqual([]);
    expect(gloveSites([["game.js", 'createBody({userData:"ww-lab-glove"})']])).toHaveLength(1);
  });
});
