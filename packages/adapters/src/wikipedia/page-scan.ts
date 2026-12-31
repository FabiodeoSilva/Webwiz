// The whole page as one scan (ADR-024, decision 6): the article first, exactly as
// before (the start-up gate counts only its work), then the rest of the body around
// it (header, tabs, sidebars, table of contents, navboxes, footer), only once the
// game is playable, in the same per-frame slices. The rest's blocks are numbered
// from REST_BLOCK_BASE, so its platforms never share a blockId with the article's.
//
// The rest's solids are all known once its boxes pass ends (before any of its text
// is placed): they are handed over then, once, with its drawn rules, through
// takeNewSolids and takeNew; its lines follow block by block through takeNew.
import type { LevelInput, PlatformInput, SolidInput } from "@webwiz/sim";
import type { Ink } from "./ink.js";
import { createScanner, type Scanner, type ScannerOptions } from "./layout.js";

/** The first blockId of the rest of the page: far above any article's block count. */
export const REST_BLOCK_BASE = 1_000_000;

export type PageScanner = Scanner & {
  /** Solids found since the last call: the rest of the page's, once its boxes are read. */
  takeNewSolids(): SolidInput[];
  /** Whether the article is fully scanned and the rest has begun or ended. */
  readonly restStarted: boolean;
};

export type PageScannerOptions = ScannerOptions & {
  /** The page's body; null scans the article alone. */
  body: Element | null;
  /** Big text on its ink (Section 5.5, amended): one measure for the article and one for the rest, each with its own run cap. */
  makeInk?: () => Ink;
};

export const createPageScanner = (o: PageScannerOptions): PageScanner => {
  const inked = (): Pick<ScannerOptions, "ink"> => { const ink = o.makeInk?.(); return ink ? { ink } : {}; };
  const article = createScanner({ ...o, ...inked() });
  const rest = o.body && o.body !== o.root && o.body.contains(o.root) ? createScanner({ ...o, ...inked(), root: o.body, skip: o.root, blockBase: REST_BLOCK_BASE, visibleOnly: true }) : null;
  let articleDone = false;
  let restDone = rest === null;
  /** The rest's solids and rules handed over (its boxes pass ended). */
  let restTaken = false;
  let newSolids: SolidInput[] = [];
  let newRules: PlatformInput[] = [];
  let last: Scanner = article;

  const takeRest = () => {
    if (!rest || restTaken) return;
    restTaken = true;
    const input = rest.levelInput();
    newSolids = [...newSolids, ...input.solids];
    newRules = [...newRules, ...input.platforms.filter((p) => p.kind === "rule")];
  };

  const restart = () => {
    articleDone = false;
    restDone = rest === null;
    restTaken = false;
    newSolids = [];
    newRules = [];
  };

  return {
    step(budgetMs, phase = "loading", enough) {
      if (!articleDone) {
        last = article;
        articleDone = article.step(budgetMs, phase, enough);
        return articleDone && restDone;
      }
      if (restDone || phase !== "playing") return restDone; // the rest waits until the game is playable
      last = rest!;
      restDone = rest!.step(budgetMs, "playing");
      if (restDone || rest!.progress.total > 0) takeRest(); // its text is being placed: every solid is known
      return restDone;
    },
    get lastWork() {
      return last.lastWork;
    },
    levelInput(): LevelInput {
      const a = article.levelInput();
      if (!rest || !restTaken) return a;
      const r = rest.levelInput();
      return { ...a, platforms: [...a.platforms, ...r.platforms], solids: [...a.solids, ...r.solids] };
    },
    setDensity(density) {
      article.setDensity(density);
      rest?.setDensity(density);
      restart();
    },
    rescan() {
      article.rescan();
      rest?.rescan();
      restart();
    },
    remeasure() {
      article.remeasure();
      rest?.remeasure();
      restart();
    },
    setFocus(y) {
      article.setFocus(y);
      rest?.setFocus(y);
    },
    band: () => article.band(),
    takeNew() {
      const out = [...article.takeNew(), ...newRules, ...(rest && restTaken ? rest.takeNew() : [])];
      newRules = [];
      return out;
    },
    takeNewSolids() {
      const out = newSolids;
      newSolids = [];
      return out;
    },
    get density() {
      return article.density;
    },
    get geometry() {
      return article.geometry;
    },
    solidOwner: (box) => article.solidOwner(box) ?? rest?.solidOwner(box) ?? null,
    // The article's blocks only: a run's anchors resolve against the article's text (ADR-001).
    blockRefOf: (blockId) => (blockId < REST_BLOCK_BASE ? article.blockRefOf(blockId) : null),
    blockIdOf: (ref) => article.blockIdOf(ref),
    // The rest's blocks only: outside the article a run's positions hang on elements (M2 G1, ADR-024 amendment 1).
    elementOfBlock: (blockId) => (blockId >= REST_BLOCK_BASE ? (rest?.elementOfBlock(blockId) ?? null) : null),
    blockIdOfElement: (el) => rest?.blockIdOfElement(el) ?? null,
    get progress() {
      const a = article.progress;
      const r = rest?.progress ?? { scanned: 0, total: 0, maxStepMs: 0 };
      return { scanned: a.scanned + r.scanned, total: a.total + r.total, maxStepMs: Math.max(a.maxStepMs, r.maxStepMs) };
    },
    get restStarted() {
      return articleDone && rest !== null;
    },
  };
};
