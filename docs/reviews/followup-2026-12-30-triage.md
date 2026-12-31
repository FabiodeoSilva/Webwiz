# Triage: the reviewer's follow-up of 2026-12-30 (architect)

The report is `followup-2026-12-30.md`, by the outside reviewer at `bb45729`. Its physics findings are the same ones already triaged in `physics-audit-2026-12-30-triage.md` (group Q). The new items are below. The two current-code ones were confirmed by reading `810bfd8`:
- `pageActions.ts` has no `download` check;
- `consent-client.ts` calls `adopt(read ?? confirmed)` on a double failure, which clears `statsOff`.

## Rulings

1. **Opting out fails closed (P1, before any endpoint).** Turning stats off sets a local latch, and only the worker's acknowledgement of a later opt-in clears it.
   - No failed write, failed read, resume or `adopt` turns collection back on.
   - The menu shows the switch as off, plus "not saved yet" with a retry.
   - A disposed client sends nothing.
2. **F never follows a download link (rule 8, today).** The rule already forbids it, but `decidePageAction` allows `<a download>`, so the classifier now refuses it.
   - The link's resolved URL, visibility and connection are frozen when F is pressed. They are checked again after the worker's reply and just before navigating, and any change aborts.
   - The page-action gate gets the reviewer's cases: `download`, `<base>`, a nested span, userinfo and punycode, an editable ancestor, a covered or hidden anchor, and a link detached before the reply.
3. **Ghost samples never backdate (S12).** A missed sample holds the last observed position until the next real one (sample-and-hold), so after a stall the expected sequence is `[0,0,0,0,40]`. S12 stays sampled keyframes; we don't promise command replay across machines or builds.
4. **Ink trim (#284), safe cases only.**
   - Trim only when the run's rect height matches the font's content height at its computed size (within 2%). That catches transforms, zoom and scaling with no extra reads; anything else keeps the rect.
   - A vertical writing mode keeps the rect.
   - Text shadows are paint, not matter.
   - A run's surface takes its tallest ink, which errs toward floating.
   - Mass is frozen when a word is admitted, so a font arriving later reweighs nothing.
   - Test oracle, e2e only: an independent screenshot check of the first dark pixel. It covers plain text, scaleY 0.5 and 1.5, a shadow, mixed `g I`, RTL, DPR 2, just under the threshold, and a font loading late. The 0.5 case must keep the rect.
5. **The combined scene (§4)** joins Q3, with seed 11 and its mirror, using measured contact impulses rather than geometric witnesses.
6. **Live-page performance:** a manual paired supplement (fixture and live, extension off and on, alternating order), as the reviewer describes. It is never a PR gate, and it runs on the reference machine before tester builds from M2. One script runs the whole protocol.
7. **Open web (ADR-026):** the threat model is accepted as M4's entry condition. The proposed amendment is in ADR-026, for the owner to decide at M4 planning. Today's Wikipedia-only limits stay as they are.

## Order

**R5** goes now, before the exit ZIP, because ruling 2 is a rule 8 violation. It contains rulings 1, 2 and 3: three small fixes, each test first. Then group Q as planned, with #284 picking up ruling 4 before it merges.
