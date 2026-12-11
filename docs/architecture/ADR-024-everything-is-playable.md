## ADR-024: Everything is playable (S1 playtest round 3)

**Status:** Accepted (owner rulings, 2026-12-09) · **Date:** 2026-12-09 · **Deciders:** Project owner, architect
**Amends:** ADR-021 decision 3 (hints), decision 5 (held item), the keys list; ADR-023 decision 5 (grab granularity) and decision 6 (image props); #83 decisions 1 and 4; extension doc Sections 5.2 (eligibility), 5.4 (scan), 5.11 (controls), 5.13 (allowlist); ADR doc week 4 ruling 1 (English only). Read with `pnpm doc "ADR-024"`.

### Context

The owner's third playtest (group 3 build). The game is entertainment first: the player expects to play with **everything they see**, on **any page**, in **any language**, with **one clear meaning per key**. Findings, with their causes in the code:

| Finding | Cause |
|---|---|
| Nothing in the footer, sidebars or nav can be grabbed | The scan root is `.mw-parser-output`; hole selectors start at `#mw-content-text` |
| Faint outlines appear while walking | ADR-021's up to 10 hints, nearest first |
| Put down drops you through the line; keys fight | Put down is crouch + E, and a crouch press also drops through (`world.ts`); throw direction comes from crouch/jump combos |
| Only words can be grabbed | ADR-023 decision 5 put the wizard on `"word"` |
| Walking on a tilted prop floats | `physics.surfaces()` uses the rotated box's bounding box top |
| A carried prop jitters while running | It's drawn from the kinematic body, a step behind the interpolated wizard |
| Holding a link, F always follows that link | F picks the nearest link to the hands, and the held prop is always nearest |
| Following a link with the mouse drops the item | The item is handed over only through `game.linkUsed`, and only once (#83 decision 1) |
| An image arrives as its file name, which can't be grabbed | #83 decision 4 |
| Images are hard to grab | Not yet diagnosed |
| Only English articles | `SEASON_EDITIONS = ["en"]`; eligibility requires `ns-0` |

### Decision

#### 1. Controls: one key, one meaning; the mouse helps near the wizard

| Input | Action |
|---|---|
| A / D (← / →) | Move |
| W / Space (↑) | Jump |
| S (↓) | Drop through the platform you stand on. Nothing else |
| E | Grab the selected target's **word** (or element); with a prop in hand, **throw** it, toward the pointer if the mouse moved in the last 2 s, else forward |
| R | **Put down**: the held prop is placed upright at the wizard's feet, resting, on the line he stands on |
| F | Follow the **page link** you touch. Never the held prop |
| V | Travel through the **held link prop** (also: click it, as built in #83) |
| Q · Tab · C · Esc | Inspect · next target · recenter · pause (unchanged) |
| Mouse, inside the reach ring | Click a **character** to grab that character; double-click to grab its word. Click while holding to throw toward the pointer |
| Mouse, outside the reach ring | The page's own mouse: clicks go to Wikipedia as usual |

- No combos: crouch + E and jump + E no longer mean anything. The controls card in the pause menu lists exactly this table.
- **The reach ring** is a circle of ours in the document layer around the wizard (radius = grab reach), taking pointer events only inside it; it's drawn faintly only while the pointer is in it. Outside it the layer stays click-through, so mouse navigation works (decision 4).
- The pointer position is read with a passive `pointermove` listener on our own layer and `window`; we never call `preventDefault` on page events outside the ring.

#### 2. One outline, not ten

ADR-021's hints are removed. One clear outline marks what E would grab (the selected target); while the pointer is in the reach ring, the character under it is outlined instead. Tab still cycles targets; the HUD still names it.

#### 3. Props: characters, slopes, steady in the hand

- **Granularity is the player's choice per grab** (decision 1): E takes the word, a click takes the character (grapheme, ADR-020 text breaks), as do elements that aren't text. `content/abilities.ts` keeps the per-class field for later classes, which may restrict it; the wizard allows `character`, `word` and `element`.
- **Tilted props are sloped surfaces.** `surfaces()` returns the prop's upper edge as one or two segments (split at the highest corner); the controller puts the feet on the segment under the foot centre. Slopes steeper than 50° can't be stood on: the wizard slides off. Tests first in `sim`.
- **A carried prop is drawn from the wizard's drawn position** every frame (same interpolation), offset above his hands; the kinematic body follows for collisions only.

#### 4. The wizard follows every navigation, with what he holds

- `activeGame.held` always holds the current item while the game is active: written through the authority when a grab is confirmed, and cleared on throw or put down. #83 decision 1 (hand over once) is reversed: `game.ready` returns it and **keeps** it.
- So any navigation inside the wiki in the same tab (a mouse click on a link, back, forward, a typed address) brings the wizard back holding it, through the relay (ADR-016). Rule 2 is unchanged: the worker still listens to no browsing events.
- Back on the item's own page, #83 decision 2 still applies (it takes its hole again), so nothing duplicates.
- **Later (M2):** a bubble showing where the wizard is when the player is on another tab or page.

#### 5. Images travel as images

`PropSnapshot` gains `img: { src, w, h }`: `src` is the image's `currentSrc`, https only, on the exact hosts of Rule 12 (`upload.wikimedia.org`, `thumb.wikimedia.org`). Additive; nothing persists until M2. An arriving image draws the image. Any prop drawn with text must be a grabbable prop like any other.

#### 6. The whole page is playable

- The scan covers the whole page body except our own layers: header, tabs, sidebars, table of contents, navboxes, footer. **The article is scanned first** (start-up gate unchanged); the rest is scanned after the game is playable, in idle slices, under the same per-frame work caps.
- Hole selectors are exact child-position paths from `body` (still validated to match exactly one element).
- **Grabbing is not a page action.** Anything visible can be grabbed and thrown: the "edit" link, the search box (as a crate), footer links. **Following a link is a page action** and stays on the allowlist (Rule 8): the edit link, account links, forms and other sites still can't be travelled through.
- **Scan units count real cost** (the start-up ruling from #77): the boxes pass counts one unit per element (it was eight), matching its measured cost. Each fixture's limit is recomputed with ADR-019's headroom rule.
- **Images:** diagnose why they're hard to grab (target choice, reach, or refusals for lack of an exact selector) and fix the cause. The target under the hands is chosen by distance to the box, not to its centre.

#### 7. Every page, every language

- **Eligible:** any page on `*.wikipedia.org` in normal view (`action-view`), every namespace, both skins. Not edit, history or diff views. While a page input (search box, form field) has focus, the game releases the keyboard.
- **Link travel:** any `/wiki/<title>` link on the same edition, in any namespace except `Special:` and `Media:`, with no query string. Other editions and other sites get the "outside the Great Library" toast.
- **Every edition:** `SEASON_EDITIONS` is removed. Words are found with `Intl.Segmenter` in the page's language (`<html lang>`), characters by grapheme. Text props keep the source's direction (`dir`).
- **Normalization is unchanged** (v1, `normVersion` 5): its code doesn't depend on the language, but its goldens are English. On other editions, saved anchors resolve **at most medium** until that edition has goldens and passes S11. No format change; the edition is already in the page identity. Special pages (page id 0) save nothing.

### Options considered

| Need | Chosen | Rejected, and why |
|---|---|---|
| Mouse grab without breaking mouse navigation | A reach ring that takes clicks only near the wizard | Capturing every click (breaks link clicks, which decision 4 relies on); a modifier key (a combo again) |
| Put down | Its own key (R) | Down + E (the conflict found) |
| Character vs word | Click = character, E = word | One setting (forces a choice the player wants per grab) |
| Following navigation | Keep the item in `activeGame` while held | Watching tab navigation in the worker (Rule 2 forbids it); a pagehide message (not delivered reliably) |
| Other languages | Play everywhere; anchors capped at medium | Waiting for per-edition goldens before anyone can play |

### Consequences

- **Easier:** everything visible is a toy; every link the player clicks keeps the game going.
- **Harder:** more scan work after start-up; a held-item write on every grab and throw (a few per minute); RTL and CJK pages in the fixtures; the controls card and locale texts change.
- **Revisit:** the where's-my-wizard bubble (M2); classes restricting granularity (before M3); per-edition goldens.

### Amendment 1 (2026-12-10, group 4 and 5 reports)

- **Special pages are playable, ephemerally.** "Every page" is the owner's ruling, so special pages (page ID 0) play too, with no page identity in the protocol: nothing is saved, recorded (no ghost runs) or anchored there, and `PageRef` keeps its minimum of 1. The game runs on a page-local identity that never leaves `game.js`. A held item can still be carried through. **Not playable:** special pages whose content is an account or settings form, by canonical name (`wgCanonicalSpecialPageName`) on a deny list in `content`: `UserLogin`, `CreateAccount`, `UserLogout`, `Preferences`, `ChangePassword`, `ChangeEmail`, `ResetPassword`, `BotPasswords`, `OAuthManageMyGrants`, `Confirmemail`. The list denies by default only these; everything else is listings and search.
- **Namespace names for every edition are data.** A build-time tool (`tools/namespaces`) fetches each edition's local names and aliases for Special (−1) and Media (−2) once, paced, with `Api-User-Agent`, into `content/namespaces.json`. Nothing is fetched at run time. The page-action gate checks every edition in the file. A link with a colon on an edition missing from the file is still refused.
- **Ghost positions outside the article** (S12's known drift) are an M2 design item: positions over the header, sidebars and footer need anchors of their own (an element path plus an offset), not the nearest article line.
- *As built (M1, plan K2):* `isEligiblePage` accepts special pages; `isSpecialPage` (`ns-special` on `<body>`) and `specialPageOf` (the canonical name from the head's config script) sit beside it in the adapter. The deny list is `CLOSED_SPECIAL_PAGES` in `content/specialPages.ts`, compared without case; it adds MediaWiki's own spellings of the same pages (`Userlogin`, `Userlogout`, `PasswordReset`, `ChangeCredentials`), and a special page whose name can't be read counts as closed. A closed page shows `toastPageClosed` and the game doesn't start. On an open special page `game.ready` carries `page: null`, `activeGame.lastPage` is `null`, no ghost recorder starts ("Race your echo" shows `toastNoEchoKept`), and an item lifted there has no `source` (`Item.source` became optional; items from articles still carry one). Props from outside the content root still never travel. The namespace table is passed to `decidePageAction` and `wikiPath` as a parameter, because `adapters` can't import `content`. `pnpm namespaces` writes `content/namespaces.json` (`{ source, generated, editions }`; names lowercased, `_` as spaces, canonical names left out because the code always blocks them). The editions list comes from enwiki's interwiki map (366 editions); the tool stops on the first failed request and writes nothing. Fixtures: `pnpm capture --special` saves `specials/en/` (Search with a query, RecentChanges, UserLogin); E2E `special.spec.ts` and the gate `test/namespaces.test.ts`.*
- *As built (M2 G1):* ghost runs are version 2: a run's table holds article blocks and elements outside the article by their structural path from `body`; positions on the header, sidebars and footer are box anchors across the element's lines plus an offset. Over the article, the air still hangs on the nearest article line. Version 1 runs are dropped, not migrated. Where a skin hides the element at the replay's width, those positions place nothing (extension doc, ADR-021 decision 8, as-built M2 G1).
- *As built (M2 S1, the owner's ruling of 2026-12-10):* the item in hand lives in the Store (`inventory` in `local`), special pages included. An item lifted on a special page is written there with no source and no page data; "nothing is saved" on a special page now reads "nothing with a page identity is saved": no anchors, no ghost runs. `special.spec` checks that the only local writes there are the Store's.

### Action items

1. [ ] P1 controls and the single outline (decisions 1–2).
2. [ ] P2 props: characters by click, sloped surfaces, steady carry (decision 3).
3. [ ] P3 travel: held item kept while held, F vs V, images as images (decisions 4–5).
4. [ ] P4 the whole page, scan units at real cost, images easy to grab (decision 6).
5. [ ] P5 every page and every language (decision 7).
