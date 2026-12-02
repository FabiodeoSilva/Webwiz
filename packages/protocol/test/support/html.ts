import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import type { NormNode } from "../../src/index.js";

type P5Node = DefaultTreeAdapterMap["childNode"] | DefaultTreeAdapterMap["document"];

let textCounter = 0;
const toNorm = (node: P5Node): NormNode<string> | null => {
  // Text nodes get a ref too ("#text-N"), for testing spans.
  if (node.nodeName === "#text") return { type: "text", text: (node as { value: string }).value, ref: `#text-${textCounter++}` };
  if (!("tagName" in node)) return null; // comments, doctype
  const attrs: Record<string, string> = {};
  for (const a of node.attrs) attrs[a.name] = a.value;
  const children = node.childNodes.map(toNorm).filter((c): c is NormNode<string> => c !== null);
  return {
    type: "element",
    tag: node.tagName,
    classes: (attrs["class"] ?? "").split(/\s+/).filter(Boolean),
    attrs,
    children,
    ref: node.tagName, // tests only need to see which element a block came from
  };
};

const findContentRoot = (node: P5Node): P5Node | null => {
  if ("attrs" in node && node.attrs.some((a) => a.name === "class" && a.value.split(/\s+/).includes("mw-parser-output"))) {
    return node;
  }
  for (const child of "childNodes" in node ? node.childNodes : []) {
    const found = findContentRoot(child as P5Node);
    if (found) return found;
  }
  return null;
};

/** Parse a page and return its article content root (`.mw-parser-output`) as a NormNode tree. */
export const contentTree = (html: string): NormNode<string> => {
  const root = findContentRoot(parse(html));
  if (!root) throw new Error("No .mw-parser-output element in the page");
  const tree = toNorm(root as DefaultTreeAdapterMap["childNode"]);
  if (!tree) throw new Error("Content root is not an element");
  return tree;
};
