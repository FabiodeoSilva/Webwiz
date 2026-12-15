import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type ActiveGame,
  type Anchor,
  type BlockRef,
  type Item,
  type PropSnapshot,
} from "../src/index.js";
import {
  ActiveGameRecordSchema,
  ActiveGameSchema,
  ItemSchema,
  PageRefSchema,
  PropSnapshotSchema,
} from "../src/schemas/index.js";

const STYLE = { family: "serif", sizePx: 14, weight: 400, italic: false, color: "rgb(0, 0, 0)" };

// Shapes copied from the extension doc (Sections 5.8, 6.3 and 7.1).
type DocPropSnapshot = {
  kind: "heading" | "image" | "link" | "word" | "crate";
  text?: string | undefined;
  imageFile?: string | undefined;
  role: "h2" | "h3" | "body" | "link" | "crate";
  label?: string | undefined;
  colors?: { fg: string; bg: string } | undefined;
  href?: string | undefined;
  style?: { family: string; sizePx: number; weight: number; italic: boolean; color: string; dir?: "rtl" | undefined } | undefined;
  img?: { src: string; w: number; h: number } | undefined;
  w: number;
  h: number;
};
type DocItem = {
  id: string;
  snapshot: DocPropSnapshot;
  source?: {
    lang: string;
    pageId: number;
    rev: number;
    normVersion: number;
    anchor: Anchor;
    context?: { before: string; after: string } | undefined;
  } | undefined;
  held: boolean;
  resting?: true | undefined;
  acquiredAt: number;
  origin: "local";
  season: "s0";
};
type DocActiveGame = {
  tabId: number;
  startedAt: number;
  hp: number;
  questStep?: string | undefined;
  spawn: { kind: "top" } | { kind: "fromLink"; linkText: string };
  lastPage: { lang: string; pageId: number; rev: number } | null;
  documentId: string;
  epoch: number;
  ns: string;
  activation: number;
  state: "starting" | "transferring" | "active";
};

const block: BlockRef = { fp: 1, occ: 0, sec: 2, ord: 0, quote: "Etymology", copies: 1 };
const heading: PropSnapshot = { kind: "heading", text: "Etymology", role: "h2", w: 6.5, h: 1.4 };
const item: Item = {
  id: "item-1",
  snapshot: heading,
  source: {
    lang: "en",
    pageId: 4_212_345,
    rev: 1_190_000_001,
    normVersion: 5,
    anchor: { kind: "text", block, offset: 0 },
    context: { before: "", after: "Etymology" },
  },
  held: true,
  acquiredAt: 1_764_600_000_000,
  origin: "local",
  season: "s0",
};
const game: ActiveGame = {
  tabId: 42,
  startedAt: 1_764_600_000_000,
  hp: 100,
  spawn: { kind: "top" },
  lastPage: { lang: "en", pageId: 4_212_345, rev: 1_190_000_001 },
  documentId: "0F1E2D3C4B5A69788796A5B4C3D2E1F0",
  epoch: 1,
  ns: "4b1c3a52-8f0e-4d7a-9c61-2f5e8b7d0a13",
  activation: 1_764_600_000_000.25,
  state: "active",
};

describe("types match the extension doc", () => {
  it("PropSnapshot, Item and ActiveGame", () => {
    expectTypeOf<PropSnapshot>().toEqualTypeOf<DocPropSnapshot>();
    expectTypeOf<Item>().toEqualTypeOf<DocItem>();
    expectTypeOf<ActiveGame>().toEqualTypeOf<DocActiveGame>();
  });
});

describe("special pages (ADR-024, amendment 1)", () => {
  it("an item lifted on a special page has no source, and is still an item", () => {
    const { source: _none, ...fromSpecial } = item;
    expect(ItemSchema.safeParse(fromSpecial).success).toBe(true);
  });

  it("a game on a special page has no last page", () => {
    expect(ActiveGameSchema.safeParse({ ...game, lastPage: null }).success).toBe(true);
  });

  it("PageRef keeps its minimum of 1", () => {
    expect(PageRefSchema.safeParse({ lang: "en", pageId: 0, rev: 1 }).success).toBe(false);
  });
});

describe("PageRef", () => {
  it.each(["en", "de", "simple", "zh-min-nan", "be-tarask"])("accepts language %s", (lang) => {
    expect(PageRefSchema.safeParse({ lang, pageId: 1, rev: 1 }).success).toBe(true);
  });

  it.each([
    ["an uppercase language", { lang: "EN" }],
    ["a language with a path", { lang: "en/wiki" }],
    ["page ID 0", { pageId: 0 }],
    ["a fractional revision", { rev: 1.5 }],
  ])("rejects %s", (_name, patch) => {
    expect(PageRefSchema.safeParse({ lang: "en", pageId: 1, rev: 1, ...patch }).success).toBe(false);
  });
});

describe("PropSnapshot (ADR-008)", () => {
  it.each([
    ["a heading", heading],
    ["an image", { kind: "image", imageFile: "Brass kettle.png", role: "body", w: 12, h: 9 }],
    [
      "an image with its picture (ADR-024, decision 5)",
      { kind: "image", imageFile: "Toaster.jpg", role: "body", img: { src: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Toaster.jpg/250px-Toaster.jpg", w: 250, h: 188 }, w: 12, h: 9 },
    ],
    ["an image from the thumbnail host", { kind: "image", imageFile: "A.png", role: "body", img: { src: "https://thumb.wikimedia.org/x/A.png", w: 1, h: 1 }, w: 1, h: 1 }],
    ["a link", { kind: "link", text: "electricity", role: "link", w: 4, h: 1 }],
    ["a word", { kind: "word", text: "toaster", role: "body", w: 3.2, h: 1 }],
    [
      "a crate",
      {
        kind: "crate",
        role: "crate",
        label: "<table> Year 1893",
        colors: { fg: "rgb(32, 33, 34)", bg: "rgba(248, 249, 250, 0.9)" },
        w: 10,
        h: 4,
      },
    ],
    [
      "a link word with its path and style",
      {
        kind: "link",
        text: "kettle",
        role: "link",
        href: "/wiki/Caf%C3%A9",
        style: { family: 'sans-serif, "Linux Libertine"', sizePx: 14, weight: 400, italic: false, color: "rgb(51, 102, 204)" },
        w: 3,
        h: 1.4,
      },
    ],
    ["a right-to-left word (ADR-024, decision 7)", { kind: "word", text: "קומקום", role: "body", style: { ...STYLE, dir: "rtl" }, w: 3, h: 1 }],
  ])("accepts %s", (_name, snapshot) => {
    expect(PropSnapshotSchema.parse(snapshot)).toEqual(snapshot);
  });

  it.each<readonly [string, unknown]>([
    ["a direction other than rtl", { kind: "word", text: "x", role: "body", style: { ...STYLE, dir: "ltr" }, w: 1, h: 1 }],
    ["text over 200 UTF-16 units", { ...heading, text: "x".repeat(201) }],
    ["a zero width", { ...heading, w: 0 }],
    ["an infinite height", { ...heading, h: Number.POSITIVE_INFINITY }],
    ["an image without a file", { kind: "image", role: "body", w: 1, h: 1 }],
    ...(
      [
        ["an image src over http", "http://upload.wikimedia.org/a.png"],
        ["an image src on another host", "https://example.org/a.png"],
        ["an image src on a look-alike host", "https://upload.wikimedia.org.example.org/a.png"],
        ["an image src with a port", "https://upload.wikimedia.org:8443/a.png"],
        ["an image src with credentials", "https://user@upload.wikimedia.org/a.png"],
        ["an image src as a data URL", "data:image/png;base64,AAAA"],
        ["an image src with a quote", 'https://upload.wikimedia.org/a".png'],
        ["an image src over 2048 units", `https://upload.wikimedia.org/${"a".repeat(2048)}`],
      ] as const
    ).map(([name, src]) => [name, { kind: "image", imageFile: "A.png", role: "body", img: { src, w: 1, h: 1 }, w: 1, h: 1 }] as const),
    ["an img on a word", { kind: "word", text: "a", role: "body", img: { src: "https://upload.wikimedia.org/a.png", w: 1, h: 1 }, w: 1, h: 1 }],
    ["an img of zero width", { kind: "image", imageFile: "A.png", role: "body", img: { src: "https://upload.wikimedia.org/a.png", w: 0, h: 1 }, w: 1, h: 1 }],
    ["a crate role on a heading", { ...heading, role: "crate" }],
    ["a crate without the crate role", { kind: "crate", role: "body", label: "<p>", w: 1, h: 1 }],
    ["a label outside a crate", { ...heading, label: "<h2>" }],
    ["colors outside a crate", { ...heading, colors: { fg: "rgb(0, 0, 0)", bg: "rgb(1, 1, 1)" } }],
    ["a CSS injection in a color", { kind: "crate", role: "crate", w: 1, h: 1, colors: { fg: "red; background: url(x)", bg: "rgb(0, 0, 0)" } }],
    ["a named color", { kind: "crate", role: "crate", w: 1, h: 1, colors: { fg: "red", bg: "rgb(0, 0, 0)" } }],
    ["a file name with a path", { kind: "image", imageFile: "../x.png", role: "body", w: 1, h: 1 }],
    ["an unknown field", { ...heading, html: "<b>no</b>" }],
    ["an href outside a link", { ...heading, href: "/wiki/Kettle" }],
    ["a full URL as href", { kind: "link", role: "link", text: "a", href: "https://evil.example/wiki/Kettle", w: 1, h: 1 }],
    ["a query in href", { kind: "link", role: "link", text: "a", href: "/wiki/Kettle?action=edit", w: 1, h: 1 }],
    ["a path outside /wiki/", { kind: "link", role: "link", text: "a", href: "/w/index.php", w: 1, h: 1 }],
    ["a style on an image", { kind: "image", imageFile: "T.jpg", role: "body", w: 1, h: 1, style: STYLE }],
    ["a CSS injection in a font family", { ...heading, style: { ...STYLE, family: "serif; background: url(x)" } }],
    ["a named color in a style", { ...heading, style: { ...STYLE, color: "red" } }],
    ["a fractional weight", { ...heading, style: { ...STYLE, weight: 400.5 } }],
    ["an unknown style field", { ...heading, style: { ...STYLE, textShadow: "none" } }],
  ])("rejects %s", (_name, snapshot) => {
    expect(PropSnapshotSchema.safeParse(snapshot).success).toBe(false);
  });
});

describe("Item", () => {
  it("accepts a Season 0 item", () => {
    expect(ItemSchema.parse(item)).toEqual(item);
  });

  it.each([
    ["another origin", { origin: "server" }],
    ["another season", { season: "s1" }],
    ["a free-text ID", { id: "my favourite heading" }],
    ["a negative timestamp", { acquiredAt: -1 }],
    ["a bad snapshot", { snapshot: { ...heading, w: -1 } }],
  ])("rejects %s", (_name, patch) => {
    expect(ItemSchema.safeParse({ ...item, ...patch }).success).toBe(false);
  });

  it("carries normVersion, copies and context in its source (M1 PR G)", () => {
    const src = item.source!;
    const box = { ...src, anchor: { kind: "box" as const, block, u: 0.5, v: 0.5 } };
    const { context: _c, ...boxNoContext } = box;
    expect(ItemSchema.safeParse({ ...item, source: boxNoContext }).success).toBe(true);
    const { normVersion: _n, ...noVersion } = src;
    const { context: _x, ...noContext } = src;
    const { copies: _k, ...noCopies } = block;
    for (const [name, source] of [
      ["no normVersion", noVersion],
      ["a text anchor without context", noContext],
      ["a box anchor with context", box],
      ["a ref without copies", { ...src, anchor: { ...src.anchor, block: noCopies } }],
      ["a copy number past the copies", { ...src, anchor: { ...src.anchor, block: { ...block, occ: 1 } } }],
      ["context over 16 units", { ...src, context: { before: "x".repeat(17), after: "" } }],
      ["normVersion 0", { ...src, normVersion: 0 }],
    ] as const) {
      expect(ItemSchema.safeParse({ ...item, source }).success, name).toBe(false);
    }
  });

  it("requires origin and season (ADR-011)", () => {
    const { origin: _o, ...noOrigin } = item;
    const { season: _s, ...noSeason } = item;
    expect(ItemSchema.safeParse(noOrigin).success).toBe(false);
    expect(ItemSchema.safeParse(noSeason).success).toBe(false);
  });
});

describe("ActiveGame", () => {
  it("accepts the record, with either spawn hint and an optional quest step", () => {
    expect(ActiveGameSchema.parse(game)).toEqual(game);
    const fromLink = { ...game, spawn: { kind: "fromLink", linkText: "Steam whistle" }, questStep: "q1:find-kettle" };
    expect(ActiveGameSchema.parse(fromLink)).toEqual(fromLink);
  });

  it("no longer holds the item: the hand lives in the inventory (M2 S1)", () => {
    const carrying = { ...game, spawn: { kind: "fromLink", linkText: "Kettle" } };
    expect(ActiveGameSchema.parse(carrying)).toEqual(carrying);
    expect(ActiveGameSchema.safeParse({ ...carrying, held: item }).success).toBe(false);
  });

  it.each([
    ["a negative tab ID", { tabId: -1 }],
    ["negative health", { hp: -5 }],
    ["a free-text quest step", { questStep: "go find the kettle" }],
    ["link text over 200 units", { spawn: { kind: "fromLink", linkText: "x".repeat(201) } }],
    ["an unknown spawn", { spawn: { kind: "random" } }],
  ])("rejects %s", (_name, patch) => {
    expect(ActiveGameSchema.safeParse({ ...game, ...patch }).success).toBe(false);
  });
});

describe("ActiveGameRecord", () => {
  it("stores a game, or none once it ended, under a revision", () => {
    expect(ActiveGameRecordSchema.parse({ rev: 3, game })).toEqual({ rev: 3, game });
    expect(ActiveGameRecordSchema.parse({ rev: 4, game: null })).toEqual({ rev: 4, game: null });
  });

  it.each([
    ["a negative revision", { rev: -1, game: null }],
    ["a fractional revision", { rev: 1.5, game: null }],
    ["no revision", { game: null }],
    ["a bare game, the old layout", game],
  ])("rejects %s", (_name, record) => {
    expect(ActiveGameRecordSchema.safeParse(record).success).toBe(false);
  });
});
