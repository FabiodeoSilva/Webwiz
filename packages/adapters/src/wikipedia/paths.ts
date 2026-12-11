// Structural paths (ADR-024, decision 6 and amendment 1): an element named by its
// child positions from `body`, the form holes hide by and ghost runs anchor to
// outside the article. Reads the DOM tree, never layout.
import { HOLE_SELECTOR } from "@webwiz/protocol";

/** `body > *:nth-child(i) > …` for `el`, checked to match exactly it; null for `body`, anything outside it, or too deep. */
export const structuralPath = (doc: Document, el: Element): string | null => {
  const root = doc.body;
  if (!root?.contains(el) || el === root) return null;
  const steps: string[] = [];
  for (let e: Element = el; e !== root; e = e.parentElement!) {
    if (!e.parentElement) return null;
    steps.unshift(`*:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`);
  }
  const path = `body > ${steps.join(" > ")}`;
  if (!HOLE_SELECTOR.test(path)) return null;
  const found = doc.querySelectorAll(path);
  return found.length === 1 && found[0] === el ? path : null;
};

/** The element a structural path names in `doc`, or null (a path that doesn't have the form finds nothing). */
export const elementAtPath = (doc: Document, path: string): Element | null => (HOLE_SELECTOR.test(path) ? doc.querySelector(path) : null);
