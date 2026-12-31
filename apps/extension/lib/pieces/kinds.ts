// Preview kinds of the live zone (P2 A1): the matter beyond plain words that a zone read
// admits, each a registered module compiled only into preview builds (ADR-028). They run
// in the registry's order: surfaces (images, paint and frames) before the budget is
// counted, then lines (rules, letters). A kind that replaces the plain words says so.
import type { PropPhysics } from "@webwiz/content";
import type { PageBox } from "@webwiz/render";
import type { Level, Physics, Platform, Solid, Wizard, MatterAssembly } from "@webwiz/sim";
import type { FrameCohort } from "../frame-containment";
import { FRAME_SIDES } from "../frame-mask";
import { planFrameContainment } from "../frame-containment";
import { measureImage } from "../image-pieces";
import { matterOf } from "../matter";
import { measurePaint, paintBonds } from "../paint-pieces";
import { measureRule } from "../rule-pieces";
import { isPaintSource, sourceIntact } from "../source";
import type { LiveWord, PiecesOptions } from "../pieces";
import { LETTERS } from "./letters";

type Activation = Parameters<Parameters<Physics["activateMatter"]>[0]>[0];

/** One zone read, as every kind sees it: what is planned so far, and what it may add to. */
export type ZoneRead = {
  o: PiecesOptions;
  activation: Activation;
  level: Level;
  w: Wizard;
  emPx: number;
  /** The plain words in the zone, nearest first. */
  words: LiveWord[];
  /** Atoms wanted on lines, grouped into compounds after every kind has run. */
  wanted: LiveWord[];
  /** Atoms already in the solver, by key. */
  plannedLive: Map<string, LiveWord>;
  /** Words a frame contains as its cargo: not admitted again as letters. */
  containedWords: Set<string>;
  zoneOf: (w: Wizard) => PageBox;
  centreOf: (w: Wizard) => { x: number; y: number };
  materialPhysics: PropPhysics;
  /** The geometry generation now: read when a word is checked, not when it was planned. */
  generation: () => number;
  cracked: ReadonlySet<string>;
  letterAtoms: (word: LiveWord, generation: number, sx: number, sy: number) => LiveWord[] | null;
  /** The budget left once surfaces are in (set before the line kinds run). */
  remaining: number;
};

export type ZoneKind = {
  id: "surfaces" | "rules" | "letters";
  /** Surfaces run before the budget is counted; lines after. */
  phase: "surface" | "line";
  /** This kind takes the plain words' place (letters). */
  replacesWords?: true;
  on: (o: PiecesOptions) => boolean;
  admit: (z: ZoneRead) => void;
};

/** Images, paint and frames: whole cohorts, nearest first, a third of the budget; frames as support networks or containments. */
const surfaces: ZoneKind = {
  id: "surfaces",
  phase: "surface",
  on: (o) => !!(o.images || o.paint),
  admit: (z) => {
    const { o, activation, level, w, emPx, words, plannedLive, containedWords, zoneOf, centreOf, materialPhysics, generation, cracked, letterAtoms } = z;
    const zone = zoneOf(w), c = centreOf(w);
    const solids = level.solidsIn(zone.x, zone.y, zone.x + zone.w, zone.y + zone.h);
    const distance = (s: Solid) => Math.hypot(Math.max(s.x - c.x, c.x - s.x - s.w, 0), Math.max(s.y - c.y, c.y - s.y - s.h, 0));
    let n = 0;
    const frames = o.paint && o.paintFrames?.() === true;
    const frameCohorts = new Map<number, FrameCohort[]>();
    // A frame's sides (P3 B3), gathered to be one compound, bonded at its corners.
    const frameSides = new Map<number, LiveWord[]>();
    const admit = (group: LiveWord[]) => {
      if (!group.length || n + group.length > Math.floor(o.tuning.maxPieces / 3) ||
          group.some((a) => plannedLive.has(a.key) || o.ledger.ownerOf(a.interval) !== null ||
            (isPaintSource(a.source) ? o.paintAvailable?.(a.source) === false : o.taken(a.box)))) return false;
      const { atoms, assembly } = matterOf(group, materialPhysics, o.tuning);
      const compound = activation.addCompound(atoms, undefined, assembly);
      if (compound === null) return false;
      const source = group[0]?.source;
      if (o.structureFrames && source && isPaintSource(source) && source.frame) {
        const cohorts = frameCohorts.get(source.sourceId) ?? [];
        cohorts.push({ source, compound, keys: group.map((a) => a.key) });
        frameCohorts.set(source.sourceId, cohorts);
      }
      for (const a of group) plannedLive.set(a.key, { ...a, unchanged: () => sourceIntact(a.source, generation()) });
      n += group.length;
      return true;
    };
    const gather = (group: LiveWord[]) => {
      const source = group[0]?.source;
      if (source && isPaintSource(source) && source.frame) frameSides.set(source.sourceId, [...(frameSides.get(source.sourceId) ?? []), ...group]);
      else admit(group);
    };
    for (const solid of solids.sort((a,b) => distance(a) - distance(b) || a.id - b.id)) {
      const el = o.imageOwner?.(solid);
      if (!el || o.imageAvailable?.(el) === false) continue;
      const image = o.images ? measureImage(el, solid, generation(), emPx, materialPhysics.density.image) : [];
      const group = image.length ? image : o.paint ? measurePaint(el, solid, generation(), emPx, frames, o.frameMasked?.(el) === true) : [];
      gather(group);
    }
    // Thin horizontal frame sides are one-way rule platforms. They share
    // the same paint ledger, mask, material and cohort path as solid sides.
    if (frames) {
      const rules = level.platformsIn(zone.x, zone.y, zone.x + zone.w, zone.y + zone.h).filter((p) => p.kind === "rule" && !level.holed(p));
      const d = (p: Platform) => Math.hypot(Math.max(p.x0 - c.x, c.x - p.x1, 0), p.y - c.y);
      for (const p of rules.sort((a,b) => d(a) - d(b) || a.id - b.id)) {
        if (n + 3 > Math.floor(o.tuning.maxPieces / 3)) break;
        const el = o.ruleOwner?.(p);
        if (!el || o.imageAvailable?.(el) === false) continue;
        gather(measurePaint(el, p, generation(), emPx, true, o.frameMasked?.(el) === true));
      }
    }
    // A frame is admitted whole or not at all: every side it paints measured (merged or unmeasured
    // sides: none of it), less the segments already off the page (in holes).
    for (const sides of frameSides.values()) {
      const first = sides[0]!.source;
      if (!isPaintSource(first) || !first.frame) continue;
      const expected = FRAME_SIDES.filter((_, i) => first.frame![i]! > 0);
      const measured = new Set(sides.map((w) => isPaintSource(w.source) ? w.source.layer : "background"));
      if (expected.some((side) => !measured.has(side)) || measured.size !== expected.length) continue;
      admit(sides.filter((w) => isPaintSource(w.source) && o.paintAvailable?.(w.source) !== false));
    }
    if (o.structureFrames) {
      const tryContainment = (cohorts: readonly FrameCohort[]) => {
        if (!o.containmentFrames || o.detachedFrameSides?.(cohorts[0]!.source.el).length) return false;
        const shell = cohorts.flatMap((c) => c.keys.map((key) => plannedLive.get(key)!));
        const plan = planFrameContainment(shell, words, generation(), (a) =>
          o.ledger.ownerOf(a.interval) === null &&
          (isPaintSource(a.source) ? o.paintAvailable?.(a.source) !== false : !plannedLive.has(a.key) && !o.taken(a.box)), letterAtoms, o.drawLimit?.());
        if (!plan || plannedLive.size + plan.cargo.length > o.tuning.maxPieces ||
            plan.cargo.some((w) => cracked.has(w.key))) return false;
        const release = (count: number): MatterAssembly => ({ propKind: "word",
          fracture: { mode: "release", count, threshold: { basis: "contact-attachment" } } });
        const shellAtoms = plan.shell.flatMap((w) => matterOf([w], materialPhysics, o.tuning).atoms);
        if (!activation.contain(cohorts.map(c=>c.compound), {
          atoms: shellAtoms, assembly: { ...release(shellAtoms.length), geometry: "fixtures", bonds: paintBonds(plan.shell) },
        }, plan.cargo.map(w=>({ atoms: matterOf([w], materialPhysics, o.tuning).atoms, assembly: release(1) })), plan.cavity)) return false;
        for (const w of plan.cargo) plannedLive.set(w.key, { ...w, unchanged: () => sourceIntact(w.source, generation()) });
        for (const k of plan.wordKeys) containedWords.add(k);
        return true;
      };
      // A frame is held by the page and by its corners (P3 B3), not by a support network.
      for (const cohorts of frameCohorts.values()) tryContainment(cohorts);
    }
  },
};

/** Rules (B1): the scanner's own owner, the whole row of segments or none. */
const rules: ZoneKind = {
  id: "rules",
  phase: "line",
  on: (o) => !!o.rules,
  admit: (z) => {
    const { o, level, w, emPx, wanted, zoneOf, centreOf, generation, remaining } = z;
    const zone = zoneOf(w);
    const platforms = level.platformsIn(zone.x, zone.y, zone.x + zone.w, zone.y + zone.h).filter((p) => p.kind === "rule" && p.source !== undefined);
    // The scanner already knows the actual owner, including CSS borders.
    // Admit the whole row, never partial geometry or extra budget.
    const c = centreOf(w);
    const distance = (p: Platform) => Math.hypot(Math.max(p.x0 - c.x, c.x - p.x1, 0), p.y - c.y);
    for (const p of platforms.sort((a, b) => distance(a) - distance(b) || a.id - b.id)) {
      if (wanted.length + 2 > Math.min(remaining, Math.floor(o.tuning.maxPieces / 3))) break;
      const el = o.ruleOwner?.(p);
      if (!el) continue;
      const group = measureRule(el, p, zone, generation(), o.ruleMasked?.(el) ?? false, emPx);
      if (!group.length || wanted.length + group.length > Math.min(remaining, Math.floor(o.tuning.maxPieces / 3)) ||
          group.some((a) => o.ledger.ownerOf(a.interval) !== null || o.taken(a.box))) continue;
      for (const a of group) wanted.push({ ...a, unchanged: () => sourceIntact(a.source, generation()) });
    }
  },
};

/** The registry, in the order the kinds run. */
export const ZONE_KINDS: readonly ZoneKind[] = [surfaces, rules, LETTERS];
