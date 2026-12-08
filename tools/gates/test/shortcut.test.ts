import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { MEDIAWIKI_ACCESS_KEYS, shortcutProblems } from "../shortcut.ts";

const root = new URL("../../../", import.meta.url).pathname;
const configured = (): string | undefined =>
  /suggested_key:\s*\{\s*default:\s*"([^"]+)"/.exec(readFileSync(`${root}apps/extension/wxt.config.ts`, "utf8"))?.[1];

describe("default shortcut gate", () => {
  it("passes the key in the manifest config", () => {
    expect(configured()).toBe("Ctrl+Shift+X");
    expect(shortcutProblems(configured())).toEqual([]);
  });
  it("fails a missing key, an access key with Alt, and browser defaults", () => {
    expect(shortcutProblems(undefined)).toHaveLength(1);
    expect(shortcutProblems("Alt+Shift+W")).toHaveLength(1);
    expect(shortcutProblems("Ctrl+Shift+T")).toHaveLength(2);
    expect(shortcutProblems("Ctrl+Shift+Z")).toHaveLength(1);
  });
  it("records every access key the fixtures carry", () => {
    const keys = new Set<string>();
    for (const dir of ["pages", "skins"]) {
      const base = `${root}packages/test-fixtures/${dir}`;
      const files = readdirSync(base, { recursive: true, encoding: "utf8" }).filter((n) => n.endsWith(".html.gz"));
      for (const f of files) {
        for (const m of gunzipSync(readFileSync(join(base, f))).toString("utf8").matchAll(/accesskey="([^"]+)"/g)) keys.add(m[1]!.toLowerCase());
      }
    }
    expect(keys.size).toBeGreaterThan(0);
    expect([...keys].filter((k) => !(MEDIAWIKI_ACCESS_KEYS as readonly string[]).includes(k))).toEqual([]);
  });
});
