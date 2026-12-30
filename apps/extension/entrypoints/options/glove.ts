// The glove and the lab's time (owner, 2026-12-27: "I can stop time and flag ... his head, his
// pose, animation, specific parts of animation ... objects flying, objects clipping, any type of
// element"). G puts the glove on or hangs it back up; with it on, the mouse no longer measures:
// it names what is under it, and a click flags it. Z stops and starts time, and period steps one
// frame while stopped. Flags ride in the URL (`flags=`), like every verdict: nothing is saved.
import type { GameInstance } from "../../lib/game-instance";
import { decodeFlags, encodeFlags, propsAt, type Flag, type FlagLevel, type FlagWhat, type Inspectable } from "../../lib/lab-inspect";
import { createRecord, sceneOf, type Scene } from "../../lib/lab-scene";
import { nextScale, readGesture, type StrokePoint } from "../../lib/lab-gestures";
import { WIZARD_SIZE } from "@webwiz/render";

export type GloveDeps = {
  t: (key: string) => string;
  tn: (key: string, ...subs: (string | number)[]) => string;
  game: () => GameInstance | undefined;
  /** The section a document x is in, and its id. */
  sectionAt: (x: number) => string;
  /** Metres along the floor and up from it, for a document point. */
  metresAt: (x: number, y: number) => { along: string; up: string };
  /** A speed in px/s, as m/s on Jay's scale. */
  mps: (pxPerS: number) => string;
  /** Whether an event is over the walk or Jay, not the instruments or the game's open menus. */
  onWalk: (e: Event) => boolean;
  /** The flags changed: write the URL, redraw the sheet. */
  changed: () => void;
  initial: string;
  /** Jay's drawn height, px (his height setting on the room's scale). */
  jayHeightPx: () => number;
};

const SCALES = [1, 0.5, 0.25, 0.1] as const;
const SCALE_TEXT: Record<number, string> = { 1: "1", 0.5: "½", 0.25: "¼", 0.1: "⅒", 0: "0" };
const SVG = "http://www.w3.org/2000/svg";
/** How long a press is held, still, before it plants a flag; and how far it may wander. */
const HOLD_MS = 450;
const HOLD_SLOP_PX = 6;
const DOUBLE_TAP_MS = 350;
const typing = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

export const mountGlove = (ui: HTMLElement, d: GloveDeps) => {
  const { t, tn } = d;
  const flags: Flag[] = decodeFlags(d.initial);
  let worn = false;
  let goScale = 1; // the scale Z goes back to

  // The bench bar: the glove, the time scale, stop or go, one step, and the game's step count.
  const bar = document.createElement("div");
  bar.id = "bench";
  bar.className = "bench";
  const btn = (cls: string, text: string, onClick: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = text;
    b.addEventListener("click", () => { onClick(); b.blur(); });
    return b;
  };
  const gloveBtn = btn("bench-glove", t("labGlove"), () => wear(!worn));
  const label = document.createElement("span");
  label.className = "bench-label";
  label.textContent = t("labTime");
  const scaleBtns = SCALES.map((s) => { const b = btn("bench-scale", SCALE_TEXT[s]!, () => setScale(s)); b.dataset.scale = String(s); return b; });
  const stopBtn = btn("bench-stop", t("labTimeStop"), () => toggleTime());
  const stepBtn = btn("bench-step", `${t("labTimeStep")} ›`, () => step());
  const stepNo = document.createElement("span");
  stepNo.className = "bench-steps";
  bar.append(gloveBtn, label, ...scaleBtns, stopBtn, stepBtn, stepNo);

  // What the glove is over, and the flags' pins: drawn in the viewport, again on every scroll.
  const layer = document.createElementNS(SVG, "svg");
  layer.id = "glove-layer";
  layer.setAttribute("class", "glove-layer");
  const read = document.createElement("div");
  read.id = "glove-read";
  read.className = "glove-read";
  read.hidden = true;
  // What the glove does, while it is on (owner, 2026-12-27: "I don't know what to do with the glove").
  const hint = document.createElement("div");
  hint.id = "glove-hint";
  hint.className = "glove-hint";
  hint.hidden = true;
  // It moves and folds (owner, 2026-12-27: "covering the whole situation ... move it away or just
  // close it"): dragged by its title, folded to the title alone with − or H.
  const head = document.createElement("div");
  head.className = "hint-head";
  const title = document.createElement("span");
  title.textContent = t("labGloveHintTitle");
  const fold = document.createElement("button");
  fold.type = "button";
  fold.className = "hint-fold";
  head.append(title, fold);
  const body = document.createElement("div");
  body.className = "hint-body";
  for (const k of ["labGloveHintGrab", "labGloveHintFlag", "labGloveHintMeh", "labGloveHintPin", "labGloveHintGestures", "labGloveHintTime", "labGloveHintCut"]) {
    const p = document.createElement("p");
    p.textContent = t(k);
    body.append(p);
  }
  hint.append(head, body); // the planes stack goes after them (planes-stack.ts), shown folded too
  let folded = false;
  const drawFold = () => {
    hint.classList.toggle("folded", folded);
    fold.textContent = folded ? "+" : "−";
    fold.setAttribute("aria-label", t(folded ? "labGloveHintOpen" : "labGloveHintFold"));
    fold.setAttribute("aria-expanded", String(!folded));
  };
  const toggleFold = () => { folded = !folded; drawFold(); };
  drawFold();
  fold.addEventListener("click", () => { toggleFold(); fold.blur(); });
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target === fold) return;
    e.preventDefault();
    const r = hint.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      hint.style.left = `${Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx))}px`;
      hint.style.top = `${Math.max(0, Math.min(innerHeight - 24, m.clientY - dy))}px`;
      hint.style.bottom = "auto";
    };
    const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); };
    head.addEventListener("pointermove", move);
    head.addEventListener("pointerup", up);
  });
  // The hold ring: how long until a press becomes a flag.
  const ring = document.createElement("div");
  ring.id = "flag-hold";
  ring.className = "flag-hold";
  ring.hidden = true;
  ring.style.setProperty("--hold", `${HOLD_MS}ms`);
  let hold: { x: number; y: number; timer: number } | null = null;
  /** The flag just planted, until its card closes: Escape there takes it back. */
  let fresh: Flag | null = null;
  // A flag's card: red or yellow, its note, and remove.
  const card = document.createElement("div");
  card.id = "flag-card";
  card.className = "flag-card";
  card.hidden = true;
  const levels = (["bug", "meh"] as const).map((lv) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `level ${lv}`;
    b.dataset.level = lv;
    b.textContent = t(`labFlagLevel_${lv}`);
    b.addEventListener("click", () => { if (editing) { editing.level = lv; drawCard(); d.changed(); draw(); } note.focus(); });
    return b;
  });
  const note = document.createElement("input");
  note.id = "flag-note";
  note.className = "flag-note";
  note.placeholder = t("labFlagNote");
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove";
  remove.textContent = t("labFlagRemove");
  remove.addEventListener("click", () => { if (editing) removeFlag(flags.indexOf(editing)); });
  const row = document.createElement("div");
  row.className = "levels";
  row.append(...levels, remove);
  card.append(row, note);
  // Under the pocket and the settings tray (owner: the pins sat on top of the settings); the card stays on top.
  const pocketEl = ui.querySelector("#pocket");
  for (const n of [bar, layer, read, hint]) ui.insertBefore(n, pocketEl);
  ui.append(card, ring);

  const scaleNow = () => d.game()?.timeScale?.() ?? 1;
  const setScale = (s: number) => {
    d.game()?.setTimeScale?.(s);
    if (s > 0) goScale = s;
    drawBar();
  };
  const toggleTime = () => setScale(scaleNow() === 0 ? goScale : 0);
  const step = () => {
    if (scaleNow() !== 0) setScale(0);
    d.game()?.stepFrame?.();
  };
  const drawBar = () => {
    const s = scaleNow();
    gloveBtn.setAttribute("aria-pressed", String(worn));
    for (const b of scaleBtns) b.setAttribute("aria-pressed", String(s !== 0 && Number(b.dataset.scale) === s));
    stopBtn.textContent = t(s === 0 ? "labTimeGo" : "labTimeStop");
    stopBtn.setAttribute("aria-pressed", String(s === 0));
    stepBtn.disabled = d.game() === undefined;
    const steps = d.game()?.status().steps;
    stepNo.textContent = steps === undefined ? "" : tn("labStepNo", steps);
    document.documentElement.classList.toggle("glove-worn", worn);
    document.documentElement.classList.toggle("time-stopped", s === 0);
  };

  // --- what is under the glove -------------------------------------------------------------
  const kindOf = (p: { look: "image" | "text" | null; atoms: number; chars: number }) =>
    p.look === "image" ? "image" : p.atoms > 1 ? "words" : p.look === "text" || p.chars > 0 ? "word" : "thing";
  type Under = { what: FlagWhat; box: { x: number; y: number; w: number; h: number; angle: number } | null };
  const under = (clientX: number, clientY: number): Under => {
    const g = d.game();
    const x = clientX + scrollX, y = clientY + scrollY;
    const jay = g?.jayAt?.(clientX, clientY);
    if (jay) return { what: { k: "jay", parts: jay.parts, motion: jay.motion, phase: jay.phase }, box: null };
    if (g) {
      const s = g.status();
      const bodies: Inspectable[] = s.props.props.map((p) => ({
        obj: String(p.obj), kind: kindOf(p), phase: p.phase, plane: p.plane, at: p.at, angle: p.angle, size: p.size, v: p.v, sleeping: p.sleeping,
      }));
      const [hit] = propsAt({ x, y }, bodies, g.level().solids);
      if (hit) {
        const clip = hit.clips[0];
        return {
          what: { k: "prop", kind: hit.kind, phase: hit.phase, plane: hit.plane ?? "play", speed: hit.speed, clip: clip ? { with: clip.with, depth: clip.depth } : null },
          box: hit.at ? { x: hit.at.x, y: hit.at.y, w: hit.size.w, h: hit.size.h, angle: hit.angle ?? 0 } : null,
        };
      }
    }
    const el = document.elementsFromPoint(clientX, clientY).find((e) => e instanceof HTMLElement && e.dataset.specimen && e.closest("#arena"));
    if (el instanceof HTMLElement && el.dataset.specimen) {
      const r = el.getBoundingClientRect();
      return { what: { k: "el", specimen: el.dataset.specimen }, box: { x: r.left + scrollX + r.width / 2, y: r.top + scrollY + r.height / 2, w: r.width, h: r.height, angle: 0 } };
    }
    return { what: { k: "pt" }, box: null };
  };
  /** A flag's subject in words. */
  const describe = (w: FlagWhat, at: { x: number; y: number }): string => {
    switch (w.k) {
      case "jay": return tn("labFlagJay", w.parts.map((p) => t(`labPart_${p}`)).join(" · "), t(`labMotion_${w.motion}`), Math.round(w.phase * 100));
      case "prop": {
        const base = tn("labFlagProp", t(`labKind_${w.kind}`), t(`labPhase_${w.phase}`), t(`labPlane_${w.plane}`), d.mps(w.speed));
        return w.clip ? `${base}; ${tn("labFlagClip", Math.round(w.clip.depth), t(`labClip_${w.clip.with}`))}` : base;
      }
      case "el": return tn("labFlagEl", w.specimen);
      case "pt": { const m = d.metresAt(at.x, at.y); return tn("labFlagPt", m.along, m.up); }
    }
  };
  // The record: Jay every step for the last two seconds, in memory only (lab-scene.ts).
  const record = createRecord();
  const sample = () => {
    const g = d.game();
    const s = g?.status(), a = g?.jayAngles?.();
    if (s && a) record.push({ step: s.steps, motion: a.motion, contact: s.wizard.contact, head: a.head, lean: a.lean });
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  /** The scene around him now: what he is in and on, what touches him, and the record summed up. */
  const sceneNow = (): Scene | null => {
    const g = d.game();
    const s = g?.status();
    if (!g || !s) return null;
    const feet = s.wizard.y + WIZARD_SIZE.h, h = d.jayHeightPx();
    const jay = { x: s.wizard.x, y: feet - h, w: WIZARD_SIZE.w, h };
    const blocks = [...document.querySelectorAll<HTMLElement>("#arena .specimen[data-specimen]")].flatMap((el) => {
      const r = el.getBoundingClientRect();
      return el.dataset.specimen === "floor" || r.width === 0 ? [] : [{ name: el.dataset.specimen!, box: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height } }];
    });
    const props = s.props.props.flatMap((p) => (p.at && p.phase !== "carried" ? [{ kind: kindOf(p), at: p.at, size: p.size }] : []));
    return sceneOf({ samples: record.samples(), step: s.steps, jay, ground: s.wizard.ground ?? "air", blocks, props });
  };
  /** A scene in words, for the sheet and the report. */
  const sceneText = (c: Scene): string => {
    const parts = [
      c.inside.length ? tn("labSceneIn", c.inside.join(", ")) : t("labSceneInNone"),
      tn("labSceneOn", c.on.length ? c.on.map((k) => `${k.n} ${t(`labKind_${k.kind}`)}`).join(", ") : t(`labGround_${c.ground}`)),
    ];
    if (c.touching) parts.push(tn("labSceneTouching", c.touching));
    parts.push(c.kickedS === null ? t("labSceneNoKick") : tn("labSceneKicked", c.kickedS.toFixed(1)));
    if (c.head) parts.push(tn("labSceneHead", Math.round(c.head.turned), Math.round(c.head.min), Math.round(c.head.max), c.from, c.to));
    if (c.motions.length) parts.push(tn("labSceneMotions", c.motions.map((m) => t(`labMotion_${m}`)).join(" → ")));
    return parts.join("; ");
  };
  /** When a flag was placed: the game's step and the time scale. */
  const when = (f: Flag) => tn("labFlagWhen", f.frame, f.scale === 0 ? t("labTimeStopped") : `${SCALE_TEXT[f.scale] ?? f.scale}×`);

  // --- drawing ---------------------------------------------------------------------------
  let hover: (Under & { at: { x: number; y: number } }) | null = null;
  let editing: Flag | null = null;
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, a: Record<string, string | number>, parent: Element = layer) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
    parent.append(e);
    return e;
  };
  const draw = () => {
    layer.replaceChildren();
    read.hidden = true;
    for (const [i, f] of flags.entries()) {
      const x = f.x - scrollX, y = f.y - scrollY;
      if (x < -40 || y < -40 || x > innerWidth + 40 || y > innerHeight + 40) continue;
      const g = el("g", { class: `pin ${f.level}`, transform: `translate(${x},${y})` });
      g.dataset.flag = String(i);
      el("line", { x1: 0, y1: 0, x2: 0, y2: -26, class: "pole" }, g);
      el("path", { d: "M0,-26 L15,-21 L0,-16 Z", class: "pennant" }, g);
      el("circle", { cx: 0, cy: 0, r: 2.5, class: "foot" }, g);
      el("text", { x: 4, y: -28, class: "pin-no" }, g).textContent = String(i + 1);
    }
    hint.hidden = !worn;
    if (!worn || !hover) return;
    const b = hover.box;
    if (b) {
      el("rect", { x: -b.w / 2, y: -b.h / 2, width: b.w, height: b.h, class: "aim", transform: `translate(${b.x - scrollX},${b.y - scrollY}) rotate(${(b.angle * 180) / Math.PI})` });
    }
    read.hidden = false;
    read.textContent = describe(hover.what, hover.at);
    read.style.left = `${hover.at.x - scrollX + 18}px`;
    read.style.top = `${hover.at.y - scrollY + 16}px`;
  };

  // --- the glove on, and its clicks ----------------------------------------------------------
  const wear = (on: boolean) => {
    worn = on;
    if (!on) hover = null;
    document.querySelector(".glove-stand")?.classList.toggle("worn", on);
    drawBar();
    draw();
  };
  const drawCard = () => { for (const b of levels) b.setAttribute("aria-pressed", String(editing?.level === b.dataset.level)); };
  const openCard = (f: Flag, clientX: number, clientY: number) => {
    editing = f;
    note.value = f.note;
    card.hidden = false;
    card.style.left = `${Math.min(clientX + 18, innerWidth - 300)}px`;
    card.style.top = `${Math.max(8, clientY - 70)}px`;
    drawCard();
    // At once, so the first key typed is the note's, not Jay's (the press itself is cancelled, so focus stays).
    note.focus();
    window.setTimeout(() => { if (editing === f && document.activeElement !== note) note.focus(); }, 0);
  };
  const closeNote = (save: boolean) => {
    if (!editing) return;
    fresh = null;
    if (save) editing.note = note.value.trim();
    editing = null;
    note.blur(); // the keys are Jay's and the bench's again
    card.hidden = true;
    note.value = "";
    d.changed();
    draw();
  };
  const removeFlag = (i: number) => {
    if (i < 0) return;
    if (editing === flags[i]) { editing = null; fresh = null; note.blur(); card.hidden = true; note.value = ""; }
    flags.splice(i, 1);
    d.changed();
    draw();
  };
  note.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); closeNote(true); }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      // A flag planted by mistake: Escape on its first card takes it back. An older flag's note is kept.
      if (editing && editing === fresh && !note.value.trim()) removeFlag(flags.indexOf(editing));
      else closeNote(true);
    }
  });
  // A press outside the card puts it away, keeping the note.
  window.addEventListener("pointerdown", (e) => {
    if (editing && !(e.target instanceof Node && card.contains(e.target))) closeNote(true);
  }, { capture: true });
  // A pin opens its card, glove on or off.
  layer.addEventListener("click", (e) => {
    const pin = e.target instanceof Element ? e.target.closest<SVGGElement>(".pin") : null;
    const f = pin ? flags[Number(pin.dataset.flag)] : undefined;
    if (f) openCard(f, e.clientX, e.clientY);
  });

  // The hook in the sky puts it on too (draft 1: it hangs there).
  window.addEventListener("pointerdown", (e) => {
    if (e.button === 0 && e.target instanceof Element && e.target.closest(".glove-stand")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      wear(!worn);
    }
  }, { capture: true });
  // With the glove on, the walk's presses are the glove's, not the game's (its reach ring, a link) or the measure's.
  for (const type of ["pointerdown", "pointerup", "click"] as const) {
    window.addEventListener(type, (e) => {
      if (!worn || !d.onWalk(e) || (e as MouseEvent).button !== 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // The release ends the stroke here: this listener stops it reaching any other.
      if (type === "pointerup") { document.documentElement.classList.remove("glove-pressing"); finishStroke(e as PointerEvent); }
      if (type !== "pointerdown") return;
      startHold(e as PointerEvent);
    }, { capture: true });
  }
  // A flag takes a press held still (owner, 2026-12-27: "I'm constantly putting flags everywhere
  // ... by accident"): a ring fills under the glove; letting go or moving first plants nothing.
  const startHold = (pe: PointerEvent) => {
    cancelHold();
    document.documentElement.classList.add("glove-pressing");
    const x = pe.clientX, y = pe.clientY;
    // What was under the glove, and the game's step, when the press began: the thing being flagged.
    const at = { x: x + scrollX, y: y + scrollY };
    const g = d.game();
    const flag: Flag = { section: d.sectionAt(at.x), frame: g?.status().steps ?? 0, scale: scaleNow(), x: at.x, y: at.y, what: under(x, y).what, note: "", scene: sceneNow(), level: pe.shiftKey ? "meh" : "bug" };
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    ring.classList.toggle("meh", flag.level === "meh");
    ring.hidden = false;
    ring.classList.remove("filling");
    void ring.getBoundingClientRect(); // restart the fill
    ring.classList.add("filling");
    stroke = [{ x, y, t: performance.now() }];
    hold = { x, y, timer: window.setTimeout(() => {
      hold = null;
      stroke = null;
      ring.hidden = true;
      flags.push(flag);
      fresh = flag;
      d.changed();
      draw();
      openCard(flag, x, y);
    }, HOLD_MS) };
  };
  const cancelHold = () => {
    if (hold) window.clearTimeout(hold.timer);
    hold = null;
    ring.hidden = true;
    ring.classList.remove("filling");
  };
  // The stroke since the press: a gesture once it moves off the spot (owner, 2026-12-27: "gestures").
  let stroke: StrokePoint[] | null = null;
  let lastTap = -Infinity;
  const said = document.createElement("div");
  said.id = "gesture-said";
  said.className = "gesture-said";
  said.hidden = true;
  ui.append(said);
  let saidTimer = 0;
  const say = (text: string, x: number, y: number) => {
    said.textContent = text;
    said.style.left = `${x}px`;
    said.style.top = `${y}px`;
    said.hidden = false;
    window.clearTimeout(saidTimer);
    saidTimer = window.setTimeout(() => { said.hidden = true; }, 900);
  };
  const plant = (x: number, y: number, level: FlagLevel) => {
    const at = { x: x + scrollX, y: y + scrollY };
    const flag: Flag = { section: d.sectionAt(at.x), frame: d.game()?.status().steps ?? 0, scale: scaleNow(), x: at.x, y: at.y, what: under(x, y).what, note: "", scene: sceneNow(), level };
    flags.push(flag);
    fresh = flag;
    d.changed();
    draw();
    openCard(flag, x, y);
  };
  // The glove holds something taken at the press (G2): the drag carries it, the release lets it go.
  let carrying = false;
  const finishStroke = (e: PointerEvent) => {
    const points = stroke;
    const wasHolding = hold !== null;
    const carried = carrying;
    cancelHold();
    stroke = null;
    if (carrying) { carrying = false; d.game()?.gloveLetGo?.(); }
    if (!points) return;
    points.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    // Still, and let go early: a tap. Two quick taps stop or start time; one says how to flag.
    if (wasHolding) {
      const now = performance.now();
      if (now - lastTap < DOUBLE_TAP_MS) { lastTap = -Infinity; toggleTime(); say(t(scaleNow() === 0 ? "labGestureStopped" : "labGestureGoing"), e.clientX, e.clientY); }
      else { lastTap = now; say(t("labGestureHold"), e.clientX, e.clientY); }
      return;
    }
    if (carried) return; // a carry, not a gesture
    const g = readGesture(points);
    if (g?.kind === "circle") { plant(g.centre.x, g.centre.y, e.shiftKey ? "meh" : "bug"); return; }
    if (g?.kind === "swipe" && g.dir === "right" && scaleNow() === 0) { step(); say(t("labGestureStep"), e.clientX, e.clientY); return; }
    if (g?.kind === "swipe" && (g.dir === "left" || g.dir === "right")) {
      setScale(nextScale(SCALES, scaleNow(), g.dir));
      say(scaleNow() === 0 ? t("labGestureStopped") : `${SCALE_TEXT[scaleNow()] ?? scaleNow()} ×`, e.clientX, e.clientY);
      return;
    }
    // Any other stroke is a cut (G3): a blade across the text it crosses. A level swipe never
    // crosses a bond (they run along the line), so time's swipes and cuts don't meet.
    const cut = d.game()?.gloveCut?.(points.map((q) => ({ x: q.x + scrollX, y: q.y + scrollY })));
    if (cut?.refused) say(t("labGestureCutRefused"), e.clientX, e.clientY);
    else if (cut && cut.cut > 0) say(t("labGestureCut"), e.clientX, e.clientY);
  };
  window.addEventListener("pointerup", (e) => { document.documentElement.classList.remove("glove-pressing"); finishStroke(e); }, { capture: true });
  window.addEventListener("pointercancel", () => {
    document.documentElement.classList.remove("glove-pressing");
    cancelHold();
    stroke = null;
    if (carrying) { carrying = false; d.game()?.gloveLetGo?.(); }
  }, { capture: true });
  window.addEventListener("pointermove", (e) => {
    if (!stroke) return;
    if (carrying) d.game()?.gloveTo?.(e.clientX + scrollX, e.clientY + scrollY);
    stroke.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP_PX) {
      // Held still it flags; dragged, the glove takes what was under the press (G2), through the
      // room for a prop of ours, and carries it from there.
      const from = hold;
      window.clearTimeout(hold.timer); hold = null; ring.hidden = true; ring.classList.remove("filling");
      const took = d.game()?.gloveTake?.(from.x + scrollX, from.y + scrollY) ?? "none";
      carrying = took === "held" || took === "asking";
    }
  }, { capture: true, passive: true });
  window.addEventListener("pointermove", (e) => {
    if (!worn) return;
    hover = d.onWalk(e) ? { ...under(e.clientX, e.clientY), at: { x: e.clientX + scrollX, y: e.clientY + scrollY } } : null;
    draw();
  }, { passive: true });
  window.addEventListener("scroll", draw, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (typing(e) || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "KeyG") wear(!worn);
    else if (e.key === "?" && worn) toggleFold();
    else if (e.code === "KeyZ") toggleTime();
    else if (e.code === "Period") step();
    else return;
    e.preventDefault();
  });

  drawBar();
  draw();
  return {
    worn: () => worn,
    /** The plane of the piece under the glove (the planes stack lights its row). */
    hoverPlane: () => (worn && hover?.what.k === "prop" ? hover.what.plane : null),
    /** The bar and the hover keep up with the game (every tenth of a second). */
    update: () => { drawBar(); if (worn && hover && scaleNow() !== 0) draw(); },
    param: () => encodeFlags(flags),
    /** A section's flags, as lines: number, subject, when, and the note. */
    lines: (section: string) => flags.flatMap((f, i) => f.section === section
      ? [`⚑ ${i + 1} · ${t(`labFlagLevel_${f.level}`)} · ${describe(f.what, f)} — ${when(f)}${f.note ? ` — “${f.note}”` : ""}`, ...(f.scene ? [`   ${t("labScene")}: ${sceneText(f.scene)}`] : [])] : []),
    /** A section's flags for the test sheet: each with its number and level, to draw with a remove button. */
    items: (section: string) => flags.flatMap((f, i) => f.section === section
      ? [{ i, level: f.level, text: `⚑ ${i + 1} · ${describe(f.what, f)} — ${when(f)}${f.note ? ` — “${f.note}”` : ""}`, scene: f.scene ? `${t("labScene")}: ${sceneText(f.scene)}` : "" }] : []),
    remove: (i: number) => removeFlag(i),
    count: () => flags.length,
  };
};
