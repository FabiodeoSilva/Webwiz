// Loaded into a captured page by classifier.spec.ts (bundled there, never shipped): S10's
// coverage gate. Every element inside the article content gets a profile from content's
// real rules, each timed on its first (uncached) classification.
import { contentRoot, createClassifier } from "@webwiz/adapters";
import { CLASSIFIER_RULES } from "@webwiz/content";

const probe = {
  run() {
    const root = contentRoot(document) as Element;
    const classifier = createClassifier(CLASSIFIER_RULES);
    const elements = [root, ...root.querySelectorAll("*")];
    const times: number[] = [];
    const errors: string[] = [];
    const kinds: Record<string, number> = {};
    const unknownTags: Record<string, number> = {};
    let classified = 0;
    for (const el of elements) {
      try {
        const t0 = performance.now();
        const p = classifier.profileOf(el);
        times.push(performance.now() - t0);
        const complete = [p.kind, p.material, p.geometry, p.inspectKey].every((v) => typeof v === "string" && v.length > 0) && Array.isArray(p.abilities);
        if (!complete) errors.push(`<${el.localName}>: incomplete profile ${JSON.stringify(p)}`);
        else classified++;
        kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
        if (p.kind === "unknown") unknownTags[el.localName] = (unknownTags[el.localName] ?? 0) + 1;
      } catch (e) {
        errors.push(`<${el.localName}>: ${String(e)}`);
      }
    }
    times.sort((a, b) => a - b);
    const at = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))] ?? 0;
    return { elements: elements.length, classified, errors: errors.slice(0, 20), kinds, unknownTags, p95: at(0.95), max: at(1) };
  },
};
(globalThis as unknown as { __coverageProbe: typeof probe }).__coverageProbe = probe;
