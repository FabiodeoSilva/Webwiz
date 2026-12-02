import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import type { NormNode } from "../../src/index.js";

type P5Node = DefaultTreeAdapterMap["childNode"] | DefaultTreeAdapterMap["document"];

let textCounter = 0;
/** Elements inside a reference list get the ref "references>tag" (S5 compares those lists as sets). */
const toNorm = (node: P5Node, inReferences = false): NormNode<string> | null => {
  // Text nodes get a ref too ("#text-N"), for testing spans.
  if (node.nodeName === "#text") return { type: "text", text: (node as { value: string }).value, ref: `#text-${textCounter++}` };
  if (!("tagName" in node)) return null; // comments, doctype
  const attrs: Record<string, string> = {};
  for (const a of node.attrs) attrs[a.name] = a.value;
  const classes = (attrs["class"] ?? "").split(/[\t\n\f\r ]+/).filter(Boolean); // ASCII whitespace, like classList
  const inside = inReferences || (node.tagName === "ol" && classes.includes("references"));
  const children = node.childNodes.map((c) => toNorm(c, inside)).filter((c): c is NormNode<string> => c !== null);
  return {
    type: "element",
    tag: node.tagName,
    classes,
    attrs,
    children,
    ref: inReferences ? `references>${node.tagName}` : node.tagName, // tests only need to see which element a block came from
  };
};

const findContentRoot = (node: P5Node): P5Node | null => {
  if ("attrs" in node && node.attrs.some((a) => a.name === "class" && a.value.split(/[\t\n\f\r ]+/).includes("mw-parser-output"))) {
    return node;
  }
  for (const child of "childNodes" in node ? node.childNodes : []) {
    const found = findContentRoot(child as P5Node);
    if (found) return found;
  }
  return null;
};

const findById = (node: P5Node, id: string): P5Node | null => {
  if ("attrs" in node && node.attrs.some((a) => a.name === "id" && a.value === id)) return node;
  for (const child of "childNodes" in node ? node.childNodes : []) {
    const found = findById(child as P5Node, id);
    if (found) return found;
  }
  return null;
};

/**
 * Parse a page and return its article content root as a NormNode tree: the
 * `.mw-parser-output` inside `#mw-content-text`, else the first one (as the
 * adapter's contentRoot does; a real page has others, in its site notice).
 */
export const contentTree = (html: string): NormNode<string> => {
  const doc = parse(html);
  const content = findById(doc, "mw-content-text");
  const root = (content && findContentRoot(content)) ?? findContentRoot(doc);
  if (!root) throw new Error("No .mw-parser-output element in the page");
  const tree = toNorm(root as DefaultTreeAdapterMap["childNode"]);
  if (!tree) throw new Error("Content root is not an element");
  return tree;
};
