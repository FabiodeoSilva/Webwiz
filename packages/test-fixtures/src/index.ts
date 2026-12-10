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
  /** Absent for the default skin, Vector 2022; other skins are listed in `skins` (spike S11, ADR-020). */
  skin?: Exclude<Skin, "vector-2022">;
  url: string;
  file: string;
  stylesheets: string[];
  capturedAt: string;
};
export type Skin = "vector-2022" | "vector" | "minerva";
/** Spike S5's page pairs: the article content only (`#mw-content-text`) of one engine's rendering (ADR-018). */
export type FixturePair = Omit<FixturePage, "stylesheets" | "skin">;
/** S11's revision test: the article content of the revision before `newRev`, a captured legacy revision (page or pair). */
export type FixtureRevision = FixturePair & { newRev: number };
/**
 * `others`: other editions and namespaces (ADR-024, decision 7), legacy Vector 2022;
 * outside the goldens, S11 and the start-up limits. `specials`: special pages (ADR-024,
 * amendment 1), page ID and revision 0, English, legacy Vector 2022.
 */
export type FixtureManifest = { pages: FixturePage[]; pairs?: FixturePair[]; skins?: FixturePage[]; revisions?: FixtureRevision[]; others?: FixturePage[]; specials?: FixturePage[]; resources: Record<string, string> };

const root = new URL("../", import.meta.url);
const readGz = (relative: string): string => gunzipSync(readFileSync(new URL(relative, root))).toString("utf8");

export const manifest = (): FixtureManifest => JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")) as FixtureManifest;

/** A page's HTML (or a content-only pair's), by its manifest entry. */
export const pageHtml = (page: FixturePage | FixturePair): string => readGz(page.file);

/** S11's revision pairs: each earlier revision with the captured legacy revision it precedes. */
export const revisionPairs = (): { pageName: string; old: FixtureRevision; new: FixturePair }[] => {
  const m = manifest();
  return (m.revisions ?? []).flatMap((old) => {
    const next = [...m.pages, ...(m.pairs ?? [])].find((p) => p.pageName === old.pageName && p.engine === "legacy" && p.rev === old.newRev);
    return next ? [{ pageName: old.pageName, old, new: next }] : [];
  });
};

/**
 * Every article captured in both engines, full page or content only: spike S5's
 * pairs. Both sides come from the same list (full pages first); a full page and a
 * content-only capture are paired only at the same revision. A pair at two
 * revisions is still returned, so the fixture test catches it.
 */
export const enginePairs = (): { pageName: string; legacy: FixturePair; parsoid: FixturePair }[] => {
  const m = manifest();
  const pairs = m.pairs ?? [];
  const names = [...new Set([...m.pages, ...pairs].map((p) => p.pageName))].sort();
  return names.flatMap((pageName) => {
    const of = (list: readonly FixturePair[], engine: Engine) => list.find((p) => p.pageName === pageName && p.engine === engine);
    const options = [
      [of(m.pages, "legacy"), of(m.pages, "parsoid")],
      [of(pairs, "legacy"), of(pairs, "parsoid")],
      [of(m.pages, "legacy"), of(pairs, "parsoid")],
      [of(pairs, "legacy"), of(m.pages, "parsoid")],
    ].flatMap(([legacy, parsoid], i) => (legacy && parsoid && (i < 2 || legacy.rev === parsoid.rev) ? [{ pageName, legacy, parsoid }] : []));
    const chosen = options.find((o) => o.legacy.rev === o.parsoid.rev) ?? options[0];
    return chosen ? [chosen] : [];
  });
};

export const findPage = (pageName: string, engine: Engine = "legacy", skin: Skin = "vector-2022"): FixturePage | undefined =>
  skin === "vector-2022"
    ? manifest().pages.find((p) => p.pageName === pageName && p.engine === engine)
    : manifest().skins?.find((p) => p.pageName === pageName && p.engine === engine && p.skin === skin);

/** A page of another edition or namespace, by edition and page name (ADR-024, decision 7). */
export const findOther = (lang: string, pageName: string): FixturePage | undefined => manifest().others?.find((p) => p.lang === lang && p.pageName === pageName);

/** A special page, by its page name ("Special:Search"; ADR-024, amendment 1). */
export const findSpecial = (pageName: string): FixturePage | undefined => manifest().specials?.find((p) => p.pageName === pageName);

/** A saved stylesheet, by the absolute URL the page links to, or null. */
export const resource = (url: string): string | null => {
  const file = manifest().resources[url];
  return file ? readGz(file) : null;
};
