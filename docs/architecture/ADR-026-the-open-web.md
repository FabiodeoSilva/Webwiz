## ADR-026: The open web

**Status:** Accepted (owner, 2026-12-11) · **Date:** 2026-12-11 · **Deciders:** Project owner, architect
**Amends:** CLAUDE.md Rules 8, 10 and 12; the "not in scope" lists (extension doc 1.4, plans); ADR-014 (required permissions); ADR-024 decision 7 (link travel). Read with `pnpm doc "ADR-026"`.

### Context

Web Wizard was always meant for the whole internet. The architecture scoped Season 0's first releases to Wikipedia ("sites other than Wikipedia" was out of scope from v0.1), with site adapters and in-game permission requests designed so other sites could follow. The owner now ends that scope: the game goes to every website, and following a link is the player's own choice everywhere.

### Decision

#### 1. Order

- **M3 is combat, on Wikipedia,** as planned. **M4 is the open web.** The links rule (decision 2) changes **now**; everything else here is M4.

#### 2. Links: F is the player's own click, everywhere (now)

- On the player's **F** press (never by stepping on anything), the game follows **any normal link**: an `<a href>` whose resolved URL is `http:` or `https:`, top-level navigation, like the player clicking it. Other sites, other editions, sister projects, and account or editing links on any site included.
- **Never:** pressing buttons, submitting forms, `javascript:`, `data:`, `blob:`, `mailto:` and other non-web schemes, links with `download`, and anything inside a form or an editable area. Toggles and audio stay on their own allowlist rows (M2).
- `pageActions.ts` stays the single place that decides, deny by default for everything that isn't a normal link; the page-action gate tests the new row and every "never".
- **Until M4,** a link to a site the game can't run on leaves the wizard behind: the game pauses (`activeGame` keeps the held item), and coming back (Back, or a link to Wikipedia) resumes it. A toast says so before leaving: "The wizard waits at the edge of the Library."
- This replaces the interwiki stopgap (not built) and ADR-024's "other editions and sites get the toast".

#### 3. Permissions (M4)

- **Summon anywhere without a prompt:** `activeTab` joins the required permissions. It carries no install warning, so nobody has to re-approve. `storage`, `scripting` and `https://*.wikipedia.org/*` stay.
- **Travel between sites:** the optional all-sites permission (`http://*/*`, `https://*/*`), requested once in game on the player's click ("Play on every website?"). Without it, the game runs where it was summoned and pauses when a link leaves that site, as in decision 2.
- The relay (ADR-016) is registered for the hosts the game may run on; the worker still listens to no browsing events (Rule 2).

#### 4. Sensitive sites (M4)

- **Off by default:** banking, payments, email, health portals and login or account pages. A category list in `content` (data), matched by host and page signals, never by reading form values. The player can switch a site on from the pause menu; the choice is stored per host, locally.
- **Always off:** browser pages and the Web Store (Chrome forbids them).
- On every site: the game never reads form field values and releases the keyboard while a page input has focus (as on Wikipedia).

#### 5. Pages, items and saves (M4; protocol tests first)

- **A site adapter per kind of site:** `adapters/wikipedia` stays; `adapters/web` is the generic one (eligibility, identity, blocks, the layout scan, the classifier).
- **Identity on the open web:** origin plus normalized path, local only. `Item.source` becomes a union (`wiki` as now, or `web`); the wiki form is unchanged, so no saved data migrates. Telemetry still never sees URLs (Rule 11).
- **Anchors on the open web** use the same frozen normalization but resolve at most low until a site has goldens; sites change too often to promise more.
- **Images:** a prop's image loads from the site it came from (https only), wherever it travels; under a page's content policy that blocks it, the prop shows its label. Rule 12 changes accordingly.
- **Fixtures** come only from sites whose content may be redistributed (the repo is public): MDN, Wikimedia sister projects, public-domain government sites, and our own test pages.

### Proposed amendment (architect, 2026-12-30; for the owner at M4 planning)

This comes from the outside reviewer's threat model (`docs/reviews/followup-2026-12-30.md`, §8). Nothing changes before M4 except the `download` fix, which decision 2 already requires.

- **A link isn't safe because it's http(s).** Some links log you out, unsubscribe you or carry a one-time token.
  - F follows same-site links as now.
  - A link to another site shows its destination origin first, and the player confirms it with a second F.
  - Links that look like account actions stay with the native click: logout, unsubscribe, delete or confirm in the path, or token-like query parameters (the list is data).
  - Never followed: downgrades to http, credentials in the URL, local or private network hosts.
  - After a redirect, the game is summoned again only where it has permission.
- **Permissions: per site, not every site.** `activeTab` carries summoning. Travel asks once per origin, on the player's click, with an exact scheme, host and port. This replaces the blanket all-sites permission in decision 3.
  - The relay is registered only for granted origins.
  - Revoking a permission mid-play tears the game down there.
- **Private content is text too.** A page that looks private or signed in gets no scan, no saved props, no ghosts and no diagnostics until the player allows that page. "Never reads form values" alone isn't enough.
  - Open-web matter is ephemeral by default: no saved items, images or links from other sites until each kind has its own review.
  - Being allowed to play somewhere isn't permission to store anything from it.
  - Incognito is off at first.
- **Images:** an image from another site isn't loaded again away from that site. A prop that travels shows its label.
- **Tests:** local two-origin fixtures for everything above, a hostile page that mutates the DOM, and revocation during play. Our Web Store disclosure is reviewed before release.

### Options considered

| Choice | Chosen | Not chosen |
|---|---|---|
| Permission | Ask once, in game | Required at install (a scary warning, every tester re-approves, slower review) |
| Order | Combat first | Open web first |
| Sensitive sites | Off by default, player can switch on | Only what Chrome forbids |
| Links | Any normal link | Like a click, minus account actions |

### Consequences

- **Easier:** the game matches the vision; every site the channel teaches about becomes a level.
- **Harder:** the generic adapter meets far more varied pages (start-up and frame budgets per site); a broader privacy policy and Web Store disclosure; in-depth Web Store review for the optional all-sites permission.
- **Revisit:** per-site goldens for popular sites; the in-world name for the web beyond the Library.

### Action items

1. [ ] Now (M2 tail, step L1): decision 2 in `pageActions.ts`, the gate, the toast; CLAUDE.md Rules 8, 10, 12.
2. [ ] M3: combat (plan to come).
3. [ ] M4: the open web, decisions 3 to 5 (plan to come).
