# Spike H2: a game-owned stylesheet for element holes

**Status:** evidence for the owner's decision. The game is unchanged and still hides elements through `scripting.insertCSS` (ADR-023). Rule 1's channels change only if the owner approves again (docs/plans/H1.md, "H2, H3 and the owner").

**Evidence:** `apps/extension/e2e/spike-h2.spec.ts`, 6 tests, run in the e2e and latency-250 builds (12 passing).

## What was tried

A constructed `CSSStyleSheet`, owned by the game's isolated world, is appended to `document.adoptedStyleSheets`. The sheet's first rule is a marker, `@layer ww-holes;`, followed by one rule per hole: the hidden element's structural path from `body` (the `HOLE_SELECTOR` form), `visibility: hidden !important`.

The game keeps a reference to the element itself, not its path. A `MutationObserver` on `body`'s subtree recomputes the path from the element after every change and rewrites the sheet with `replaceSync`. The hole closes in two cases:
- the element leaves the document;
- its path no longer matches exactly one element.

The "site" in these tests is a page-world script. It adds a gallery of three images (A, B, C) and an adopted sheet of its own, then changes the document the way a site's scripts would.

## Results

| The spike had to show | Result | Test |
|---|---|---|
| **The counterexample** | **Confirmed.** With today's mechanism (a fixed structural selector inserted with `insertCSS`), the site removing A leaves B visible and hides C. | `the counterexample: …` |
| **Tracking the original node** | **Works.** B stays hidden and nothing else is, at the page's next animation frame (read in the page world), after each of these: A removed, an element inserted above the gallery, B moved into another paragraph. That is four selectors in all, one per change. When the site removes B, the hole closes and nothing is hidden. | `tracking the node: …` |
| **Site-owned stylesheets untouched** | **Yes.** The page's linked and inline sheets keep their list, rule counts and `disabled` state. The site's own adopted sheet stays first, the same object, with the same text. Ours is appended after it. | `tracking the node: …` |
| **Ordinary cleanup** | **Exact.** Cleanup removes only our sheet from the list. The document is byte-identical while the hole is open and after cleanup (an adopted sheet is not markup). The restore gate's `pageLooks` matches, and the site's adopted sheets are the same objects. | `ordinary cleanup: …` |
| **The site removes our sheet** | **Not put back.** A per-frame check sees that the sheet is gone, closes the holes and stops observing. Several frames later the list is still the site's, and B shows. | `a site that removes our sheet: …` |
| **Abnormal lifecycle** | See the limits below. | the two `abnormal lifecycle: …` tests |

The frame claim rests on ordering: `MutationObserver` callbacks run at the microtask checkpoint after the site's task, before the next frame renders, so no frame shows the wrong element hidden. A plant that defers the rewrite by 50 ms (`setTimeout`) fails the tracking test.

**Plants.** Each of the following makes its test fail:
- no observer;
- the rewrite deferred past the frame;
- cleanup replacing the whole list;
- the sheet put back after the site removed it;
- no orphan watch;
- a sweep without the marker;
- adopting by replacing the site's list.

## Abnormal-lifecycle limits

1. **Extension update, reload or crash while a hole is open.** The sheet stays in the page: Chrome doesn't remove what an isolated world adopted when the extension goes away.
   - The old isolated world keeps running after the reload: its observer still follows the element (tested).
   - The game already polls for being orphaned (`ORPHAN_CHECK_MS`, 1 s) and tears down. With that watch, the orphaned world removes its own sheet within one check (tested at 250 ms).
   - Without the watch, the sheet stays until the page navigates.
2. **A new extension world can clean up after an old one.** The new world holds no reference, but finds the sheet by its marker and removes only that one (tested). The worker's `onInstalled` could sweep open Wikipedia tabs this way. That needs `executeScript` into those tabs, which `scripting` and the host permission already allow.
3. **Navigation and reload** drop the document and the sheet together, so there is nothing to clean.
4. **Back/forward cache.** The sheet is frozen with the page and restored with it; the game's resume then reconciles its holes. Not tested in this spike.
5. **Extension disabled or uninstalled.** Expected to match an update: the old world is orphaned and its watch cleans up. Not tested: Playwright can't disable an extension.
6. **The site can see and change our sheet.** The adopted list is shared with the page world (it reads 2 sheets while a hole is open), so a site can read our rules, which are structural paths and never page text, or drop the sheet. We never fight a drop (result 5).
7. **Cascade.** An adopted sheet is author-origin and comes after the document's sheets. A site rule with `visibility` and `!important` at a higher specificity would still win. This is the same as the `insertCSS` sheet today.
8. **Not measured:**
   - the observer's cost on a page that mutates often (the path is recomputed on every mutation);
   - the frame budget with many holes open.

   Both are needed before adoption. The obvious bound is to rewrite at most once per microtask batch, which an observer already does, and only while element holes are open.

## What changes if the owner approves

- Element holes move from the worker's `insertCSS` to the game's own adopted sheet:
  - no round trip;
  - holes follow their element across page mutations, removing the counterexample;
  - holes close when the element or the sheet is gone.
- Text holes keep the `ww-hole` highlight, which is unchanged.
- Rule 1 and ADR-023's "Options considered" row (which rejected `adoptedStyleSheets` because the page could overwrite the array) are amended to allow this one channel, with the not-put-back rule.
- The restore gate gains a check that the page's adopted list is the site's own after dismiss, and the orphan watch removes the sheet.
- The cost measurement in limit 8 comes first.
