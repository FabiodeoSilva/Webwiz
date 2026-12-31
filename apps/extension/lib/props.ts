// Grab, carry, throw and heal (extension doc, Section 5.8; slice 3). Every step goes
// through the room authority (ADR-011) as the ADR-002 messages, and nothing happens
// before it confirms: a grab lifts nothing until it's granted, a throw launches
// nothing until it's accepted, a heal removes nothing until it's done. Locally the
// authority is withLatency(LocalRoomAuthority): 250 ms round trips in the latency
// build, so the game is built for a real server's delays from the start.
//
// The grab sequence: classify what's in reach (adapters' liftableAt) → snapshot it
// (ADR-008) → draw the prop from the snapshot and leave a hole where it was (ADR-023:
// the text or element hidden, its surfaces cut, a catcher over it) → a physics body
// (mass = area × density) → carried (kinematic) → thrown (a dynamic bullet) → settles
// → heals home after the tuning's healAfter, once the hole is clear.
//
// The hit test reads layout, so a grab press is handled in the task after the frame
// (with the scan), never inside the frame (ADR-019).
//
// The code lives in modules along the matter seams (P2 A1): props/host.ts (the state every
// module shares), admission (grab, arrival, the grant's publication), carry (hand, throw,
// settle), publication (broken words become drawn pieces), retirement (heal, reclaim,
// the dropped sheet). This file wires them and is the API the game uses.
import { scriptOf } from "./script";
import { graphemeStarts, previewAt, type Reading } from "@webwiz/adapters";
import { ABILITIES, type GrabGranularity, type JayMatter, type PiecePhysics } from "@webwiz/content";
import type { Item, ObjectId } from "@webwiz/protocol";
import type { OutlineBox, PageBox, PageLook, PropLook, DebrisViewport, StrainMark, DrawPlane } from "@webwiz/render";
import { DEFAULT_DORMANCY, type Hit, type Hitter, type JayBody, type JayContact, type JayLoad, type Level, type Melee, type PropSurface, type StrikeRecord, type StrikeResult, type Wizard } from "@webwiz/sim";
import { planEpoch, rigidBlocks, type HealReason, type LineRecord } from "./pieces/reconcile";
import { previewModules } from "./preview";
import { inkOf } from "./cue-ink";
import { REACH_PX, type Press, itemLook, type PropsStatus, type LinkProp, type PropsOptions, TOO_HEAVY, createHost, PIECE_RENDERERS, type PieceRenderer, type Prop } from "./props/host";

import { installAdmission } from "./props/admission";
import { installCarry } from "./props/carry";
import { installContact } from "./props/contact";
import { installPublication } from "./props/publication";
import { installRetirement } from "./props/retirement";
import { installGloveHand } from "./props/glove-hand";

/** P3 A3: recent preview answers kept (two grids over a target, 16 points each, and his hands' points). */
const PREVIEW_MEMO = 64;
/** P3 A2: how far below a piece's lowest point a line may be to hold it up, px. */
const SUPPORT_PX = 4;
/** P3 A2: how far a line's text reaches below its top, em (a line box's height). */
const LINE_BAND_EM = 1.25;

/** P3 A1: the most one after-frame slice of the page's matter record may take, ms (well inside the frame budget). */
const MATTER_INDEX_SLICE_MS = 2;

export { LOCAL_OBJECT_PREFIX, MAX_DRAWN_PROPS, itemLook, itemName } from "./props/host";
export type { GrabRecord, LinkProp, Press, PropFrom, PropObserver, PropPhase, PropsOptions, PropsStatus } from "./props/host";

export const createProps = (o: PropsOptions) => {
  const host = createHost(o);
  installAdmission(host, o);
  installCarry(host, o);
  installContact(host, o);
  installPublication(host, o);
  installRetirement(host, o);
  // The lab's glove as a hand (G2): playtest builds only, so the release build drops the module.
  const gloveHand = import.meta.env.MODE === "playtest" && o.gloveRoom ? installGloveHand(host, o, o.gloveRoom) : null;
  /** Counts layout changes (a new level, a page change that can move words, a text change): see `preview`. */
  let layoutEpoch = 0;
  /** P3 A2: the level in play's text lines by block, and each line's block. */
  let levelLines: { level: Level; lines: LineRecord[]; blockOf: Map<number, string> } | null = null;
  /**
   * The page's answers to recent previews, newest last (P3 A3): the outline's grid over a target asks
   * up to 16 points when his hands miss a word, 4 times a second, and the answers don't change while
   * nothing they read can have (the key and the reading). One entry made the grid ask all of them again.
   */
  const previewMemo = new Map<string, { reading: Reading; box: OutlineBox | null }>();
  return {
    /** End-to-end builds only: puts a loose prop at a document point, at rest's start (falling from there). */
    placePropAt(obj: ObjectId, x: number, y: number): boolean {
      const p = host.props.get(obj);
      if (!p || p.body === null || !host.physics || p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching") return false;
      host.physics.placeProp(p.body, x, y);
      p.phase = "flying";
      return true;
    },
    /** End-to-end builds only: a lower drawn-props cap, to reach it with a few pieces. */
    /** Test hook (e2e builds): the dormant-atom cap (ADR-030), the owner's 2,000 otherwise. */
    setDormantCap(n: number) {
      host.dormantCap = n;
      if (o.pieces) host.physics?.setDormancy({ ...DEFAULT_DORMANCY, maxDormantAtoms: n });
    },
    setDrawnCap(n: number) {
      host.drawnCap = n;
    },
    /** The level in play (first, and after each rescan). */
    setLevel(next: Level) {
      layoutEpoch++;
      // P3 A2: each level's text lines by block, to tell the blocks that only shifted from those that reflowed.
      const before = levelLines;
      const blockOf = new Map<number, string>();
      const lines: LineRecord[] = [];
      for (const q of next.platforms) {
        if (q.kind !== "line" || q.charEnd <= q.charStart) continue;
        const ref = o.blockRefOf?.(q.blockId) ?? null;
        if (!ref) continue;
        const block = `${ref.fp}:${ref.occ}`;
        blockOf.set(q.blockId, block);
        lines.push({ block, start: q.charStart, end: q.charEnd, x0: q.x0, x1: q.x1, y: q.y });
      }
      levelLines = { level: next, lines, blockOf };
      host.level = next;
      host.emPx = next.contentEmPx || host.emPx;
      host.holes.setLevel(next);
      host.physics?.setLevel(next);
      // A real layout change (L7): attached words rebuild, breakage resets, and every loose
      // piece nobody holds goes home.
      if (host.levels++ > 0) {
        if (!host.pieces) {
          host.tx({ tx: "epoch", epoch: host.levels - 1, kept: [] });
          return;
        }
        // P3 A2 (L7 stage 2): only the blocks that reflowed are reset. A block that only shifted
        // keeps its breakage, and the loose pieces of it that rest on it move with it.
        const rigid = before ? rigidBlocks(before.lines, lines) : new Map();
        host.pieces.newEpoch(host.physics, rigid);
        const loose = [...host.props.values()].filter((p) => p.piece && p.body !== null);
        const physics = host.physics;
        const pieces = host.pieces;
        // What each piece rests on: lines of the old level (under its shape's real bounds),
        // or other loose pieces (the solver's own support contacts, or leaning on one's side).
        const boxes = new Map(loose.map((p) => [p, physics ? physics.bounds(p.body!) : null] as const));
        const byBody = new Map(loose.map((p) => [p.body!, p] as const));
        const resting = new Map<Prop, Set<Prop>>();
        for (const [under, over] of physics?.supports() ?? []) {
          const a = byBody.get(under);
          const b = byBody.get(over);
          if (a && b) resting.set(b, (resting.get(b) ?? new Set()).add(a));
        }
        const piecesUnder = (p: Prop) => {
          const b = boxes.get(p);
          const out = new Set(resting.get(p) ?? []);
          if (b) for (const q of loose) {
            const c = boxes.get(q);
            if (q !== p && c && c.x < b.x + b.w + SUPPORT_PX && b.x - SUPPORT_PX < c.x + c.w && c.y < b.y + b.h + SUPPORT_PX && b.y - SUPPORT_PX < c.y + c.h && c.y + c.h / 2 > b.y + b.h / 2) out.add(q);
          }
          return [...out];
        };
        const band = LINE_BAND_EM * host.emPx; // a line's text, below its top
        const plan = planEpoch(loose.map((p) => {
          const words = pieces.looseWords(p.body!);
          const box = boxes.get(p) ?? { x: 0, y: 0, w: 0, h: 0 };
          const bottom = box.y + box.h;
          // In Back, its ground is its block's pocket (ADR-031, decision 7); in front, a line under it.
          const pocket = physics?.prop(p.body!).pocket;
          const support = !before ? [] : pocket !== undefined ? [before.blockOf.get(pocket) ?? `pocket:${pocket}`]
            : boxes.get(p) ? [...new Set(before.level.platformsIn(box.x + 1, box.y - band, box.x + box.w - 1, bottom + SUPPORT_PX)
              // On a line, or in a line's own text (held by its attached words, which come back with their block).
              .filter((q) => q.kind === "line" && q.y <= bottom + SUPPORT_PX && q.y + band >= box.y).map((q) => before.blockOf.get(q.blockId)).filter((b): b is string => b !== undefined))] : [];
          return {
            key: p,
            cohort: host.cohortOf(p).map((q) => q.obj).sort().join(","),
            held: host.cohortOf(p).some((q) => q.phase === "carried" || q.gloved === true), // in Jay's hand or the lab's glove (G2)
            resting: p.phase === "resting",
            blocks: words && words.length > 0 && pieces.looseText(p.body!) ? [...new Set(words.map((w) => w.interval.block))] : null,
            intact: pieces.looseIntact(p.body!),
            support,
            on: piecesUnder(p),
            box,
          };
        }), rigid, host.wizardAt ? { x: host.wizardAt.x, y: host.wizardAt.y, w: host.wizardAt.w, h: host.wizardAt.h } : null);
        for (const [p, shift] of plan.keep) {
          const s = physics!.prop(p.body!);
          physics!.placeProp(p.body!, s.x + shift.dx, s.y + shift.dy, s.angle);
          p.phase = "flying"; // it comes to rest again where it is put
          pieces.keepLoose(p.body!);
        }
        const kept = loose.filter((p) => !plan.heal.includes(p));
        host.tx({ tx: "epoch", epoch: host.levels - 1, kept: kept.map((p) => p.obj), shifted: [...plan.keep.keys()].map((p) => p.obj), reasons: plan.reasons });
        for (const [r, n] of Object.entries(plan.reasons)) host.epochReasons[r as HealReason] = (host.epochReasons[r as HealReason] ?? 0) + n;
        host.epochShifted += plan.keep.size;
        host.restoreMatter(plan.heal, "epoch");
      }
    },
    /** The page's reading and classifier, shared with targeting (Section 5.11): normalized once. */
    reading: (): Reading => host.read(),
    classifier: host.classifier,
    /** The page changed in a way that can move words (a mutation, resize, style or font change, finding 6): no word read before may break until read again. */
    ownsSheet: (sheet: CSSStyleSheet) => host.holes.ownsSheet(sheet),
    geometryChanged() {
      layoutEpoch++;
      host.forgetExtents();
      host.pieces?.geometryChanged();
    },
    /** A content change: the page's text may have moved between blocks. */
    textChanged() {
      layoutEpoch++;
      host.reading = null;
      host.restReading = null;
    },
    /** E, R or a click in the reach ring (ADR-024, decision 1): handled in the task after the frame. */
    press(wizard: Wizard, press: Press) {
      host.pendingPress = { wizard: { ...wizard }, press };
    },
    /** An input ownership boundary cancels a not-yet-dispatched press, never an authority request or arriving item. */
    cancelPress: () => { host.pendingPress = null; },
    hasPendingAction: () => host.pendingPress !== null || (host.arriving !== null && host.level !== null && host.canArrive()),
    liveZoneDue: () => host.pieces !== null && host.pieces.due(host.wizardAt, host.level, host.physics),
    /** P3 A1: the page's matter record still lacks lines (it is built after the game is playable). */
    matterIndexDue: () => host.pieces !== null && !host.disposed && host.wizardAt !== null && host.pieces.indexDue(host.level),
    /** Records the next lines of the page's matter: a DOM read after the frame, no writes. */
    matterIndexSlice() {
      if (host.pieces && !host.disposed && host.level) host.pieces.indexSlice(host.level, MATTER_INDEX_SLICE_MS);
    },
    /** DOM read and simulation update only; no page/layer paint mutation. */
    readLiveZone() {
      if (host.pieces && !host.disposed && host.level && host.wizardAt && host.pieces.due(host.wizardAt, host.level, host.physics)) {
        const p = host.ensurePhysics();
        if (p) host.pieces.read(p, host.level, host.wizardAt, host.emPx);
      }
    },
    /** Exclusive interaction lane: may write or queue an authority action. */
    processActions() {
      if (host.arriving && host.level && !host.disposed && host.canArrive()) {
        const item = host.arriving;
        host.arriving = null;
        host.arrive(item);
      }
      const pending = host.pendingPress;
      host.pendingPress = null;
      if (!pending || host.disposed || host.handsLocked) return; // the hand is on its way into the bag (M2 S2)
      const { wizard: w, press } = pending;
      if (host.carried()) {
        if (press.kind === "putDown") host.release(w, "place");
        else if (press.kind === "drop") host.release(w, "drop");
        else if (press.kind === "click") host.release(w, press.at);
        else host.release(w, press.aim ?? "forward");
        return;
      }
      if (press.kind === "click") {
        host.grabAt(press.at.x, press.at.y, press.grain);
        return;
      }
      if (press.kind !== "grab") return;
      if (press.at && host.grabAt(press.at.x, press.at.y, "word")) return; // what the outline shows (ADR-024, decision 2)
      const front = w.x + w.w / 2 + w.facing * (w.w / 2 + REACH_PX);
      const middle = w.x + w.w / 2;
      for (const [x, y] of [
        [front, w.y + w.h * 0.35],
        [front, w.y + w.h * 0.75],
        [front, w.y + w.h + 6],
        [middle, w.y + w.h + 6],
      ] as const) {
        if (host.grabAt(x, y)) return;
      }
    },
    /** One fixed step, after the wizard's. */
    step(wizard: Wizard, aim?: () => { x: number; y: number } | null) {
      host.wizardAt = wizard;
      host.stepCount++;
      if (!host.physics) return;
      for (const p of host.props.values()) {
        // Still in the hand while a throw waits for its answer: a kinematic body left alone keeps its last velocity.
        if ((p.phase === "carried" || p.phase === "throwing") && p.body !== null) {
          const at = host.carryAt(wizard, p);
          if (host.physics.fixtureBody(p.body)) {
            const point = aim?.();
            // Move the pointer around Jay: above is upright, sides tip it,
            // below turns it upside down. Stop moving to keep the chosen tilt.
            if (point) {
              const dx = point.x - (wizard.x + wizard.w / 2), dy = point.y - (wizard.y + wizard.h / 2);
              if (Math.hypot(dx,dy) >= 12) p.carryAngle = Math.atan2(dx,-dy);
            }
            host.physics.carry(p.body, at.x, at.y, p.carryAngle);
          } else host.physics.carry(p.body, at.x, at.y);
        }
      }
      host.retireBefore(wizard);
      host.dormancyBefore(wizard);
      if (host.props.size > 0 || (host.pieces !== null && host.pieces.count() > 0)) {
        // The lab's frame profile (physics preview): how much of a frame the solver takes.
        const t0 = __PHYSICS_PREVIEW__ ? performance.now() : 0;
        host.physics.step(host.gate());
        if (__PHYSICS_PREVIEW__) host.solverMs += performance.now() - t0;
      }
      host.absorb();
      host.retireAfter(wizard);
      host.dormancyAfter(wizard);
    },
    /**
     * A strike by the wizard (P1, L4–L6): a kick, or a landing being judged. What breaks
     * off leaves the page in this same call (absorb), so a judged landing sees the hole.
     */
    strike: (r: StrikeRecord): StrikeResult => host.strike(r),
    /** The live pieces' tuning (play computes the strikes with it); null when no word is live. */
    pieceTuning: (): PiecePhysics | null => o.pieces ?? null,
    /** A word's density (the live words' mass per area, for a landing's strike mass). */
    wordDensity: (): number => o.physics.density.word,
    /** Where thrown props met the page since the last call (ADR-021, decision 2). */
    takeHits: (): Hit[] => host.takeHits(),
    /** M3 combat: thrown props in flight this step, their boxes and speeds (a bug they touch fast enough is squashed). */
    hitters: (): Hitter[] => host.hitters(),
    /** This step's prop surfaces for the wizard (ADR-023, decision 3); carried props aren't any. */
    surfaces: (): PropSurface[] => host.surfaces(),
    /** His body for the next step: a kinematic box the solver meets dynamic matter with (ADR-029, decision 2). */
    setJay: (body: JayBody | null): void => host.physics?.setJay(body),
    /** Out-of-control Jay (ADR-032 spike, preview builds): his body as the engine's; null without physics. */
    jayBody: () => host.physics ? { launchJay: host.physics.launchJay, jayLoose: host.physics.jayLoose, landJay: host.physics.landJay } : null,
    /** The kick's boot for the next step, posed in sim from the kick's state (ADR-031, ruling 3). */
    setKick: (w: Wizard, melee: Melee): void => host.physics?.setKick(w, melee),
    /** ADR-029's six values, live (the playtest panel); a physics made later starts from them. */
    setJayMatter: (next: JayMatter): void => {
      host.jayMatter = next;
      host.physics?.setJayMatter(next);
    },
    /**
     * P2 B3: a straining body's box and its weakest point, where it cracks: the gap between
     * letters nearest its middle, where bending is largest; a body of one piece at its middle.
     */
    strainOf: (id: number): StrainMark | null => {
      const p = host.physics;
      if (!p) return null;
      let s;
      try { s = p.prop(id); } catch { return null; } // gone since the step: nothing strains
      const box = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h }, mid = s.x;
      const atoms = [...p.atoms(id)].sort((a, b) => a.x - b.x);
      let at = mid;
      for (let i = 1; i < atoms.length; i++) {
        const gap = (atoms[i - 1]!.x + atoms[i - 1]!.w / 2 + atoms[i]!.x - atoms[i]!.w / 2) / 2;
        if (Math.abs(gap - mid) < Math.abs(at - mid) || at === mid) at = gap;
      }
      return { id: `prop:${id}`, box, at: { x: at, y: box.y } };
    },
    /** The last refused heavy lift (B3), as a strain where his hand is; null once he let go. */
    heavyStrain: (): StrainMark | null => {
      const h = host.lastHeavy;
      return h ? { id: "lift", box: h.box, at: h.at } : null;
    },
    /** He let go of the grab key: the refused lift stops straining (B3). */
    letGoHeavy: (): void => { host.lastHeavy = null; },
    /** What his body touched in the last step, for the controller (decision 4). */
    jayContacts: (): readonly JayContact[] => host.physics?.jayContacts() ?? [],
    /** The force fields beyond gravity at a document point, px/s² (P2 A5); null with none. */
    fieldAt: (x: number, y: number): { ax: number; ay: number } | null => host.physics?.fieldAt(x, y) ?? null,
    /** His weight on the body he stands on, for the next step (ADR-029, decision 5). */
    bear: (load: JayLoad | null): void => host.physics?.bear(load),
    /**
     * Draws every prop where it is now. A prop in hand is drawn from the wizard as drawn
     * (the frame's interpolated position), so it never lags him by a step; its kinematic
     * body follows only for collisions (ADR-024, decision 3).
     */
    draw(drawn: PageBox, view?: DebrisViewport) {
      host.lastDrawn = drawn;
      const holes = host.holes.rects();
      if (holes !== host.seenHoles) {
        host.planes.setHoles(holes);
        host.seenHoles = holes;
      }
      host.drawPieces(drawn, view);
      for (const p of host.props.values()) {
        if (p.piece) continue;
        if (!p.view) continue;
        // Its plane's cue (ADR-031): in hand is Near; a heal's float stays where it was.
        if (p.body !== null && host.physics && !p.float) host.planes.place(p.view.el, host.physics.prop(p.body).plane);
        if ((p.phase === "carried" || p.phase === "throwing") && p.body !== null) {
          const at = host.carryAt(drawn, p);
          p.view.moveTo(at.x, at.y, 0);
          const off = { x: at.x - drawn.x, y: at.y - drawn.y };
          if (!host.carryDrift || host.carryDrift.obj !== p.obj) host.carryDrift = { obj: p.obj, first: off, frames: 0, max: 0 };
          host.carryDrift.frames++;
          host.carryDrift.max = Math.max(host.carryDrift.max, Math.hypot(off.x - host.carryDrift.first.x, off.y - host.carryDrift.first.y));
        } else if (p.float) {
          const { from, to } = p.float;
          const k = Math.min(1, p.float.t);
          p.view.moveTo(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, 0);
        } else if (p.body !== null && host.physics) {
          const s = host.physics.prop(p.body);
          p.view.moveTo(s.x, s.y, s.angle);
        }
      }
    },
    freezeDebris: host.freezeDebris,
    /** E2E hook: pick the candidate before any fragment exists. Never changes a live paint owner. */
    setDebrisCanvas(enabled: boolean): boolean {
      if (!__PHYSICS_PREVIEW__ || host.disposed || [...host.props.values()].some((p) => p.piece)) return false;
      host.debrisCanvas = enabled;
      return true;
    },
    /** E2E hook (B4's lane): pick the piece renderer before any piece exists; preview builds only. */
    setPieceRenderer(kind: string): boolean {
      if (!__PHYSICS_PREVIEW__ || host.disposed || [...host.props.values()].some((p) => p.piece)) return false;
      if (!(PIECE_RENDERERS as readonly string[]).includes(kind)) return false;
      host.pieceRenderer = kind as PieceRenderer;
      return true;
    },
    /** Holes follow a rescan (the page reflowed): measured again, cut again (in the task after the frame). */
    prepareRelayout: () => host.holes.prepareRelayout(),
    /** End-to-end builds: grab at a document point, as if it were in reach (a word, unless asked otherwise). */
    grabAt: (x: number, y: number, grain?: GrabGranularity): ObjectId | null => {
      const result = host.grabAt(x, y, grain);
      return result === TOO_HEAVY ? null : result;
    },
    /** The item carried in through a link (game.ready's reply): taken in hand once the first level is in. */
    canArrive: () => !host.arriving && host.canArrive(),
    arrive(item: Item) {
      if (!host.disposed) host.arriving = item;
    },
    /**
     * What the wizard holds, as an item, to carry through a link (Section 7.3): only
     * a prop in hand, granted and not being thrown; null with empty hands, or when the
     * thing held has no saved anchor (its block isn't in the reading).
     */
    heldItem: (): Item | null => host.heldItem(),
    /** Whether the hands are busy: a grab waiting for its answer, a prop in hand, or one being thrown. */
    handsBusy: (): boolean => host.arriving !== null || host.carried() !== undefined,
    /** The mass in his hands, kg (ADR-029 point 10): a prop in hand, granted and not being let go; else 0, so R or a throw restores him at once. */
    heldMassKg: (): number => {
      const p = host.carried();
      return p?.phase === "carried" && p.body !== null && host.physics ? host.physics.mass(p.body) : 0;
    },
    /** Whether a prop is in hand, granted and not being thrown. */
    holdsProp: (): boolean => host.carried()?.phase === "carried",
    /** Locks the hands while the held item goes into the bag (M2 S2): no grab, throw or put down meanwhile. */
    lockHands(lock: boolean) {
      host.handsLocked = lock;
    },
    /** How a kept item draws on this page (the bag, M2 S2). */
    itemLook: (item: Item): PropLook => itemLook(item.snapshot, host.emPx),
    /** The page's body font and colors, as the props draw with them (sampled now if no grab has yet). */
    pageLook(): PageLook | null {
      if (!host.looked) {
        host.lookOfPage();
        host.looked = true;
      }
      return host.pageLookNow;
    },
    /**
     * The held item went into the bag (M2 S2, confirmed by the Store): the prop leaves
     * the hands and the page, its hole closes, and the room lets the object go. False
     * if that item isn't in hand any more.
     */
    stowCarried(itemId: string): boolean {
      const p = host.carried();
      if (!p || p.phase !== "carried" || p.item.id !== itemId) return false;
      host.removeProp(p, "removed");
      return true;
    },
    /**
     * Back from the back/forward cache (M2 N1, Section 7.4): this page matches the Store
     * again. Items carried in that aren't in hand went back to the bag meanwhile, so
     * they leave the page; a prop in hand that the Store no longer holds leaves the
     * hands, its hole closing. The Store's hand, if this page doesn't hold it, comes in
     * as an arrival does. Homed props lying on the page stay: they were never saved.
     */
    reconcile(held: Item | null, resume = true) {
      if (host.disposed) return;
      host.arriving = null;
      for (const p of [...host.props.values()]) {
        const inHand = p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching";
        if (inHand && held !== null && p.item.id === held.id) continue;
        // Debris belongs to the simulation. It has no inventory target either.
        if (!p.piece && (inHand || (resume && p.from === "link" && p.target === null))) host.removeProp(p, "removed");
      }
      if (held && !host.carried()) host.arriving = held;
    },
    /** The held prop, when it's a link (V travels through it): null otherwise. */
    heldLink(): LinkProp | null {
      const p = host.carried();
      if (!p || p.phase !== "carried" || p.snapshot.kind !== "link" || p.body === null || !host.physics) return null;
      const s = host.physics.prop(p.body);
      return { obj: p.obj, href: p.snapshot.href ?? null, text: p.snapshot.text ?? "", box: { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h } };
    },
    /**
     * The loose prop nearest `body` that a grab could take, within `reachPx` of it, and its box
     * (owner's playtest, 12-30: a word on a prop beside him, or on top of a big heading, is in
     * reach while he jumps). Only what `restingAt` would take: resting, or slow in a fixture. No layout.
     */
    looseNear(body: PageBox, reachPx: number): { box: PageBox; gap: number } | null {
      if (host.disposed || !host.physics) return null;
      const physics = host.physics;
      const near = new Set(host.geometry.bodiesIn({ x: body.x - reachPx, y: body.y - reachPx, w: body.w + 2 * reachPx, h: body.h + 2 * reachPx }));
      let best: { box: PageBox; gap: number } | null = null;
      for (const p of host.props.values()) {
        if (p.body === null || !near.has(p.body) || p.gloved) continue;
        if (p.phase !== "resting" && !(p.phase === "flying" && physics.fixtureBody(p.body))) continue;
        const s = physics.prop(p.body);
        if (p.phase === "flying" && Math.hypot(s.vx, s.vy) > 180) continue;
        const box = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
        const dx = Math.max(0, box.x - (body.x + body.w), body.x - (box.x + box.w));
        const dy = Math.max(0, box.y - (body.y + body.h), body.y - (box.y + box.h));
        const gap = Math.hypot(dx, dy);
        if (gap <= reachPx && (!best || gap < best.gap)) best = { box, gap };
      }
      return best;
    },
    /**
     * What a grab at a document point would take, without taking it: its box, for the
     * outline (ADR-024, decision 2). Reads layout: in the task after the frame only.
     */
    preview(x: number, y: number, grain: GrabGranularity, ink = false): OutlineBox | null {
      if (host.disposed || !ABILITIES.wizard.grabs.includes(grain)) return null;
      const again = host.restingAt(x, y);
      if (again && host.physics && again.body !== null) {
        const s = host.physics.prop(again.body);
        return { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
      }
      // The hit element's block first, then remembered block boxes (ruling 4 on #203): the same box as a grab's full search.
      // The page's answer is kept while nothing it reads can have changed: the same point, the same
      // reading, no hole opened, healed or moved, no layout change. Standing still, the outline asks
      // again 4 times a second, and each search is page hit tests (about 4 ms; 16 ms on a slow CPU).
      const r = host.read();
      const key = `${x}|${y}|${grain}|${ink ? 1 : 0}|${host.holes.revision()}|${layoutEpoch}`;
      const memo = previewMemo.get(key);
      if (memo && memo.reading === r) return memo.box;
      const target = previewAt(r, host.classifier, o.root, { x, y }, grain, host.extentsOf(r)) ?? (o.doc.body ? previewAt(host.readRest(), host.classifier, o.doc.body, { x, y }, grain, host.extentsOf(host.readRest())) : null);
      // A word's text and style ride along for the cue's lift looks (read here, after the frame, with the hit tests),
      // only while one is shown: the styles are read up the page's tree (P3 A3: pre-paint cost).
      const found = target && !host.taken(target.box) ? target : null;
      const style = found && ink ? inkOf(o.doc, found) : undefined;
      const box: OutlineBox | null = found ? (style ? { ...found.box, ink: style } : found.box) : null;
      previewMemo.delete(key);
      previewMemo.set(key, { reading: r, box });
      if (previewMemo.size > PREVIEW_MEMO) previewMemo.delete(previewMemo.keys().next().value!);
      return box;
    },
    /** Link props in the simulation whose box meets `box` (grown by `slack` px): touched by the wizard, or clicked (`withHeld`). */
    linksTouching(box: PageBox, slack: number, withHeld: boolean): LinkProp[] {
      if (!host.physics) return [];
      const out: LinkProp[] = [];
      const inHand = host.carried();
      // Candidates from the broadphase (P2 A3); then the exact test on the prop's own box.
      const near = new Set(host.geometry.bodiesIn({ x: box.x - slack - 1, y: box.y - slack - 1, w: box.w + 2 * slack + 2, h: box.h + 2 * slack + 2 }));
      for (const p of host.props.values()) {
        if (p.snapshot.kind !== "link" || p.body === null || !near.has(p.body)) continue;
        if (p === inHand && !withHeld) continue; // F never takes the held prop (ADR-024, decision 1)
        const s = host.physics.prop(p.body);
        const b = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
        if (b.x - slack > box.x + box.w || b.x + b.w + slack < box.x || b.y - slack > box.y + box.h || b.y + b.h + slack < box.y) continue;
        out.push({ obj: p.obj, href: p.snapshot.href ?? null, text: p.snapshot.text ?? "", box: b });
      }
      return out;
    },
    status: (): PropsStatus => {
      /** The lab's hinge instrument (physics preview only): how far a hung body has turned from where it first hung, and its stops. */
      const hung = (body: number | null, s: { angle: number } | null) => {
        const h = __PHYSICS_PREVIEW__ && host.physics && body !== null && s ? host.physics.hinge(body) : null;
        return { swing: h && s ? s.angle - h.angle0 : null, hingeLimit: h?.limit ?? null, pivot: h ? { x: h.x, y: h.y } : null };
      };
      return {
      dormancy: host.physics ? (() => { const d = host.physics.dormant(); return { bodies: host.physics.propCount(), dormant: d.reduce((n, i) => n + i.compounds.length, 0), dormantAtoms: host.physics.dormantAtoms(), islands: d.length }; })() : { bodies: 0, dormant: 0, dormantAtoms: 0, islands: 0 },
      props: [...host.props.values()].map((p) => {
        const s = host.physics && p.body !== null ? host.physics.prop(p.body) : null;
        return {
          obj: p.obj,
          phase: p.phase,
          ownership: p.ownership,
          kind: p.snapshot.kind,
          at: s ? { x: s.x, y: s.y } : null,
          angle: s ? s.angle : null,
          v: s ? { x: s.vx, y: s.vy } : null,
          plane: s ? s.plane : null,
          dormant: s?.dormant === true,
          sleeping: s?.sleeping === true,
          hinged: p.body !== null && host.physics?.hinge(p.body) != null,
          script: scriptOf(p.piece ? (p.atoms ?? []).map((a) => a.word.snapshot.text ?? "").join("") : p.snapshot.text ?? ""),
          size: { ...p.size },
          chars: p.piece ? (p.atoms ?? []).reduce((n, a) => n + graphemeStarts(a.word.snapshot.text ?? "").length, 0) : p.snapshot.text ? graphemeStarts(p.snapshot.text).length : 0,
          atoms: p.piece ? (p.atoms ?? []).length : 0,
          style: p.snapshot.style ?? null,
          linked: p.snapshot.href !== undefined,
          from: p.from,
          home: p.target !== null,
          item: p.item.id,
          look: p.piece ? (p.snapshot.kind === "image" ? "image" : "text") : p.view === null ? null : "imageSrc" in host.lookOf(p) ? "image" : "text",
          ...hung(p.body, s),
        };
      }),
      census: __PHYSICS_PREVIEW__ && host.physics ? { ...host.physics.census(), solverMs: host.solverMs } : null,
      releaseFailures: host.releaseFailures,
      capacityRefusals: host.capacityRefusals,
      containmentEnabled: __PHYSICS_PREVIEW__ && o.containmentFrames === true,
      /** The physics preview modules that ran: always empty in a p1 build. */
      preview: previewModules(),
      ...host.grabHistory.snapshot(),
      carry: host.carryDrift ? { frames: host.carryDrift.frames, maxDriftPx: host.carryDrift.max } : null,
      statics: host.physics?.statics() ?? { alive: 0, wanted: 0 },
      holes: host.holes.status(),
      debris: {
        mode: host.debrisCanvas ? "canvas-candidate" : "dom",
        renderer: host.pieceRenderer,
        bodyViews: [...host.props.values()].filter((p) => p.bodyView).length,
        bakedAtoms: [...host.baked.values()].reduce((n, b) => n + b.island.atoms, 0),
        bakedTiles: [...host.baked.values()].reduce((n, b) => n + b.island.tiles, 0),
        bakedText: [...host.baked.values()].flatMap((b) => b.texts).sort(),
        bodyElements: [...host.props.values()].reduce((n, p) => n + (p.bodyView ? 1 + p.bodyView.view.el.childElementCount : 0), 0),
        canvasAtoms: host.debrisStats.drawn,
        domAtoms: [...host.props.values()].reduce((n, p) => n + (p.atoms?.filter((a) => a.view !== null).length ?? 0), 0),
        pieceWrites: host.pieceWrites,
        stillWrites: host.stillWrites,
        viewBuilds: host.viewBuilds,
        backingPixels: host.debrisStats.backingPixels,
        reallocations: host.debrisStats.reallocations,
        maxCanvasAtoms: host.maxCanvasAtoms,
        maxBackingPixels: host.maxBackingPixels,
      },
      room: host.capacity(),
      released: { now: [...host.props.values()].filter((p) => p.released === true).length, total: host.releases },
      epochs: { shifted: host.epochShifted, reasons: { ...host.epochReasons }, stale: [...host.props.values()].filter((p) => p.piece && p.body !== null && (p.atoms ?? []).some((a) => a.word.unchanged?.() === false)).length },
      matterIndex: host.pieces?.indexStatus() ?? { words: 0, lines: 0, bytes: 0, complete: false, slices: 0, buildMs: 0, sliceMaxMs: 0 },
      pieces: host.pieces?.status() ?? { live: 0, loose: 0, freed: 0, cracked: 0, cut: 0, split: 0, healed: 0, aborted: 0, epoch: 0, reads: 0, lastReadMs: 0, strikeReads: 0, strikeWords: 0, recordLines: 0, pageLines: 0 },
      transactions: { ...host.txCounts },
      };
    },
    /** Playtest builds (the lab): Back seen whole, not only through holes. */
    seeBehind: (on: boolean) => host.planes.seeBehind(on),
    /** Playtest builds (the lab's planes stack): one plane's drawings hidden or shown. */
    showPlane: (plane: DrawPlane, on: boolean) => host.planes.showPlane(plane, on),
    /** The lab's glove (G2, playtest builds): take, pull and let go; null elsewhere. */
    glove: gloveHand,
    dispose() {
      o.doc.removeEventListener("scroll", host.innerScroll, { capture: true });
      host.disposed = true;
      try { host.debris?.destroy(); for (const b of host.baked.values()) b.island.destroy(); host.baked.clear(); } finally { host.planes.destroy(); host.holes.dispose(); }
    },
  };
};

export type Props = ReturnType<typeof createProps>;
