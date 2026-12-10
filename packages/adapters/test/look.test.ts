// Text prop styles (ADR-023, decision 6): closed, and only values that are safe in our stylesheet.
import { describe, expect, it } from "vitest";
import { safeFamily, textStyleOf } from "../src/index.js";

const cs = (o: Partial<Record<"fontFamily" | "fontSize" | "fontWeight" | "fontStyle" | "color" | "direction", string>> = {}) => ({
  fontFamily: 'sans-serif',
  fontSize: "14px",
  fontWeight: "400",
  fontStyle: "normal",
  color: "rgb(32, 33, 34)",
  ...o,
});

describe("textStyleOf", () => {
  it("samples family, size, weight, style and color", () => {
    const style = textStyleOf(cs({ fontFamily: '"Linux Libertine", Georgia, Times, serif', fontSize: "21.6px", fontWeight: "700", fontStyle: "italic", color: "rgb(51, 102, 204)" }));
    expect(style).toEqual({ family: '"Linux Libertine", Georgia, Times, serif', sizePx: 21.6, weight: 700, italic: true, color: "rgb(51, 102, 204)" });
  });
  it("keeps the source's direction when it's right to left (ADR-024, decision 7)", () => {
    expect(textStyleOf(cs({ direction: "rtl" }))?.dir).toBe("rtl");
    expect(textStyleOf(cs({ direction: "ltr" }))).not.toHaveProperty("dir");
  });
  it("drops names that could break out of the stylesheet, and gives no style when none is left", () => {
    expect(safeFamily('Arial, "x; background: url(y)", serif')).toBe("Arial, serif");
    expect(safeFamily('"}{"')).toBeNull();
    expect(textStyleOf(cs({ fontFamily: '"}{"' }))).toBeNull();
  });
  it("gives no style for values out of range or of another form", () => {
    expect(textStyleOf(cs({ fontSize: "0px" }))).toBeNull();
    expect(textStyleOf(cs({ fontSize: "500px" }))).toBeNull();
    expect(textStyleOf(cs({ fontWeight: "bold" }))).toBeNull();
    expect(textStyleOf(cs({ color: "color(srgb 0 0 0)" }))).toBeNull();
  });
});
