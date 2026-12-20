// Bundled only into the isolated Playwright benchmark page. No extension hook,
// no production entry, no page text read, no solver. Uses the real renderer,
// ordinary prop views and candidate paint-routing/commit functions.
import { createDocumentLayer, createDebrisRenderer, createPropView, setPageLook, planDebrisSurface, type DebrisAtom, type PropView } from "@webwiz/render";
import { commitDebrisPaint, rasterDebris } from "../../lib/debris-routing";
import { tapeAt, tapeView, summarize, type Mode, type Scenario } from "./debris-tape";

export type RendererResult = {
  mode: Mode; scenario: Scenario; initMs: number; drawMs: number[]; rafGapMs: number[];
  fps: number; initialLayerElements: number; peakDomAtoms: number; peakLayerElements: number; peakCanvasAtoms: number;
  peakBackingPixels: number; reallocations: number; canvasAtomFrames: number; domAtomFrames: number;
  finalDomAtoms: number; finalCanvasAtoms: number;
};
export type RendererBenchmark = {
  run(s: Scenario, mode: Mode, warmup: number, frames: number, trace?: boolean): Promise<RendererResult>;
  cleanup(): { restored: boolean; layerRemoved: boolean };
};

let finish: (() => { restored: boolean; layerRemoved: boolean }) | null = null;
const run: RendererBenchmark["run"] = async (s, mode, warmup, frames, trace = false) => {
  if (finish) throw new Error("previous renderer run not cleaned");
  const before = new XMLSerializer().serializeToString(document.documentElement);
  const start = performance.now();
  const layer = createDocumentLayer(document, "ww-benchmark-layer");
  setPageLook(layer, { font: "Arial, sans-serif", text: "#222", link: "#0645ad", emPx: 14 });
  const painter = createDebrisRenderer(layer);
  const views = new Map<string, { view: PropView | null }>();
  const makeView = (a: DebrisAtom) => createPropView(layer, { role: "body", text: a.text, style: a.style, w: a.w, h: a.h });
  for (const { atom } of tapeAt(s, 0)) views.set(atom.id, { view: makeView(atom) }); // same first publication in both modes
  finish = () => {
    painter.destroy();
    for (const a of views.values()) a.view?.destroy();
    layer.destroy();
    finish = null;
    return { restored: new XMLSerializer().serializeToString(document.documentElement) === before, layerRemoved: !document.getElementById("ww-benchmark-layer") };
  };
  const initMs = performance.now() - start;
  const drawMs: number[] = [], rafGapMs: number[] = [];
  const initialLayerElements = layer.root.childElementCount;
  let peakDomAtoms = 0, peakLayerElements = 0, peakCanvasAtoms = 0, peakBackingPixels = 0;
  let canvasAtomFrames = 0, domAtomFrames = 0, reallocations = 0, finalDomAtoms = 0, finalCanvasAtoms = 0, lastBacking = 0;
  let last: number | null = null;
  let previousScroll = -1;
  for (let f = 0; f < warmup + frames; f++) {
    const stamp = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    const viewport = tapeView(s, f);
    if (viewport.y !== previousScroll) {
      window.scrollTo(0, viewport.y);
      previousScroll = viewport.y;
    }
    const atoms = tapeAt(s, f);
    const measured = f >= warmup;
    if (trace && measured) performance.mark(`ww-debris-draw-start:${f - warmup}`);
    const t = performance.now();
    const surface = mode === "hybrid" ? planDebrisSurface(viewport) : null;
    const paint: DebrisAtom[] = [];
    const retire: { view: PropView | null }[] = [];
    for (const { atom, phase } of atoms) {
      const record = views.get(atom.id);
      if (!record) throw new Error("missing tape identity");
      if (Boolean(rasterDebris(atom, phase, surface))) {
        paint.push(atom);
        if (record.view) retire.push(record);
      } else {
        record.view ??= makeView(atom);
        record.view.moveTo(atom.x, atom.y, atom.angle);
      }
    }
    if (paint.length) {
      const stats = commitDebrisPaint(paint.length, () => painter.draw(viewport, paint), retire);
      lastBacking = stats.backingPixels;
      reallocations = stats.reallocations;
    } else if (lastBacking) {
      const stats = painter.clear();
      lastBacking = stats.backingPixels;
      reallocations = stats.reallocations;
    }
    const elapsed = performance.now() - t;
    if (trace && measured) performance.mark(`ww-debris-draw-end:${f - warmup}`);
    // Exact identity check, outside draw timer. There must be exactly one
    // presentation owner even as the tape switches phase/scroll region.
    const canvasIds = new Set(paint.map((a) => a.id));
    let dom = 0;
    for (const [id, record] of views) {
      if (record.view) dom++;
      if (Boolean(record.view) === canvasIds.has(id)) throw new Error("duplicate or missing paint owner");
    }
    if (dom + paint.length !== s.count || canvasIds.size !== paint.length) throw new Error("paint cardinality mismatch");
    if (measured) {
      drawMs.push(elapsed);
      if (last !== null) rafGapMs.push(stamp - last);
      canvasAtomFrames += paint.length;
      domAtomFrames += dom;
      peakDomAtoms = Math.max(peakDomAtoms, dom);
      peakLayerElements = Math.max(peakLayerElements, layer.root.childElementCount);
      peakCanvasAtoms = Math.max(peakCanvasAtoms, paint.length);
      peakBackingPixels = Math.max(peakBackingPixels, lastBacking);
    }
    finalDomAtoms = dom;
    finalCanvasAtoms = paint.length;
    last = stamp;
  }
  return { mode, scenario: s, initMs, drawMs, rafGapMs, fps: 1000 / summarize(rafGapMs).mean, initialLayerElements, peakDomAtoms, peakLayerElements, peakCanvasAtoms, peakBackingPixels, reallocations, canvasAtomFrames, domAtomFrames, finalDomAtoms, finalCanvasAtoms };
};

(window as unknown as { __wwDebrisBench: RendererBenchmark }).__wwDebrisBench = {
  run,
  cleanup: () => {
    if (!finish) throw new Error("no active renderer run");
    return finish();
  },
};
