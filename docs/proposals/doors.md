# Doors: diegetic transitions (prototype)

**Status:** an experiment, for the owner to judge by playing (architect, 2026-12-31). It ships in preview builds only. Nothing reaches release until the owner approves it.

## Idea

Every transition is a door with two halves: **going out** covers the wait to leave, and **coming in** covers the setup on arrival. Each effect covers a real wait, the way old games hid loading behind doors and elevators. Jay is never held back for show: the player can move as soon as the game can.

The prototype covers one transition, link travel: the **dive** and the **portal**. Summon (the spreading spell), Back (the rewind) and Esc (going home) come later, if this one plays well.

## The dive (going out)

- On **F**, Jay leaps at the link at once. The link's words ripple outward like water, drawn in our layer. Today the worker's approval is a silent wait of about 250 ms in tests; the leap covers it.
- **Approved:** he vanishes into the ripple, then the page navigates (as now).
- **Refused** (rule 8, travel denied): he bounces off the link and the ripple runs backwards. That's the diegetic "no".
- The link is still frozen and rechecked before navigating (R5). The animation never decides anything.

## The portal (coming in)

- **The memory:** just before navigating, the game keeps the old page's title and its first few lines of text (from `textContent`, at most 300 characters). The worker stores it in `chrome.storage.session`: in memory only, cleared when the browser closes, never saved, and never in telemetry. It is not a saved format.
- **Arrival:** on the new page, a portal opens at Jay's spawn point. It is drawn in our layer, about 1.5× Jay's height. Inside, the memory is drawn in the Great Library's style: the title in serif, the lines as ink on parchment. It is not a screenshot (no new permission) and not page HTML (rule 1).
- **Jay steps out,** the held item first, and the portal closes behind him.
- **The elastic door:** the portal stays open until the game is playable. It stays at least 350 ms, so it reads as a portal, and closes at 1,000 ms at most, so a slow page never stalls. If the memory is missing, it shows parchment without text.

## Rules

- **Movement:** Jay can move the moment the game is playable. Moving lets the portal close early.
- **Reduce motion:** the dive becomes a 150 ms fade, and the portal a plain fade-in.
- **The page:** restore stays byte-identical. Nothing is added to Wikipedia's DOM; everything is our layer, plus at most a `ww-` highlight on the link's words during the ripple.
- **Budget:** game frame p95 stays within its target while a door plays. The art is drawn in code, not shipped as images.
- **Start-up:** the time to playable is measured with doors on and off, and must not change.

## How the owner judges it

A preview ZIP and five link trips across Wikipedia, with and without doors (a pause-menu switch in preview builds). Questions:
- Does travel feel faster or slower?
- Is the portal charming, or too much?
- Does the refusal bounce read as a refusal?

**Keep, change or drop** is decided after that one playtest.
