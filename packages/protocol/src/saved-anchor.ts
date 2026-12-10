// A saved anchor (ADR-001's saved anchors; M1 PR G): what a save stores about where
// an item came from, from the reading it was made in. Pure, like the resolver.
import { NORM_VERSION } from "./normalize.js";
import { anchorContext, type BlockTable } from "./resolve.js";
import type { Anchor, PageRef, SavedSource } from "./types.js";

/**
 * The page and revision, `normVersion`, the anchor with its block's copies (on every
 * saved ref, 1 included) and, for a spot in text, the context around it. `block` is
 * the anchor's block in `table`'s reading.
 */
export const savedSource = (page: PageRef, anchor: Anchor, block: { readonly text: string }, table: BlockTable): SavedSource => {
  const saved = { ...anchor, block: { ...anchor.block, copies: Math.max(1, table.copiesOf(block.text)) } };
  const base = { lang: page.lang, pageId: page.pageId, rev: page.rev, normVersion: NORM_VERSION };
  return saved.kind === "text" ? { ...base, anchor: saved, context: anchorContext(block.text, saved.offset) } : { ...base, anchor: saved };
};
