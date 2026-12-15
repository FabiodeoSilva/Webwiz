// The bag's game side (M2 S2): the I key,
// and how a kept item draws and is named.
import { DEFAULT_BINDINGS } from "@webwiz/content";
import type { PropSnapshot } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { isBagKey } from "../lib/input";
import { itemLook, itemName } from "../lib/props";

const IMG = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Toaster.jpg";
const heading: PropSnapshot = { kind: "heading", text: "History", role: "h2", w: 6, h: 1.5 };
const image: PropSnapshot = { kind: "image", imageFile: "Toaster_2.jpg", role: "body", img: { src: IMG, w: 220, h: 400 }, w: 10, h: 18 };

describe("I (M2 S2)", () => {
  const key = (over: Partial<{ code: string; repeat: boolean; isComposing: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => ({ code: "KeyI", ...over });
  it("is the bag's key, bare, and not while typing", () => {
    expect(DEFAULT_BINDINGS["KeyI"]).toBe("bag");
    expect(isBagKey(key(), null, DEFAULT_BINDINGS)).toBe(true);
    expect(isBagKey(key({ code: "KeyE" }), null, DEFAULT_BINDINGS)).toBe(false);
    for (const mod of ["repeat", "isComposing", "ctrlKey", "altKey", "metaKey"] as const) expect(isBagKey(key({ [mod]: true }), null, DEFAULT_BINDINGS)).toBe(false);
    const input = { tagName: "INPUT", closest: () => null } as unknown as Element;
    expect(isBagKey(key(), input, DEFAULT_BINDINGS)).toBe(false);
  });
});

describe("a kept item's look and name", () => {
  it("draws from the snapshot at this page's em: the picture, or text in its role", () => {
    expect(itemLook(image, 16)).toEqual({ role: "body", imageSrc: IMG, w: 160, h: 288 });
    expect(itemLook(heading, 10)).toEqual({ role: "h2", text: "History", w: 60, h: 15 });
    const { img: _img, ...noPicture } = image;
    expect(itemLook(noPicture, 10)).toEqual({ role: "body", text: "Toaster 2.jpg", w: 100, h: 180 });
  });
  it("is named by its text, its file name or its crate label, else its kind", () => {
    expect(itemName(heading)).toBe("History");
    expect(itemName(image)).toBe("Toaster 2.jpg");
    expect(itemName({ kind: "crate", role: "crate", label: "table: Year", w: 1, h: 1 })).toBe("table: Year");
    expect(itemName({ kind: "word", role: "body", text: "  ", w: 1, h: 1 })).toBe("word");
  });
});
