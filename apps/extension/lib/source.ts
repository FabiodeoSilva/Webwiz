// Source identity (decision record after #161, finding 6): what a live word was read
// from, kept so a break can check it's still there without reading layout. Matching
// text alone never authorizes a break: the exact nodes must still be in the page and
// still the containers of the word's ranges, no range collapsed, the text unchanged
// code unit for code unit, and the geometry generation the one it was measured in.
import { structuralPath, textPieces, type FrameWidths, type GrabTarget, type Reading } from "@webwiz/adapters";
import type { Interval, Ledger } from "./ledger";

import { textSourceIntact, type TextSourceRecord } from "./text-source";
export { recordSource, type TextSourceRecord } from "./text-source";

/** A uniformly painted horizontal stroke. Fractional span survives reflow. */
export type RuleSourceRecord = {
  kind: "rule";
  el: Element;
  selector: string;
  from: number;
  to: number;
  color: string;
  /** A border side instead of an empty HR. */
  side?: "top" | "bottom";
  thickness?: number;
  generation: number;
};
export type ImageSourceRecord = {
  kind: "image";
  el: HTMLImageElement;
  selector: string;
  src: string;
  generation: number;
  group: string;
  count: number;
  u: number; v: number; du: number; dv: number;
  whole: { x: number; y: number; w: number; h: number };
};
export type PaintLayer = "background" | "top" | "right" | "bottom" | "left";
export type PaintSourceRecord = {
  kind: "paint";
  el: HTMLElement;
  selector: string;
  layer: PaintLayer;
  /** A solid horizontal stroke, not a rectangular panel. */
  stroke?: boolean;
  /** Measured uniform frame, corners allocated to horizontal strokes. */
  frame?: FrameWidths;
  collision?: "solid" | "rule";
  sourceId: number;
  color: string;
  generation: number;
  group: string;
  count: number;
  whole: { x: number; y: number; w: number; h: number };
  /**
   * P3 B3: a border side's segment, as a rule's (`index` of `count` along its side), and the
   * element's mask grid: `across` segments on its horizontal sides, `down` on its vertical ones.
   */
  segment?: { index: number; count: number; grid: { across: number; down: number } };
};
export type SourceRecord = TextSourceRecord | RuleSourceRecord | ImageSourceRecord | PaintSourceRecord;
export const isPaintSource = (s: SourceRecord): s is PaintSourceRecord => "kind" in s && s.kind === "paint";
/** A border side's segment (P3 B3): matter like a rule's, one hole each, not a whole-surface cohort. */
export const isSidePaint = (s: SourceRecord): s is PaintSourceRecord & { segment: NonNullable<PaintSourceRecord["segment"]> } =>
  "kind" in s && s.kind === "paint" && s.segment !== undefined;
export const isSurfaceSource = (s: SourceRecord): s is ImageSourceRecord | PaintSourceRecord => isImageSource(s) || (isPaintSource(s) && !isSidePaint(s));
export const emptyPaintBox = (el: HTMLElement) => el.childNodes.length === 0;
export const isRuleSource = (s: SourceRecord): s is RuleSourceRecord => "kind" in s && s.kind === "rule";
export const isImageSource = (s: SourceRecord): s is ImageSourceRecord => "kind" in s && s.kind === "image";


/** Whether the word is still exactly what was read (DOM only: no layout read, no normalization). */
export const sourceIntact = (s: SourceRecord, generation: number): boolean => {
  if (s.generation !== generation) return false;
  if (isPaintSource(s)) return s.el.isConnected && structuralPath(s.el.ownerDocument, s.el) === s.selector && (s.layer !== "background" || emptyPaintBox(s.el));
  if (isImageSource(s)) return s.el.isConnected && s.el.complete && (s.el.currentSrc || s.el.src) === s.src && structuralPath(s.el.ownerDocument, s.el) === s.selector;
  if (isRuleSource(s)) return s.el.isConnected && (s.side !== undefined || s.el.localName === "hr") && structuralPath(s.el.ownerDocument, s.el) === s.selector;
  return textSourceIntact(s, generation);
};

/**
 * The atoms the engine may break off this step (finding 1): live words whose source
 * checks pass and whose interval no other owner holds, while our sheet is there to hide
 * them. `failed`: words whose own checks failed (the zone is read again).
 */
export const admissibleOf = (
  live: Iterable<{ key: string; interval: Interval; source: SourceRecord }>,
  o: { ledger: Pick<Ledger, "ownerOf">; sheet: boolean; generation: number },
): { admissible: Set<string>; failed: string[] } => {
  const admissible = new Set<string>();
  const failed: string[] = [];
  if (!o.sheet) return { admissible, failed };
  for (const w of live) {
    if (!sourceIntact(w.source, o.generation)) failed.push(w.key);
    else if (o.ledger.ownerOf(w.interval) === null) admissible.add(w.key);
  }
  return { admissible, failed };
};

// A room grant authorizes an action, not whatever now occupies its old DOM
// position. Capture source identity before the request; revalidate before masks.
export const captureGrabSource = (target: GrabTarget, reading: Reading, root: Element): (() => boolean) => {
  const el=target.el;
  const link = target.kind === "link" ? el.closest("a[href]") : null;
  const href = link?.getAttribute("href");
  const connected = () => el.isConnected && root.contains(el) && el.ownerDocument === reading.doc &&
    (target.kind !== "link" || (!!link && el.closest("a[href]") === link && link.getAttribute("href") === href));
  if (target.kind==="image") {
    const img=el as HTMLImageElement;
    const src=img.currentSrc || img.src;
    const requested=img.getAttribute("src"), srcset=img.getAttribute("srcset");
    return ()=>connected() && (img.currentSrc || img.src)===src &&
      img.getAttribute("src")===requested && img.getAttribute("srcset")===srcset;
  }
  if (target.word) {
    const parts=textPieces(reading,target.anchor,target.word.start,target.word.end);
    const nodes=parts.map(p=>({node:p.node,text:p.node.data,parent:p.node.parentNode}));
    // Capture exact node contents, not a live Range that can silently retarget.
    return ()=>connected() && nodes.length>0 && nodes.every(n=>
      n.node.isConnected && n.node.parentNode===n.parent && el.contains(n.node) && n.node.data===n.text);
  }
  // Whole-element text: every text node under it, by identity, not just the same
  // string (a descendant replaced with identical text leaves a stale reading).
  const walker=el.ownerDocument.createTreeWalker(el,4 /* NodeFilter.SHOW_TEXT */);
  const nodes:{node:Text;text:string;parent:Node|null}[]=[];
  for (let n=walker.nextNode(); n; n=walker.nextNode()) nodes.push({node:n as Text,text:(n as Text).data,parent:n.parentNode});
  const text=el.textContent;
  return ()=>connected() && el.textContent===text && nodes.every(n=>
    n.node.isConnected && n.node.parentNode===n.parent && el.contains(n.node) && n.node.data===n.text);
};
