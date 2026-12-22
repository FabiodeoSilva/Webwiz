// Read-only CSSOM polling while physical preview is active. MutationObserver
// cannot see insertRule/deleteRule or rule.style edits. Never patch page APIs.
import { notePreview } from "./preview";
export const createCssomWatch = (doc: Document, own: (sheet: CSSStyleSheet) => boolean) => {
  notePreview("ww-preview-cssom-watch");
  type Snapshot = { length: number; disabled: boolean; rules: Map<number, number> };
  const seen = new WeakMap<CSSStyleSheet, Snapshot>();
  let sheets: CSSStyleSheet[] = [];
  let cursor = 0, rule = 0;
  let initialized = false;
  return (limit = 32): boolean => {
    const next = [...doc.styleSheets, ...doc.adoptedStyleSheets].filter((s) => !own(s));
    let changed = initialized && (next.length !== sheets.length || next.some((s, i) => s !== sheets[i]));
    if (!initialized || changed) { sheets = next; cursor = 0; rule = 0; initialized = true; }
    // Each call examines at most limit rules or sheet boundaries. The next
    // call resumes here; large pages do not require a synchronous full scan.
    let visited = 0;
    for (let work = 0; work < limit && visited < sheets.length; work++) {
      const sheet = sheets[cursor]!;
      let rules: CSSRuleList;
      try { rules = sheet.cssRules; } catch { // cross-origin CSS is opaque
        cursor = (cursor + 1) % sheets.length; rule = 0; visited++; continue;
      }
      let snapshot = seen.get(sheet);
      if (!snapshot || snapshot.length !== rules.length || snapshot.disabled !== sheet.disabled) {
        if (snapshot) changed = true;
        snapshot = { length: rules.length, disabled: sheet.disabled, rules: new Map() };
        seen.set(sheet, snapshot);
        rule = 0;
      }
      if (rule >= rules.length) { cursor = (cursor + 1) % sheets.length; rule = 0; visited++; continue; }
      const css = rules[rule]!.cssText;
      // Retain only a local fingerprint, never a copy of the site's stylesheet.
      let hash = 2166136261;
      for (let i = 0; i < css.length; i++) hash = Math.imul(hash ^ css.charCodeAt(i), 16777619);
      const previous = snapshot.rules.get(rule);
      if (previous !== undefined && previous !== hash) changed = true;
      snapshot.rules.set(rule++, hash);
    }
    return changed;
  };
};
