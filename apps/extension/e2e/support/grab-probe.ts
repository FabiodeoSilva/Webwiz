// Loaded into a captured page by classifier.spec.ts (bundled there, never shipped):
// what a grab would lift at points on headings, images, links and paragraph words,
// with content's real rules, and points where nothing may be lifted.
import { contentRoot, createClassifier, liftableAt, readPage, type GrabTarget } from "@webwiz/adapters";
import { CLASSIFIER_RULES } from "@webwiz/content";

type Case = { want: GrabTarget["kind"] | null; what: string; el: Element; text?: string };
type Failure = { what: string; want: string | null; got: string | null; text: string | undefined; gotText: string | null | undefined };

const root = contentRoot(document) as Element;
const reading = readPage(root);
const classifier = createClassifier(CLASSIFIER_RULES);

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const visible = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
/** Is the element the topmost thing at a client point (not covered by a sticky header, a float)? */
const onTop = (el: Element, x: number, y: number) => {
  const top = document.elementFromPoint(x, y);
  return top !== null && (top === el || el.contains(top));
};

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const probe = {
  run(perKind: number, seed: number) {
    const rnd = seeded(seed);
    const pick = <T>(xs: T[], n: number) => {
      const copy = [...xs];
      const out: T[] = [];
      while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rnd() * copy.length), 1)[0]!);
      return out;
    };
    const inBlocks = (el: Element) => reading.blocks.some((b) => b.spans?.some((s) => el.contains(s.node)));
    const cases: Case[] = [];
    for (const h of pick([...root.querySelectorAll("h2, h3")].filter((e) => visible(e) && inBlocks(e)), perKind)) cases.push({ want: "heading", what: "heading", el: h, text: norm(h.textContent) });
    // An image is liftable when a block holds it (its figure); a multi-image template isn't a block in normalization v1.
    const inBlock = (el: Element) => reading.blocks.some((b) => (b.el as Element | undefined)?.contains(el));
    for (const img of pick([...root.querySelectorAll("figure img, .thumb img, .infobox img")].filter((e) => visible(e) && (e as HTMLImageElement).width >= 20), perKind))
      cases.push(inBlock(img) ? { want: "image", what: "image", el: img } : { want: null, what: "image outside every block", el: img });
    for (const a of pick([...root.querySelectorAll("p a[href]")].filter((e) => visible(e) && inBlocks(e) && !e.closest("sup")), perKind)) cases.push({ want: "link", what: "link in a paragraph", el: a, text: norm(a.textContent) });
    for (const a of pick([...root.querySelectorAll("sup.reference a")].filter(visible), perKind)) cases.push({ want: null, what: "citation marker", el: a });
    for (const a of pick([...root.querySelectorAll(".mw-editsection a")].filter(visible), perKind)) cases.push({ want: null, what: "edit link", el: a });
    for (const a of pick([...document.querySelectorAll(".navbox a, #mw-panel a, .vector-menu a, header a")].filter(visible), perKind)) cases.push({ want: null, what: "outside the article", el: a });

    const failures: Failure[] = [];
    const counts: Record<string, number> = {};
    const skipped: Record<string, number> = {};
    const test = (c: Case, x: number, y: number, wantText?: string) => {
      const got = liftableAt(reading, classifier, root, { x: x + scrollX, y: y + scrollY }, "element");
      counts[c.what] = (counts[c.what] ?? 0) + 1;
      const okKind = (got?.kind ?? null) === c.want;
      const okText = c.want === null || c.want === "image" || norm(got?.text) === wantText;
      const okBox = !got || (x + scrollX >= got.box.x - 1 && x + scrollX <= got.box.x + got.box.w + 1 && y + scrollY >= got.box.y - 1 && y + scrollY <= got.box.y + got.box.h + 1);
      if (!okKind || !okText || !okBox) failures.push({ what: c.what + (okBox ? "" : " (point outside the box)"), want: c.want, got: got?.kind ?? null, text: wantText, gotText: got?.text });
    };
    for (const c of cases) {
      c.el.scrollIntoView({ block: "center", inline: "center" });
      const range = document.createRange();
      range.selectNodeContents(c.el);
      const r = (c.el.localName === "img" ? [c.el.getBoundingClientRect()] : [...range.getClientRects()]).find((q) => q.width > 2 && q.height > 2);
      if (!r) {
        skipped[c.what] = (skipped[c.what] ?? 0) + 1;
        continue;
      }
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (!onTop(c.el, x, y)) {
        skipped[c.what] = (skipped[c.what] ?? 0) + 1;
        continue;
      }
      test(c, x, y, c.text);
    }

    // Paragraph words: a letter of a word, and the space after it.
    const paragraphs = reading.blocks.filter((b) => (b.el as Element | undefined)?.localName === "p" && b.text.length > 40);
    const segmenter = new Intl.Segmenter("en", { granularity: "word" });
    for (const block of pick(paragraphs, perKind)) {
      const words = [...segmenter.segment(block.text)].filter((s) => s.isWordLike);
      const word = words[Math.floor(rnd() * words.length)];
      if (!word) continue;
      const host = block.el as Element;
      // The word's first text node character: find it through a DOM range over the paragraph's text.
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      let found: { node: Text; k: number } | null = null;
      for (let n = walker.nextNode() as Text | null; n && !found; n = walker.nextNode() as Text | null) {
        if (n.parentElement?.closest("a, sup, h2, h3")) continue;
        // The whole word, not a substring of another ("a" in "Automatic").
        const seg = [...segmenter.segment(n.nodeValue ?? "")].find((s) => s.isWordLike && s.segment === word.segment);
        if (seg) found = { node: n, k: seg.index };
      }
      if (!found) continue;
      const range = document.createRange();
      range.setStart(found.node, found.k);
      range.setEnd(found.node, found.k + word.segment.length);
      (found.node.parentElement as Element).scrollIntoView({ block: "center" });
      const r = [...range.getClientRects()].find((q) => q.width > 1);
      if (!r) continue;
      const c: Case = { want: "word", what: "paragraph word", el: found.node.parentElement as Element };
      if (!onTop(c.el, r.left + r.width / 2, r.top + r.height / 2)) {
        skipped[c.what] = (skipped[c.what] ?? 0) + 1;
        continue;
      }
      test(c, r.left + r.width / 2, r.top + r.height / 2, word.segment);
      // The space right after the word, when there is one in the same text node.
      if ((found.node.nodeValue ?? "")[found.k + word.segment.length] === " ") {
        range.setStart(found.node, found.k + word.segment.length);
        range.setEnd(found.node, found.k + word.segment.length + 1);
        const s = [...range.getClientRects()].find((q) => q.width > 1);
        if (s) test({ want: null, what: "space between words", el: c.el }, s.left + s.width / 2, s.top + s.height / 2);
      }
    }
    return { counts, skipped, failures };
  },
};

(globalThis as { __grabProbe?: typeof probe }).__grabProbe = probe;
