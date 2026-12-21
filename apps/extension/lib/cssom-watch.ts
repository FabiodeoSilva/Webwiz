// Read-only CSSOM polling while physical preview is active. MutationObserver
// cannot see insertRule/deleteRule or rule.style edits. Never patch page APIs.
export const createCssomWatch = (doc: Document, own: (sheet: CSSStyleSheet) => boolean) => {
  type Snapshot = { length: number; disabled: boolean; rules: Map<number, string> };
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
    for (let work = 0; work < limit && sheets.length; work++) {
      const sheet = sheets[cursor]!;
      let rules: CSSRuleList;
      try { rules = sheet.cssRules; } catch { // cross-origin CSS is opaque
        cursor = (cursor + 1) % sheets.length; rule = 0; continue;
      }
      let snapshot = seen.get(sheet);
      if (!snapshot || snapshot.length !== rules.length || snapshot.disabled !== sheet.disabled) {
        if (snapshot) changed = true;
        snapshot = { length: rules.length, disabled: sheet.disabled, rules: new Map() };
        seen.set(sheet, snapshot);
        rule = 0;
      }
      if (rule >= rules.length) { cursor = (cursor + 1) % sheets.length; rule = 0; continue; }
      const css = rules[rule]!.cssText;
      const previous = snapshot.rules.get(rule);
      if (previous !== undefined && previous !== css) changed = true;
      snapshot.rules.set(rule++, css);
    }
    return changed;
  };
};
