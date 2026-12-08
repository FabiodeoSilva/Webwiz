// Round-trip invariants of normalization's spans (ADR-001, "Offset map";
// ratified with a test requirement on the week 2 report). Used by the tests on
// generated trees and on every captured fixture; returns what's wrong, if anything.
import { FORMULA_CHAR, type NormBlock } from "./normalize.js";

const WS = /\s/u;

/**
 * `raw(node)` reads a span's text node as it was normalized; a formula's span (its
 * math element) is read as its one character. Empty result = every invariant holds.
 */
export const spanViolations = <R>(block: NormBlock<R>, raw: (node: R) => string): string[] => {
  if (!block.spans) return [];
  const out: string[] = [];
  const text = block.text;
  const hits = new Uint32Array(text.length);
  let last = 0;
  block.spans.forEach((span, s) => {
    const src = span.formula ? FORMULA_CHAR : raw(span.node);
    if (span.norm.length !== src.length + 1) out.push(`span ${s}: ${span.norm.length} entries for ${src.length} units`);
    for (let k = 0; k < span.norm.length; k++) {
      const at = span.norm[k] as number;
      if (at < last) out.push(`span ${s}[${k}]: goes back from ${last} to ${at}`);
      last = Math.max(last, at);
      if (at > text.length) out.push(`span ${s}[${k}]: ${at} past the text (${text.length})`);
      if (k === src.length) continue; // the end marker
      const c = src[k] as string;
      if (WS.test(c)) {
        if (at < text.length && at > 0 && text[at] !== " " && text[at - 1] !== " ") out.push(`span ${s}[${k}]: whitespace maps to "${text[at]}"`);
      } else if (text[at] !== c) {
        out.push(`span ${s}[${k}]: "${c}" maps to "${text[at] ?? "end"}"`);
      } else {
        hits[at] = (hits[at] as number) + 1;
      }
    }
  });
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== " " && hits[i] !== 1) out.push(`text[${i}] "${text[i]}" hit ${hits[i]} times`);
  }
  return out;
};
