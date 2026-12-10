// The remote-wizard renderer (ADR-021, decision 8): another wizard's positions arrive
// at the update rate and are drawn an interpolation buffer of two update intervals
// behind, so a late update still has a pair to draw between. S12's echo is its first
// user (a past run of yours, replayed); live wizards in rooms use the same renderer.
// Drawn translucent and labeled (ADR-012: echoes and haunts are always labeled).
import type { DocumentLayer } from "./document-layer.js";

/** Updates the buffer holds back: two intervals (ADR-021, decision 8). */
export const INTERPOLATION_INTERVALS = 2;

export type RemoteSample = { t: number; x: number; y: number; facing: 1 | -1 };

/**
 * Samples by arrival time, drawn `INTERPOLATION_INTERVALS × intervalMs` late:
 * between the two samples around that time, held at the last one once it runs out.
 */
export const createInterpolationBuffer = (intervalMs: number, capacity = 16) => {
  const delayMs = INTERPOLATION_INTERVALS * intervalMs;
  const samples: RemoteSample[] = [];
  return {
    delayMs,
    push(s: RemoteSample): void {
      if (samples.length > 0 && s.t <= samples[samples.length - 1]!.t) return; // out of order: dropped
      samples.push(s);
      if (samples.length > capacity) samples.shift();
    },
    /** Where to draw at `now`; null until the first sample is due. */
    at(now: number): RemoteSample | null {
      const t = now - delayMs;
      if (samples.length === 0 || t < samples[0]!.t) return null;
      for (let i = samples.length - 1; i >= 0; i--) {
        const a = samples[i]!;
        if (a.t > t) continue;
        const b = samples[i + 1];
        if (!b) return { ...a, t };
        const k = (t - a.t) / (b.t - a.t);
        return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, facing: k < 0.5 ? a.facing : b.facing };
      }
      return null;
    },
    clear(): void {
      samples.length = 0;
    },
  };
};

export type RemoteWizardKind = "echo" | "live";

/** A wizard drawn from someone else's positions: one element, its label in the element's own attribute. */
export const createRemoteWizard = (layer: DocumentLayer, o: { kind: RemoteWizardKind; label: string; w: number; h: number }) => {
  const doc = layer.root.ownerDocument;
  const el = doc.createElement("div");
  el.className = `remote ${o.kind}`;
  el.dataset["label"] = o.label;
  el.style.width = `${o.w}px`;
  el.style.height = `${o.h}px`;
  el.hidden = true;
  layer.root.appendChild(el);
  let at: { x: number; y: number } | null = null;
  return {
    el,
    /** Draws it with its top-left corner at a document point, or hides it (null). */
    moveTo(p: { x: number; y: number; facing: 1 | -1 } | null): void {
      at = p ? { x: p.x, y: p.y } : null;
      el.hidden = p === null;
      if (p) {
        el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0px)`;
        el.classList.toggle("left", p.facing < 0);
      }
    },
    position: () => (at ? { ...at } : null),
    destroy: () => el.remove(),
  };
};

export type RemoteWizard = ReturnType<typeof createRemoteWizard>;

/** An object an echo carries or threw: drawn from its snapshot's words, never the page's markup (rule 1). */
export const createEchoProp = (layer: DocumentLayer, text: string) => {
  const el = layer.root.ownerDocument.createElement("div");
  el.className = "echo-prop";
  el.textContent = text;
  el.hidden = true;
  layer.root.appendChild(el);
  let at: { x: number; y: number } | null = null;
  return {
    el,
    /** Draws it centred on a document point, or hides it (null). */
    moveTo(p: { x: number; y: number } | null): void {
      at = p;
      el.hidden = p === null;
      if (p) el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0px) translate(-50%, -50%)`;
    },
    position: () => (at ? { ...at } : null),
    destroy: () => el.remove(),
  };
};

export type EchoProp = ReturnType<typeof createEchoProp>;
