// The live page → protocol's DOM-free tree (ADR-001: normalization reads markup
// only). Elements and text nodes carry references to the real DOM nodes, so
// blocks point back to their elements and spans to their text nodes.
import type { NormNode } from "@webwiz/protocol";

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

export const toNormTree = (root: Element): NormNode<Node> => {
  const convert = (node: Node): NormNode<Node> | null => {
    if (node.nodeType === TEXT_NODE) return { type: "text", text: node.nodeValue ?? "", ref: node };
    if (node.nodeType !== ELEMENT_NODE) return null; // comments and the like carry no text
    const el = node as Element;
    const attrs: Record<string, string> = {};
    const href = el.getAttribute("href");
    if (href !== null) attrs["href"] = href; // the only attribute normalization reads (figure keys)
    const children: NormNode<Node>[] = [];
    for (const child of Array.from(el.childNodes)) {
      const c = convert(child);
      if (c) children.push(c);
    }
    return { type: "element", tag: el.tagName.toLowerCase(), classes: Array.from(el.classList), attrs, children, ref: el };
  };
  return convert(root) as NormNode<Node>;
};
