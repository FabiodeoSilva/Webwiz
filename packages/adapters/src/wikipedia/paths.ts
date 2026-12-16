// Structural paths (ADR-024, decision 6 and amendment 1): an element named by its
// child positions from `body`, the form holes hide by and ghost runs anchor to
// outside the article. Reads the DOM tree, never layout.
import { HOLE_SELECTOR } from "@webwiz/protocol";

/**
 * `body > *:nth-child(i) > …` for `el`; null for `body`, anything outside it, too deep,
 * or when the document has another `body` element. Exact by construction (H2): each
 * `>` step picks one child, so the path names only `el` once `body` is the only one,
 * with no query over the document (the holes remake paths on every site change).
 */
export const structuralPath = (doc: Document, el: Element): string | null => {
  const root = doc.body;
  if (!root?.contains(el) || el === root) return null;
  if (doc.getElementsByTagName("body").length !== 1) return null;
  const steps: string[] = [];
  for (let e: Element = el; e !== root; e = e.parentElement!) {
    if (!e.parentElement || steps.length === 64) return null;
    let i = 1;
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) i++;
    steps.push(`*:nth-child(${i})`);
  }
  const path = `body > ${steps.reverse().join(" > ")}`;
  return HOLE_SELECTOR.test(path) ? path : null;
};

/** The element a structural path names in `doc`, or null (a path that doesn't have the form finds nothing). */
export const elementAtPath = (doc: Document, path: string): Element | null => (HOLE_SELECTOR.test(path) ? doc.querySelector(path) : null);
