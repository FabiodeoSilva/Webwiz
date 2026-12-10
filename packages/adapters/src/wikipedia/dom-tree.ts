// The live page → protocol's DOM-free tree (ADR-001: normalization reads markup
// only). Elements and text nodes carry references to the real DOM nodes, so
// blocks point back to their elements and spans to their text nodes.
//
// The tree is lazy: each field is read from the DOM when normalization first
// looks at it, and children are converted then too, so a scan's slices spread
// the walk over the DOM (ruling 4 on the week 2 report). One small object per
// node, getters on the prototype: the scan allocates little, so garbage
// collection doesn't land in its frames.
import type { NormNode } from "@webwiz/protocol";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

const NO_CLASSES: string[] = [];

class LazyElement {
  readonly type = "element" as const;
  #tag: string | null = null;
  #classes: string[] | null = null;
  #attrs: Record<string, string> | null = null;
  #children: NormNode<Node>[] | null = null;
  constructor(
    readonly ref: Element,
    readonly skip: Element | null,
  ) {}
  get tag(): string {
    return (this.#tag ??= this.ref.tagName.toLowerCase());
  }
  get classes(): string[] {
    // From the attribute, split like the browser's classList, on ASCII whitespace only
    // (not U+00A0): most elements have none, and they share one empty list (the
    // normalizer reads classes on every element).
    if (this.#classes === null) {
      const value = this.ref.getAttribute("class");
      this.#classes = value ? value.split(/[\t\n\f\r ]+/).filter(Boolean) : NO_CLASSES;
    }
    return this.#classes;
  }
  get attrs(): Record<string, string> {
    if (this.#attrs === null) {
      this.#attrs = {};
      // The only attributes normalization reads, for figure keys: a link's href, an
      // image's src (the stored file's name) and a lazy image's data-src (the same
      // URL before it loads, on the mobile skin's placeholder). Read as written, like
      // the HTML parse.
      const href = this.ref.getAttribute("href");
      if (href !== null) this.#attrs["href"] = href;
      const src = this.tag === "img" ? this.ref.getAttribute("src") : null;
      if (src !== null) this.#attrs["src"] = src;
      const lazy = this.tag === "img" || this.tag === "span" ? this.ref.getAttribute("data-src") : null;
      if (lazy !== null) this.#attrs["data-src"] = lazy;
    }
    return this.#attrs;
  }
  get children(): NormNode<Node>[] {
    if (this.#children === null) {
      const children: NormNode<Node>[] = [];
      for (let child = this.ref.firstChild; child; child = child.nextSibling) {
        if (child === this.skip) continue; // the subtree another reading covers (ADR-024, decision 6)
        const c = convert(child, this.skip);
        if (c) children.push(c);
      }
      this.#children = children;
    }
    return this.#children;
  }
}

const convert = (node: Node, skip: Element | null): NormNode<Node> | null => {
  if (node.nodeType === TEXT_NODE) return { type: "text", text: node.nodeValue ?? "", ref: node };
  if (node.nodeType !== ELEMENT_NODE) return null; // comments and the like carry no text
  return new LazyElement(node as Element, skip);
};

/** The tree under `root`; with `skip`, without that element and everything in it (the rest of the page around the article). */
export const toNormTree = (root: Element, skip: Element | null = null): NormNode<Node> => new LazyElement(root, skip);
