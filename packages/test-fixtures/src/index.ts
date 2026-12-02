// Saved Wikipedia pages and golden outputs, written only by tools/fixture-capture
// (never edited by hand: recapture instead). Node-only: tests and tools read them.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

export type Engine = "legacy" | "parsoid";

export type FixturePage = {
  lang: string;
  title: string;
  pageName: string;
  pageId: number;
  rev: number;
  /** Which parser rendered it, named explicitly at capture (`?useparsoid=0` or `=1`; owner decision D4). */
  engine: Engine;
  url: string;
  file: string;
  stylesheets: string[];
  capturedAt: string;
};
/** Spike S5's page pairs: the article content only (`#mw-content-text`) of one engine's rendering (ADR-018). */
export type FixturePair = Omit<FixturePage, "stylesheets">;
export type FixtureManifest = { pages: FixturePage[]; pairs?: FixturePair[]; resources: Record<string, string> };

const root = new URL("../", import.meta.url);
const readGz = (relative: string): string => gunzipSync(readFileSync(new URL(relative, root))).toString("utf8");

export const manifest = (): FixtureManifest => JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")) as FixtureManifest;

/** A page's HTML (or a content-only pair's), by its manifest entry. */
export const pageHtml = (page: FixturePage | FixturePair): string => readGz(page.file);

/**
 * Every article captured in both engines at one revision, full page or content only:
 * spike S5's pairs.
 */
export const enginePairs = (): { pageName: string; legacy: FixturePair; parsoid: FixturePair }[] => {
  const m = manifest();
  const all: FixturePair[] = [...m.pages, ...(m.pairs ?? [])];
  const names = [...new Set(all.map((p) => p.pageName))].sort();
  return names.flatMap((pageName) => {
    // A full page wins over a content-only capture of the same article.
    const pick = (engine: Engine) => m.pages.find((p) => p.pageName === pageName && p.engine === engine) ?? m.pairs?.find((p) => p.pageName === pageName && p.engine === engine);
    const legacy = pick("legacy");
    const parsoid = pick("parsoid");
    return legacy && parsoid ? [{ pageName, legacy, parsoid }] : [];
  });
};

export const findPage = (pageName: string, engine: Engine = "legacy"): FixturePage | undefined =>
  manifest().pages.find((p) => p.pageName === pageName && p.engine === engine);

/** A saved stylesheet, by the absolute URL the page links to, or null. */
export const resource = (url: string): string | null => {
  const file = manifest().resources[url];
  return file ? readGz(file) : null;
};
