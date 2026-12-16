// H2: the game builds its own hole sheet, so the shape checks the worker made on
// `page.style` now live in the builder: only exact structural selectors from body,
// at most MAX_HIDDEN_ELEMENTS of them, and never `display`.
import { describe, expect, it } from "vitest";
import { HOLE_SHEET_MARKER, MAX_HIDDEN_ELEMENTS, holeStylesheet } from "../src/holes.js";

const IMG = "body > *:nth-child(1) > *:nth-child(7) > *:nth-child(1)";

describe("holeStylesheet", () => {
  it("holds the highlight rule and one hidden rule per element, never display", () => {
    const css = holeStylesheet([IMG]);
    expect(css).toContain("::highlight(ww-hole)");
    expect(css).toContain(`${IMG} { visibility: hidden !important; }`);
    expect(css).not.toContain("display");
    expect(holeStylesheet([])).toBe("::highlight(ww-hole) { color: transparent; text-decoration: none; text-shadow: none; }");
  });

  it.each([
    "body { display: none }",
    "#mw-content-text img",
    "body img",
    `${IMG} } * { visibility: hidden`,
    "body > *:nth-child(0)",
    "body",
    "#mw-content-text > *:nth-child(1)",
    `body${" > *:nth-child(1)".repeat(65)}`,
  ])("refuses a selector of any other shape: %s", (bad) => {
    expect(() => holeStylesheet([bad])).toThrow(/selector/);
  });

  it("refuses more than MAX_HIDDEN_ELEMENTS rules", () => {
    expect(() => holeStylesheet(Array(MAX_HIDDEN_ELEMENTS).fill(IMG))).not.toThrow();
    expect(() => holeStylesheet(Array(MAX_HIDDEN_ELEMENTS + 1).fill(IMG))).toThrow(/at most/);
  });

  it("the marker is a valid, empty first rule", () => {
    expect(HOLE_SHEET_MARKER).toBe("@layer ww-holes;");
  });
});

describe("strip mask allowlist", () => {
  it("masks only the chosen border colour and refuses free-form CSS", () => {
    expect(holeStylesheet([], [{ selector: IMG, side: "bottom" }])).toContain("border-bottom-color: transparent !important");
    expect(() => holeStylesheet([], [{ selector: "#not-structural", side: "top" }])).toThrow(/selector/);
    expect(() => holeStylesheet([], [{ selector: IMG, side: "display" as never }])).toThrow(/side/);
  });
});
