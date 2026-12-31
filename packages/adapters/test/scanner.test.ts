// The scanner's slicing (ruling 4 on the week 2 report), on a fake layout and a
// fake clock: frames end within their budget, and a slow unit never stalls the scan.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { REST_BLOCK_BASE, createInk, createPageScanner, createScanner, elementAtPath, structuralPath, type Box, type InkMeasure, type TextLayout } from "../src/index.js";

const page = (paragraphs: number) => {
  const win = new Window({ url: "https://en.wikipedia.org/wiki/X", width: 1280, height: 800 });
  const doc = win.document as unknown as Document;
  const root = doc.createElement("div");
  root.className = "mw-parser-output";
  for (let i = 0; i < paragraphs; i++) {
    const p = doc.createElement("p");
    p.textContent = `Paragraph ${i} `.repeat(30); // about 400 characters: 10 lines of 40
    root.appendChild(p);
  }
  doc.body.appendChild(root);
  return { win: win as unknown as globalThis.Window, doc, root };
};

/** Lines of 40 characters, 20 px apart; every character read costs `cost(n)` ms on the fake clock. */
const fakeLayout = (clock: { t: number }, cost: (call: number) => number): TextLayout => {
  let calls = 0;
  const lineBox = (line: number, chars: number): Box => ({ left: 0, right: chars * 8, top: line * 20, bottom: line * 20 + 16 });
  return {
    fragments: (node) => {
      const n = (node.nodeValue ?? "").length;
      return Array.from({ length: Math.ceil(n / 40) }, (_, i) => lineBox(i, Math.min(40, n - i * 40)));
    },
    charBox: (_node, k) => {
      clock.t += cost(calls++);
      return { left: (k % 40) * 8, right: (k % 40) * 8 + 8, top: Math.floor(k / 40) * 20, bottom: Math.floor(k / 40) * 20 + 16 };
    },
    contentBoxes: () => [],
  };
};

const run = (budget: number, cost: (call: number) => number) => {
  const { win, doc, root } = page(40);
  const clock = { t: 0 };
  const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout: fakeLayout(clock, cost) });
  const frames: number[] = [];
  for (let f = 0; f < 5000; f++) {
    const start = clock.t;
    const done = scanner.step(budget);
    frames.push(clock.t - start);
    clock.t += 16; // the rest of the frame
    if (done) return { frames, scanner };
  }
  throw new Error(`not done after 5000 frames (${scanner.progress.scanned} of ${scanner.progress.total})`);
};

describe("scanner slicing", () => {
  it("ends every frame within its budget, and finishes", () => {
    const { frames, scanner } = run(2, () => 0.03);
    expect(Math.max(...frames)).toBeLessThanOrEqual(2);
    expect(scanner.progress).toMatchObject({ scanned: 40, total: 40 });
    const lines = Array.from({ length: 40 }, (_, i) => Math.ceil(`Paragraph ${i} `.repeat(30).length / 40)).reduce((a, b) => a + b);
    expect(scanner.levelInput().platforms.length).toBe(lines); // one platform per 40-character line
  });

  it("keeps going after a unit slower than the whole budget", () => {
    const { frames, scanner } = run(2, (call) => (call === 500 ? 5 : 0.03));
    expect(scanner.progress.scanned).toBe(40);
    expect(frames.filter((f) => f > 2).length).toBe(1); // only the frame holding the slow unit
  });
});

describe("scanning around a focus (ruling 3 on the week 2 report)", () => {
  /** 40 paragraphs, each 100 px tall, stacked from the top of the page. */
  const placed = () => {
    const p = page(40);
    [...p.root.querySelectorAll("p")].forEach((el, i) => {
      (el as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () =>
        ({ top: i * 100, bottom: i * 100 + 90, left: 0, right: 800, width: 800, height: 90, x: 0, y: i * 100 }) as DOMRect;
    });
    const clock = { t: 0 };
    const scanner = createScanner({ doc: p.doc, win: p.win, root: p.root, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => 0.03) });
    return { scanner, clock };
  };
  const frames = (s: ReturnType<typeof placed>, n: number) => {
    for (let i = 0; i < n; i++) {
      s.scanner.step(2);
      s.clock.t += 16;
    }
  };

  it("measures outward from the focus, and the band says how far it got", () => {
    const s = placed();
    s.scanner.setFocus(2050); // paragraph 20
    expect(s.scanner.band()).toBeNull(); // nothing placed yet
    let band = { top: 0, bottom: 0 };
    for (let i = 0; i < 400 && band.bottom - band.top < 1000; i++) {
      frames(s, 1);
      band = s.scanner.band() ?? band;
    }
    expect(band.top).toBeLessThanOrEqual(2050);
    expect(band.bottom).toBeGreaterThanOrEqual(2050);
    expect(band.bottom - band.top).toBeGreaterThanOrEqual(1000);
    expect(s.scanner.progress.scanned).toBeLessThan(40); // the rest of the page is still to come
  });

  it("hands out each finished block's platforms once, nearest the focus first", () => {
    const s = placed();
    s.scanner.setFocus(2050);
    const seen: number[] = [];
    for (let i = 0; i < 3000 && seen.length < 40; i++) {
      frames(s, 1);
      for (const p of s.scanner.takeNew()) if (!seen.includes(p.blockId)) seen.push(p.blockId);
    }
    expect(seen).toHaveLength(40);
    expect(seen[0]).toBe(20);
    expect(new Set(seen.slice(0, 5))).toEqual(new Set([18, 19, 20, 21, 22]));
    expect(s.scanner.band()).toEqual({ top: Number.NEGATIVE_INFINITY, bottom: Number.POSITIVE_INFINITY });
  });

  it("turns toward a new focus", () => {
    const s = placed();
    s.scanner.setFocus(50);
    frames(s, 5);
    s.scanner.setFocus(3950); // paragraph 39: the wizard ran far down
    const before = new Set(s.scanner.takeNew().map((p) => p.blockId));
    frames(s, 40);
    const next = [...new Set(s.scanner.takeNew().map((p) => p.blockId))].filter((id) => !before.has(id)); // blocks, in finishing order
    expect(next.slice(0, 2)).toContain(39); // the block already in hand may finish first
  });
});

describe("frame plans (ruling 2 on the week 3 report)", () => {
  /** Runs a whole scan with every unit costing `cost(call)` ms of the fake clock; returns each frame's own time. */
  const scanWith = (phase: "loading" | "playing", budget: number, cost: (call: number) => number) => {
    const { win, doc, root } = page(40);
    const clock = { t: 0 };
    const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout: fakeLayout(clock, cost) });
    const frames: { ms: number; units: number }[] = [];
    for (let f = 0; f < 20_000; f++) {
      const start = clock.t;
      const done = scanner.step(budget, phase);
      frames.push({ ms: clock.t - start, units: scanner.lastWork.units });
      clock.t += 16;
      if (done) return { frames, scanner };
    }
    throw new Error("the scan never finished");
  };

  it("yields after every unit: a play frame ends within its 1.5 ms plan plus the unit in hand, so never over 4 ms", () => {
    const unitMax = 2.5; // the largest unit allowed for: one character-box read here costs up to this
    const { frames } = scanWith("playing", 2, (call) => (call % 97 === 0 ? unitMax : 0.05));
    for (const f of frames) expect(f.ms).toBeLessThanOrEqual(1.5 + unitMax + 1e-9);
    expect(Math.max(...frames.map((f) => f.ms))).toBeLessThanOrEqual(4);
  });

  it("keeps doing real work per frame on a slow machine with long pauses (no collapse to one unit a frame)", () => {
    // A 4x slower machine with a 10 ms pause now and then: the old plan (2 x budget - largest pause)
    // went below zero and ran one unit a frame for the rest of the scan.
    const { frames } = scanWith("playing", 2, (call) => (call % 400 === 0 ? 10 : 0.02)); // a unit: ~0.25 ms
    const later = frames.slice(frames.length / 2);
    const mean = later.reduce((s, f) => s + f.units, 0) / later.length;
    expect(mean).toBeGreaterThan(2);
  });

  it("a frame's reads don't depend on the machine's speed: a faster machine reads no more in a frame (the layout-scan read cap)", () => {
    // ADR-017's work counters are what the per-frame gate checks, so they must be the same on
    // every machine. Bounded by time alone, a faster machine fits more cheap reads into 1.5 ms.
    const reads = (phase: "loading" | "playing", budget: number, readMs: number) => {
      const { win, doc, root } = page(40);
      const clock = { t: 0 };
      const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => readMs) });
      const perFrame: number[] = [];
      for (let f = 0; f < 200_000; f++) {
        const done = scanner.step(budget, phase);
        perFrame.push(scanner.lastWork.layoutReads);
        clock.t += 16;
        if (done) return perFrame;
      }
      throw new Error("the scan never finished");
    };
    for (const [phase, budget] of [["playing", 2], ["loading", 8]] as const) {
      // Fast enough that the work budget, not the clock, ends each frame: then the frames are the same.
      const fast = reads(phase, budget, 0.002); // every read 2 µs
      const faster = reads(phase, budget, 0.001); // twice as fast
      expect(Math.max(...faster), `${phase}: a faster machine`).toBe(Math.max(...fast));
      expect(faster, `${phase}: the same frames, read for read`).toEqual(fast);
      // Slower, the clock ends frames first: never more reads than on the fast machine.
      expect(Math.max(...reads(phase, budget, 0.004)), `${phase}: a slower machine`).toBeLessThanOrEqual(Math.max(...fast));
      expect(Math.max(...fast), `${phase}: within the e2e gate`).toBeLessThanOrEqual(phase === "playing" ? 800 : 2_200);
    }
  });

  it("before playable, keeps a reserve when pauses are frequent", () => {
    const { frames } = scanWith("loading", 8, (call) => (call % 30 === 0 ? 2 : 0.05));
    const ends = frames.map((f) => f.ms).sort((a, b) => a - b);
    expect(ends[Math.floor(ends.length * 0.95)]).toBeLessThanOrEqual(8);
  });
});

describe("rescans keep what didn't move (liveness, week 3 review)", () => {
  it("a rescan with nothing moved measures no lines again", () => {
    const { win, doc, root } = page(20);
    const clock = { t: 0 };
    let charReads = 0;
    const layout = fakeLayout(clock, () => {
      charReads++;
      return 0.01;
    });
    const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout });
    while (!scanner.step(8)) clock.t += 16;
    const platforms = scanner.levelInput().platforms.length;
    charReads = 0;
    scanner.rescan();
    while (!scanner.step(2, "playing")) clock.t += 16;
    expect(charReads).toBe(0); // every block's box was where it was
    expect(scanner.levelInput().platforms.length).toBe(platforms);
  });

  it("a remeasure (an appearance change) measures every line again, and keeps the text and its blocks", () => {
    const { win, doc, root } = page(20);
    const clock = { t: 0 };
    let charReads = 0;
    const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => (charReads++, 0.01)) });
    while (!scanner.step(8)) clock.t += 16;
    const before = scanner.levelInput().platforms.map((p) => [p.blockId, p.charStart, p.charEnd]);
    charReads = 0;
    scanner.remeasure();
    while (!scanner.step(2, "playing")) clock.t += 16;
    expect(charReads).toBeGreaterThan(0); // no box is trusted: paint can change lines inside an unmoved block
    expect(scanner.levelInput().platforms.map((p) => [p.blockId, p.charStart, p.charEnd])).toEqual(before);
  });

  it("a preset switch measures everything again", () => {
    const { win, doc, root } = page(5);
    const clock = { t: 0 };
    let charReads = 0;
    const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => (charReads++, 0.01)) });
    while (!scanner.step(8)) clock.t += 16;
    charReads = 0;
    scanner.setDensity("C");
    while (!scanner.step(2, "playing")) clock.t += 16;
    expect(charReads).toBeGreaterThan(0);
  });
});

describe("the whole page (ADR-024, decision 6)", () => {
  const withChrome = () => {
    const p = page(5);
    const header = p.doc.createElement("header");
    const menu = p.doc.createElement("p");
    menu.textContent = "Main menu and tools";
    header.appendChild(menu);
    p.doc.body.insertBefore(header, p.root);
    const hidden = p.doc.createElement("p"); // a laid-out hidden menu (Vector's tools): no surfaces
    hidden.textContent = "Related changes";
    hidden.style.visibility = "hidden";
    p.doc.body.insertBefore(hidden, p.root);
    const footer = p.doc.createElement("p");
    footer.textContent = "This page was last edited";
    p.doc.body.appendChild(footer);
    return p;
  };

  it("scans the article first, and the rest of the body only once playable, numbered apart", () => {
    const { win, doc, root } = withChrome();
    const clock = { t: 0 };
    const scanner = createPageScanner({ doc, win, root, body: doc.body, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => 0.01) });
    const steps = (phase: "loading" | "playing") => {
      for (let f = 0; f < 5000; f++) {
        const done = scanner.step(4, phase);
        clock.t += 16;
        if (done || (phase === "loading" && scanner.restStarted)) return done;
      }
      throw new Error("never finished");
    };
    expect(steps("loading")).toBe(false); // the article is done; the rest waits
    const article = scanner.levelInput().platforms.filter((p) => p.kind === "line");
    expect(article.length).toBeGreaterThan(0);
    expect(article.every((p) => p.blockId < REST_BLOCK_BASE)).toBe(true);
    expect(scanner.step(4, "loading")).toBe(false);
    expect(scanner.levelInput().platforms.filter((p) => p.kind === "line")).toHaveLength(article.length); // nothing more while loading

    scanner.takeNew();
    expect(steps("playing")).toBe(true);
    const rest = scanner.takeNew().filter((p) => p.blockId >= REST_BLOCK_BASE);
    expect(new Set(rest.map((p) => p.blockId)).size).toBe(2); // the header's paragraph and the footer's, never the article's again
    expect(scanner.levelInput().platforms.filter((p) => p.kind === "line")).toHaveLength(article.length + rest.length);

    // S12: a platform's block as a BlockRef and back, the article's only (a run resolves against the article).
    const first = article[0]!;
    const ref = scanner.blockRefOf(first.blockId)!;
    expect(ref.quote).toBe("Paragraph 0 Paragraph 0 ");
    expect(scanner.blockIdOf(ref)).toBe(first.blockId);
    expect(scanner.blockIdOf({ ...ref, ord: 77 })).toBe(first.blockId); // a block is its text hash and copy
    expect(scanner.blockIdOf({ ...ref, fp: ref.fp + 1 })).toBeNull();
    expect(scanner.blockRefOf(rest[0]!.blockId)).toBeNull();
    expect(scanner.blockRefOf(-1)).toBeNull();

    // M2 G1: outside the article, a block by its element (the rest's only), and its structural path.
    const footerId = rest.find((p) => scanner.elementOfBlock(p.blockId)?.textContent === "This page was last edited")!.blockId;
    const footer = scanner.elementOfBlock(footerId)!;
    expect(scanner.blockIdOfElement(footer)).toBe(footerId);
    expect(scanner.elementOfBlock(first.blockId)).toBeNull();
    expect(scanner.blockIdOfElement(root)).toBeNull();
    const path = structuralPath(doc, footer)!;
    expect(path).toBe(`body > *:nth-child(${doc.body.children.length})`);
    expect(elementAtPath(doc, path)).toBe(footer);
    expect(elementAtPath(doc, "body > p")).toBeNull(); // not the path form
    expect(structuralPath(doc, doc.body)).toBeNull();
  });

  it("without a body, is the article's scanner", () => {
    const { win, doc, root } = withChrome();
    const clock = { t: 0 };
    const scanner = createPageScanner({ doc, win, root, body: null, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => 0.01) });
    let done = false;
    for (let f = 0; f < 5000 && !done; f++, clock.t += 16) done = scanner.step(4, "loading");
    expect(done).toBe(true);
    expect(scanner.levelInput().platforms.every((p) => p.blockId < REST_BLOCK_BASE)).toBe(true);
  });
});

describe("a solid's source element (B2-05: a ledge is its element, not its coordinates)", () => {
  const scan = (scanner: ReturnType<typeof createScanner>, clock: { t: number }) => {
    for (let f = 0; f < 5000 && !scanner.step(5); f++) clock.t += 16;
  };
  const withImage = (p: ReturnType<typeof page>, top: number) => {
    const img = p.doc.createElement("img");
    (img as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () =>
      ({ top, bottom: top + 100, left: 50, right: 250, width: 200, height: 100, x: 50, y: top }) as DOMRect;
    p.root.appendChild(img);
    return img;
  };

  it("keeps an element's source through a rescan; another element in the same place gets a new one", () => {
    const p = page(2);
    const clock = { t: 0 };
    const a = withImage(p, 1000);
    withImage(p, 1500);
    const scanner = createScanner({ doc: p.doc, win: p.win, root: p.root, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => 0.01) });
    scan(scanner, clock);
    const first = scanner.levelInput().solids.map((s) => [s.y, s.source]);
    expect(first).toHaveLength(2);
    expect(new Set(first.map(([, s]) => s)).size).toBe(2);
    expect(first.every(([, s]) => typeof s === "number")).toBe(true);

    scanner.rescan();
    scan(scanner, clock);
    expect(scanner.levelInput().solids.map((s) => [s.y, s.source])).toEqual(first);

    a.remove();
    withImage(p, 1000); // a stranger where the first image was
    scanner.rescan();
    scan(scanner, clock);
    const after = new Map(scanner.levelInput().solids.map((s) => [s.y, s.source]));
    expect(after.get(1500)).toBe(new Map(first as [number, number][]).get(1500));
    expect(after.get(1000)).not.toBe(new Map(first as [number, number][]).get(1000));
  });
});

describe("a full scan prunes dead source references (R4, finding 9)", () => {
  it("control: a scan with every element in place keeps every reference; a scan after one left drops it, once the scan is done", async () => {
    const { resetSources, sourceCount, sourceOf } = await import("../src/index.js");
    resetSources();
    const { win, doc, root } = page(4);
    const clock = { t: 0 };
    const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout: fakeLayout(clock, () => 0.03) });
    while (!scanner.step(2)) clock.t += 16;
    const paragraphs = [...root.querySelectorAll("p")];
    for (const p of paragraphs) sourceOf(p); // as the level's solids and lines do
    const kept = sourceCount();
    expect(kept).toBeGreaterThanOrEqual(paragraphs.length);
    scanner.rescan();
    while (!scanner.step(2)) clock.t += 16;
    expect(sourceCount()).toBe(kept);
    // One paragraph leaves the page; the next full scan drops its reference, when it finishes.
    paragraphs[0]!.remove();
    scanner.rescan();
    expect(sourceCount()).toBe(kept);
    while (!scanner.step(2)) clock.t += 16;
    expect(sourceCount()).toBe(kept - 1);
  });
});

describe("big text on its ink (Section 5.5, amended)", () => {
  /** A 220 px heading over body paragraphs; the heading's line box is 258 px tall (the font's ascent plus descent), the body's 16. */
  const scan = (ink: boolean) => {
    const win = new Window({ url: "https://en.wikipedia.org/wiki/X", width: 1280, height: 800 });
    const doc = win.document as unknown as Document;
    const root = doc.createElement("div");
    root.className = "mw-parser-output";
    const h = doc.createElement("h2");
    h.textContent = "STONE";
    root.appendChild(h);
    for (let i = 0; i < 3; i++) {
      const p = doc.createElement("p");
      p.textContent = `Paragraph ${i} `.repeat(10);
      root.appendChild(p);
    }
    doc.body.appendChild(root);
    const tops = new Map<Node, number>();
    let next = 0;
    const layout: TextLayout = {
      fragments: (node) => {
        const big = node.parentElement?.tagName === "H2";
        const n = (node.nodeValue ?? "").length;
        if (!tops.has(node)) { tops.set(node, next); next += big ? 260 : Math.ceil(n / 40) * 20; }
        const top = tops.get(node)!;
        return big ? [{ left: 0, right: 600, top, bottom: top + 258 }]
          : Array.from({ length: Math.ceil(n / 40) }, (_, i) => ({ left: 0, right: Math.min(40, n - i * 40) * 8, top: top + i * 20, bottom: top + i * 20 + 16 }));
      },
      charBox: () => null,
      contentBoxes: () => [],
    };
    const measure: InkMeasure = {
      fontOf: (el) => ({ font: el.tagName === "H2" ? "220px serif" : "16px serif", transform: "none", smallCaps: false }),
      ready: () => true,
      // Capitals 0.69 em under a 0.917 em ascent: 50 px of air above STONE at 220 px.
      measure: (f) => { const s = parseFloat(f.font); return { fontAscent: s * 0.917 + 4, fontDescent: s * 0.219 + 4, inkAscent: s * 0.69, inkDescent: 0 }; },
    };
    const scanner = createScanner({ doc, win: win as unknown as globalThis.Window, root, density: "A", now: () => 0, layout, ...(ink ? { ink: createInk(measure, { minPx: 24 }) } : {}) });
    while (!scanner.step(1000)) { /* the whole page */ }
    return scanner.levelInput().platforms;
  };

  it("the 220 px line's surface lies on its capitals, within 3 px above them, never below; body text is unchanged", () => {
    const trimmed = scan(true), plain = scan(false);
    const head = trimmed.find((p) => p.charStart === 0)!;
    const before = plain.find((p) => p.charStart === 0)!;
    const inkTop = before.y + (220 * 0.917 + 4) - 220 * 0.69; // the rect's top plus the air above the capitals
    expect(head.y).toBeLessThanOrEqual(inkTop);
    expect(inkTop - head.y).toBeLessThanOrEqual(3);
    // Byte-identical but for `source`, a number per element counted across every scan (two pages here).
    const body = (ps: typeof plain) => JSON.stringify(ps.filter((p) => p.charStart !== 0).map(({ source: _s, ...p }) => p));
    expect(body(trimmed)).toBe(body(plain));
    expect(trimmed.length).toBe(plain.length);
  });
});
