// A grab spans an authority round trip. Preserve the exact source selected at request
// time, not an anchor lookup that may resolve to another word when the reply arrives.
import { textPieces, type GrabTarget, type Reading } from "@webwiz/adapters";
import { recordSource, sourceIntact, type SourceRecord } from "./source";

export type GrabSource = {
  el: Element;
  root: Element;
  ranges: readonly Range[];
  record: SourceRecord | null;
  wholeNodes: readonly Node[] | null;
  signature: readonly (string | null)[];
  kind: GrabTarget["kind"];
};

const textNodes = (el: Element): Node[] => {
  const nodes: Node[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  return nodes;
};

const signatureOf = (el: Element, kind: GrabTarget["kind"]): (string | null)[] => {
  if (kind === "image") {
    const img = el as HTMLImageElement;
    return [img.getAttribute("src"), img.getAttribute("srcset"), img.currentSrc || img.src];
  }
  if (kind === "link") return [el.getAttribute("href"), (el as HTMLAnchorElement).href];
  return [];
};

const same = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** No layout reads. Whole-element text also keeps the identities of its descendant text nodes. */
export const captureGrabSource = (target: GrabTarget, reading: Reading, root: Element): GrabSource | null => {
  const el = target.el;
  if (!root.isConnected || !el.isConnected || !root.contains(el)) return null;
  const signature = signatureOf(el, target.kind);
  if (target.kind === "image") return { el, root, kind: target.kind, ranges: [], record: null, wholeNodes: null, signature };
  const ranges: Range[] = [];
  if (target.word) {
    for (const piece of textPieces(reading, target.anchor, target.word.start, target.word.end)) {
      // A stale normalization span may refer to a removed or shortened text node.
      if (!el.contains(piece.node) || !piece.node.isConnected || piece.start < 0 || piece.end > piece.node.length || piece.start >= piece.end) return null;
      const r = el.ownerDocument.createRange();
      r.setStart(piece.node, piece.start);
      r.setEnd(piece.node, piece.end);
      ranges.push(r);
    }
    // The target is normalized text; compare the actual selected text using the same
    // NFC/whitespace equivalence, then preserve its exact code units in recordSource.
    if (ranges.map(r => r.toString()).join("").normalize("NFC").replace(/\s+/gu, " ").trim() !== target.text) return null;
  } else {
    const r = el.ownerDocument.createRange();
    r.selectNodeContents(el);
    ranges.push(r);
  }
  if (ranges.length === 0 || ranges.some(r => r.collapsed)) return null;
  // Unlike a live physics atom, the grab can survive a layout-only epoch: its
  // geometry is re-measured at commit, so this witness has no geometry generation.
  const record = recordSource(ranges, 0);
  return { el, root, kind: target.kind, ranges, record, wholeNodes: target.word ? null : textNodes(el), signature };
};

export const grabSourceIntact = (s: GrabSource): boolean =>
  s.root.isConnected && s.el.isConnected && s.root.contains(s.el) &&
  same(s.signature, signatureOf(s.el, s.kind)) &&
  (s.wholeNodes === null || same(s.wholeNodes, textNodes(s.el))) &&
  (s.record === null || (sourceIntact(s.record, 0) && s.ranges.every(r => s.el.contains(r.startContainer) && s.el.contains(r.endContainer))));
