// M3 combat prototype: the bugs and spiders (in the document layer, so they scroll with
// the page) and the hearts (in the screen layer, top left). Pools of at most `maxBugs`
// bug elements and `maxSpiders` spiders (a body and its silk each), made as needed; the
// hearts blink while he's safe after a hit. Drawn each frame from the sim's plain data;
// no text of its own but the hearts' label.
import type { DocumentLayer } from "./document-layer.js";
import type { ScreenLayer } from "./screen-layer.js";

/** How long a hit's spark shows, in game seconds (the game ages it; Stop holds it). */
export const IMPACT_SECONDS = 0.3;
export type BugBox = { x: number; y: number; w: number; h: number; dir: -1 | 1; falling: boolean };
/** A spider: its body, and for a hanging one its silk from (ax, ay) down `len`. */
export type SpiderBox = { x: number; y: number; w: number; h: number; mode: "hang" | "wall" | "falling" | "crawl"; ax: number; ay: number; len: number };
export type CombatFrame = { bugs: readonly BugBox[]; spiders: readonly SpiderBox[]; hearts: number; maxHearts: number; safe: boolean; impact?: { x: number; y: number; age: number } | null };

const DOC_CSS = `
.bug { position: absolute; top: 0; left: 0; pointer-events: none; border-radius: 50% 50% 35% 35%;
  background: #2b2b2b; box-shadow: inset 0 -2px 0 #8a6a3c; }
.bug::before, .bug::after { content: ""; position: absolute; bottom: -2px; width: 3px; height: 3px; background: #2b2b2b; border-radius: 1px; }
.bug::before { left: 2px; } .bug::after { right: 2px; }
.bug.falling { rotate: 180deg; }
.bug[hidden] { display: none; }
.spider { position: absolute; top: 0; left: 0; pointer-events: none; border-radius: 50%;
  background: #1d1d1d; box-shadow: 0 0 0 2px rgba(29, 29, 29, .35); }
.spider::before, .spider::after { content: ""; position: absolute; top: 3px; width: 18px; height: 2px; left: -3px;
  background: linear-gradient(90deg, #1d1d1d 0 4px, transparent 4px 14px, #1d1d1d 14px); }
.spider::after { top: 6px; }
.spider.falling { rotate: 180deg; }
.silk { position: absolute; top: 0; left: 0; width: 1px; pointer-events: none; background: rgba(120, 120, 120, .8); }
.spider[hidden], .silk[hidden] { display: none; }
.melee-impact { position: absolute; top: 0; left: 0; width: 44px; height: 44px; margin: -22px; pointer-events: none; z-index: 3;
  background: radial-gradient(circle, #fff 0 18%, #ffe27a 34%, #ffb020 70%); filter: drop-shadow(0 0 3px #fff) drop-shadow(0 0 6px rgba(255, 190, 60, .8));
  clip-path: polygon(50% 0, 59% 32%, 85% 12%, 70% 43%, 100% 50%, 70% 59%, 85% 88%, 59% 69%, 50% 100%, 41% 69%, 15% 88%, 30% 59%, 0 50%, 30% 43%, 15% 12%, 41% 32%); }
.melee-impact[hidden] { display: none; }
@media (prefers-reduced-motion: reduce) { .melee-impact { filter: none; } }
`;
const SCREEN_CSS = `
.hearts { position: fixed; top: 10px; left: 10px; display: flex; gap: 4px; pointer-events: none; }
.heart { width: 14px; height: 13px; background: #d6336c;
  clip-path: path("M7 13 L1 6.5 A3.3 3.3 0 0 1 7 2.5 A3.3 3.3 0 0 1 13 6.5 Z"); }
.heart.empty { background: rgba(120, 120, 120, .45); }
.hearts.safe { animation: ww-blink .2s steps(2) infinite; }
@keyframes ww-blink { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .hearts.safe { animation: none; opacity: .6; } }
`;

export type CombatView = {
  draw(frame: CombatFrame): void;
  /** Our elements in the document layer now (bugs, spiders and silk, showing or hidden). */
  count(): number;
  destroy(): void;
};

export const createCombatView = (layer: DocumentLayer, screen: ScreenLayer, maxBugs: number, maxSpiders: number, heartsLabel: (n: number) => string): CombatView => {
  const doc = layer.root.ownerDocument;
  const docStyle = doc.createElement("style");
  docStyle.textContent = DOC_CSS;
  layer.root.appendChild(docStyle);
  const screenStyle = doc.createElement("style");
  screenStyle.textContent = SCREEN_CSS;
  const row = doc.createElement("div");
  row.className = "hearts";
  row.setAttribute("role", "img");
  screen.root.append(screenStyle, row);
  const pool: HTMLElement[] = [];
  const spiderPool: { body: HTMLElement; silk: HTMLElement }[] = [];
  let burst: HTMLElement | null = null;
  const reduced = doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  let shownHearts = -1;
  let shownMax = -1;
  return {
    draw({ bugs, spiders, hearts, maxHearts, safe, impact }) {
      if (impact && !burst) {
        burst = doc.createElement("div");
        burst.className = "melee-impact";
        burst.setAttribute("aria-hidden", "true");
        layer.root.appendChild(burst);
      }
      if (burst) {
        burst.hidden = !impact;
        if (impact) {
          // Seen (owner, 2026-12-27: "so subtle that I cannot even see it"): full for the first
          // third of its life, then fading as it grows.
          const t = Math.min(1, Math.max(0, impact.age / IMPACT_SECONDS));
          // The grow goes inside the transform, after the move: as its own scale property it
          // would scale the move too, and the star would sweep across the page (owner, 2026-12-27).
          burst.style.transform = `translate(${impact.x}px, ${impact.y}px) scale(${reduced ? 1 : 0.7 + 0.6 * t})`;
          burst.style.opacity = String(t < 1 / 3 ? 1 : 1.5 * (1 - t));
        }
      }
      const list = bugs.slice(0, maxBugs);
      while (pool.length < list.length) {
        const el = doc.createElement("div");
        el.className = "bug";
        el.hidden = true;
        layer.root.appendChild(el);
        pool.push(el);
      }
      pool.forEach((el, i) => {
        const b = list[i];
        if (!b) {
          el.hidden = true;
          return;
        }
        el.style.width = `${b.w}px`;
        el.style.height = `${b.h}px`;
        // Facing left is a flip inside the transform, after the move (a scale property would mirror the move).
        el.style.transform = `translate(${b.x}px, ${b.y}px)${b.dir === -1 ? " scaleX(-1)" : ""}`;
        el.classList.toggle("left", b.dir === -1);
        el.classList.toggle("falling", b.falling);
        el.hidden = false;
      });
      const shown = spiders.slice(0, maxSpiders);
      while (spiderPool.length < shown.length) {
        const silk = doc.createElement("div");
        silk.className = "silk";
        silk.hidden = true;
        const body = doc.createElement("div");
        body.className = "spider";
        body.hidden = true;
        layer.root.append(silk, body);
        spiderPool.push({ body, silk });
      }
      spiderPool.forEach(({ body, silk }, i) => {
        const s = shown[i];
        if (!s) {
          body.hidden = true;
          silk.hidden = true;
          return;
        }
        body.style.width = `${s.w}px`;
        body.style.height = `${s.h}px`;
        body.style.transform = `translate(${s.x}px, ${s.y}px)`;
        body.classList.toggle("falling", s.mode === "falling");
        body.hidden = false;
        silk.hidden = s.mode !== "hang";
        if (s.mode === "hang") {
          silk.style.height = `${s.len}px`;
          silk.style.transform = `translate(${s.ax}px, ${s.ay}px)`;
        }
      });
      if (hearts !== shownHearts || maxHearts !== shownMax) {
        shownHearts = hearts;
        shownMax = maxHearts;
        row.replaceChildren(
          ...Array.from({ length: maxHearts }, (_, i) => {
            const h = doc.createElement("span");
            h.className = i < hearts ? "heart" : "heart empty";
            return h;
          }),
        );
        row.setAttribute("aria-label", heartsLabel(hearts));
      }
      row.classList.toggle("safe", safe);
    },
    count: () => pool.length + spiderPool.length * 2 + (burst ? 1 : 0),
    destroy() {
      for (const el of pool) el.remove();
      pool.length = 0;
      for (const { body, silk } of spiderPool) {
        body.remove();
        silk.remove();
      }
      spiderPool.length = 0;
      burst?.remove();
      burst = null;
      docStyle.remove();
      screenStyle.remove();
      row.remove();
    },
  };
};
