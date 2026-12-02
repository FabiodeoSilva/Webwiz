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
export type FixtureManifest = { pages: FixturePage[]; resources: Record<string, string> };

const root = new URL("../", import.meta.url);
const readGz = (relative: string): string => gunzipSync(readFileSync(new URL(relative, root))).toString("utf8");

export const manifest = (): FixtureManifest => JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")) as FixtureManifest;

/** A page's HTML, by its page name ("Toaster"). */
export const pageHtml = (page: FixturePage): string => readGz(page.file);

export const findPage = (pageName: string, engine: Engine = "legacy"): FixturePage | undefined =>
  manifest().pages.find((p) => p.pageName === pageName && p.engine === engine);

/** A saved stylesheet, by the absolute URL the page links to, or null. */
export const resource = (url: string): string | null => {
  const file = manifest().resources[url];
  return file ? readGz(file) : null;
};
