// The lab's night (owner, 2026-12-27, mockup draft 9, then closer to draft 1): a desert under a
// crescent moon, a few stars that twinkle, two small named constellations, the glove on its hook, dunes with moonlit crests, ripples and threads of
// wind in the sand, and quiet drafting marks: a faint grid, the floor's ruler in metres and the
// height scale. All of it is drawn behind the room, outside the part of the page the game reads.
const NS = "http://www.w3.org/2000/svg";
type Attrs = Record<string, string | number>;
const make = (doc: Document, tag: string, a: Attrs, parent?: Element) => {
  const e = doc.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
  parent?.append(e);
  return e;
};
const text = (doc: Document, parent: Element, s: string, a: Attrs) => {
  const e = make(doc, "text", a, parent);
  e.textContent = s;
  return e;
};

/** Where the sky is drawn: the room's left edge and width, its floor, and px per metre (the game's scale). */
export type SkyFrame = { x: number; width: number; floor: number; height: number; pxPerMetre: number; unit: string };

/** One small constellation per room, chosen by the room's number; its name is a locale key. */
const CONSTELLATIONS: { stars: [number, number][]; name: string }[] = [
  { stars: [[0, 22], [50, 0], [106, 32], [150, 12], [182, 58], [130, 96], [70, 80]], name: "labSkyLantern" },
  { stars: [[0, 34], [42, 6], [90, 24], [132, 0], [176, 14]], name: "labSkyStair" },
  { stars: [[0, 0], [36, 40], [84, 46], [120, 20], [160, 52]], name: "labSkyCamel" },
];

/** Draws the night into `host` (an absolutely placed box behind the room). `seed` varies the stars per room. */
export const renderSky = (host: Element, frame: SkyFrame, seed: number, t: (key: string) => string) => {
  const doc = host.ownerDocument;
  const { x: L, width, floor, height, pxPerMetre, unit } = frame;
  const W = L + width + 200;
  const svg = make(doc, "svg", { class: "sky", width: W, height, viewBox: `0 0 ${W} ${height}`, "aria-hidden": "true" }, host);
  const defs = make(doc, "defs", {}, svg);
  const grad = (id: string, stops: [number, string][]) => {
    const g = make(doc, "linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    for (const [o, c] of stops) make(doc, "stop", { offset: o, "stop-color": c }, g);
  };
  grad("lab-sky", [[0, "#1c2432"], [0.6, "#141a23"], [1, "#11161e"]]);
  grad("lab-ground", [[0, "#2c394b"], [0.5, "#253140"], [1, "#1c2531"]]);
  grad("lab-dune1", [[0, "#1e2734"], [0.25, "#18202a"], [1, "#151b24"]]);
  grad("lab-dune2", [[0, "#25303f"], [0.3, "#1d2632"], [1, "#1a222d"]]);
  const halo = make(doc, "radialGradient", { id: "lab-halo" }, defs);
  make(doc, "stop", { offset: 0, "stop-color": "#f1ece2", "stop-opacity": 0.07 }, halo);
  make(doc, "stop", { offset: 1, "stop-color": "#f1ece2", "stop-opacity": 0 }, halo);
  make(doc, "rect", { x: 0, y: 0, width: W, height: floor, fill: "url(#lab-sky)" }, svg);

  let r = 1 + (seed % 2147483646);
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  // The drafting grid, very faint: 20 cm, and stronger every metre.
  const grid = make(doc, "g", { class: "grid" }, svg);
  const step = pxPerMetre / 5;
  for (let i = 0, gx = L; gx <= W; gx += step, i++) make(doc, "line", { x1: gx, y1: 0, x2: gx, y2: floor, stroke: "#b9cad8", "stroke-opacity": i % 5 ? 0.018 : 0.04 }, grid);
  for (let i = 0, gy = floor; gy >= 0; gy -= step, i++) make(doc, "line", { x1: L, y1: gy, x2: W, y2: gy, stroke: "#b9cad8", "stroke-opacity": i % 5 ? 0.018 : 0.04 }, grid);
  // Stars: some twinkle.
  for (let i = 0; i < 170; i++) {
    const o = (rnd() * 0.32 + 0.05).toFixed(2);
    const c = make(doc, "circle", { cx: (rnd() * W).toFixed(1), cy: (rnd() * (floor - 80)).toFixed(1), r: (rnd() * 0.8 + 0.25).toFixed(2), fill: "#f1ece2", opacity: o }, svg);
    if (rnd() < 0.3) { c.setAttribute("class", "tw"); c.setAttribute("style", `--o:${o};animation-delay:${(rnd() * 5).toFixed(2)}s`); }
  }
  // The crescent, faint, with the dark of the moon just visible.
  const moon = make(doc, "g", { transform: `translate(${L + width - 340} 130) rotate(-18)`, opacity: 0.62 }, svg);
  make(doc, "circle", { r: 150, fill: "url(#lab-halo)" }, moon);
  make(doc, "circle", { r: 46, fill: "none", stroke: "#f1ece2", "stroke-opacity": 0.05 }, moon);
  make(doc, "path", { d: "M0,-46 A46,46 0 1,0 0,46 A38,46 0 1,1 0,-46 Z", fill: "#efe8da", "fill-opacity": 0.6 }, moon);
  // Two constellations, thin, each named in italic (draft 1: the long stair, the lantern).
  const constellation = (con: (typeof CONSTELLATIONS)[number], cx: number, cy: number) => {
    const g = make(doc, "g", { class: "constellation", opacity: 0.55 }, svg);
    make(doc, "polyline", { points: con.stars.map(([a, b]) => `${cx + a},${cy + b}`).join(" "), fill: "none", stroke: "#d8cfbe", "stroke-opacity": 0.16, "stroke-width": 0.6 }, g);
    for (const [i, [a, b]] of con.stars.entries()) make(doc, "circle", { cx: cx + a, cy: cy + b, r: i % 3 ? 1.4 : 2.2, fill: "#f6f1e7", class: "tw", style: `--o:.75;animation-delay:${(i * 0.7).toFixed(1)}s` }, g);
    text(doc, g, t(con.name), { x: cx + 20, y: cy - 12, fill: "#d8cfbe", "fill-opacity": 0.45, "font-size": 11, "letter-spacing": 2, class: "serif-italic" });
  };
  constellation(CONSTELLATIONS[seed % CONSTELLATIONS.length]!, L + width - 620, 60);
  constellation(CONSTELLATIONS[(seed + 1) % CONSTELLATIONS.length]!, L + 130, 104);
  // Dunes, far to near; each crest catches a little moonlight.
  const dune = (d: string, fill: string, crest: number) => {
    make(doc, "path", { d: `${d} L${W},${floor} L0,${floor} Z`, fill }, svg);
    make(doc, "path", { d, fill: "none", stroke: "#c9d6e1", "stroke-opacity": crest }, svg);
  };
  const f = floor;
  dune(`M0,${f - 92} C${W * 0.15},${f - 110} ${W * 0.25},${f - 128} ${W * 0.36},${f - 114} C${W * 0.48},${f - 100} ${W * 0.56},${f - 74} ${W * 0.66},${f - 88} C${W * 0.78},${f - 102} ${W * 0.88},${f - 134} ${W},${f - 120}`, "url(#lab-dune1)", 0.07);
  dune(`M0,${f - 50} C${W * 0.14},${f - 70} ${W * 0.28},${f - 80} ${W * 0.4},${f - 64} C${W * 0.52},${f - 50} ${W * 0.6},${f - 40} ${W * 0.72},${f - 56} C${W * 0.84},${f - 72} ${W * 0.94},${f - 66} ${W},${f - 54}`, "url(#lab-dune2)", 0.1);
  // The ground: a lighter blue than the sky, with ripples and threads of wind.
  make(doc, "rect", { x: 0, y: floor, width: W, height: height - floor, fill: "url(#lab-ground)" }, svg);
  for (let i = 0; i < 10; i++) {
    const y = floor + 90 + i * 19 + rnd() * 6, x0 = L + rnd() * width, w = 140 + rnd() * 260;
    make(doc, "path", { d: `M${x0.toFixed(0)},${y.toFixed(0)} q${w / 2},-${(4 + rnd() * 4).toFixed(1)} ${w},0`, fill: "none", stroke: "#c9d6e1", "stroke-opacity": (0.04 + rnd() * 0.03).toFixed(3) }, svg);
  }
  for (let i = 0; i < 4; i++) {
    const x0 = L + rnd() * width * 0.8, y = floor + 40 + rnd() * 160, w = 180 + rnd() * 160;
    make(doc, "path", { class: "wind", d: `M${x0.toFixed(0)},${y.toFixed(0)} c${w * 0.3},-10 ${w * 0.6},8 ${w},-4`, fill: "none", stroke: "#e8e1d3", "stroke-opacity": 0.09, "stroke-linecap": "round", "stroke-dasharray": `${w * 0.5} ${w * 0.2} ${w * 0.15} 400`, style: `animation-delay:${(i * 2.3).toFixed(1)}s` }, svg);
  }
  // The ruler along the floor, and the height scale: fine lines, small ticks, quiet labels.
  const ruler = make(doc, "g", { class: "ruler" }, svg);
  make(doc, "line", { x1: L, y1: floor + 0.5, x2: L + width, y2: floor + 0.5, stroke: "#b9cad8", "stroke-opacity": 0.4 }, ruler);
  for (let i = 0; i * pxPerMetre / 10 <= width; i++) {
    const tx = L + i * pxPerMetre / 10, h = i % 10 === 0 ? 7 : i % 5 === 0 ? 4 : 2;
    make(doc, "line", { x1: tx, y1: floor, x2: tx, y2: floor + h, stroke: "#b9cad8", "stroke-opacity": i % 10 ? 0.2 : 0.45 }, ruler);
    if (i % 10 === 0) text(doc, ruler, `${i / 10} ${unit}`, { x: tx + 3, y: floor + 18, fill: "#b9cad8", "fill-opacity": 0.5, "font-size": 9.5 });
  }
  for (let i = 0; i * pxPerMetre / 5 <= floor - 60; i++) {
    const ty = floor - i * pxPerMetre / 5;
    make(doc, "line", { x1: L - 14, y1: ty, x2: L - 14 + (i % 5 ? 3 : 7), y2: ty, stroke: "#93a7b8", "stroke-opacity": i % 5 ? 0.15 : 0.35 }, ruler);
    if (i % 5 === 0 && i) text(doc, ruler, `${i / 5} ${unit}`, { x: L - 18, y: ty + 3, fill: "#93a7b8", "fill-opacity": 0.45, "font-size": 9.5, "text-anchor": "end" });
  }
  // The glove on its hook (draft 1), at the room's foot: a thin stand, the glove hanging, its name.
  const stand = make(doc, "g", { class: "glove-stand", opacity: 0.7 }, svg);
  const sx = L + 26;
  make(doc, "line", { x1: sx, y1: floor, x2: sx, y2: floor - 92, stroke: "#93a7b8", "stroke-opacity": 0.45, "stroke-width": 1.5 }, stand);
  make(doc, "line", { x1: sx - 12, y1: floor - 0.5, x2: sx + 12, y2: floor - 0.5, stroke: "#93a7b8", "stroke-opacity": 0.45, "stroke-width": 1.5 }, stand);
  make(doc, "path", { d: `M${sx},${floor - 88} h14 v6`, fill: "none", stroke: "#93a7b8", "stroke-opacity": 0.5, "stroke-width": 1.2 }, stand);
  // The glove: a cuff, a palm and a thumb, in bone, hanging from the hook.
  make(doc, "path", { d: `M${sx + 8},${floor - 76} h12 v6 h-12 Z M${sx + 6},${floor - 70} h16 v18 q0,8 -8,8 q-8,0 -8,-8 Z M${sx + 22},${floor - 64} q7,2 5,10 l-5,2`, fill: "#e8e1d3", "fill-opacity": 0.16, stroke: "#e8e1d3", "stroke-opacity": 0.55, "stroke-width": 1 }, stand);
  text(doc, stand, t("labGloveStand"), { x: sx - 10, y: floor - 100, fill: "#d8cfbe", "fill-opacity": 0.5, "font-size": 10.5, class: "serif-italic" });
  return svg;
};
