// Grab, carry, throw and heal (extension doc, Section 5.8; slice 3). Every step goes
// through the room authority (ADR-011) as the ADR-002 messages, and nothing happens
// before it confirms: a grab lifts nothing until it's granted, a throw launches
// nothing until it's accepted, a heal removes nothing until it's done. Locally the
// authority is withLatency(LocalRoomAuthority): 250 ms round trips in the latency
// build, so the game is built for a real server's delays from the start.
//
// The grab sequence: classify what's in reach (adapters' liftableAt) → snapshot it
// (ADR-008) → draw the prop from the snapshot and an opaque "missing" placeholder
// over its spot → a physics body (mass = area × density) → carried (kinematic) →
// thrown (a dynamic bullet) → settles → heals home after HEAL_AFTER_S.
//
// The hit test reads layout, so a grab press is handled in the task after the frame
// (with the scan), never inside the frame (ADR-019).
import { anchorAt, boxOf, createClassifier, liftableAt, readPage, type GrabTarget, type Reading } from "@webwiz/adapters";
import type { PropPhysics } from "@webwiz/content";
import { codePointStart, seededRng, type Anchor, type ObjectId, type PropSnapshot, type Rest, type RoomAuthority } from "@webwiz/protocol";
import { createPlaceholder, createPropView, setPageLook, type DocumentLayer, type Placeholder, type PropView } from "@webwiz/render";
import { createPhysics, type ClassifierRule, type Hit, type Level, type Physics, type Wizard } from "@webwiz/sim";

/** A resting prop floats home this long after it settled. */
export const HEAL_AFTER_S = 15;
/** Objects the game mints for its local room carry this prefix, so they never collide
 * with IDs a room server mints (week 6, answer 7; ADR doc, ObjectId). */
export const LOCAL_OBJECT_PREFIX = "l:";
/** How long floating home takes. */
const HEAL_FLOAT_S = 0.5;
/** How far in front of the wizard a grab reaches, px. */
const REACH_PX = 14;
const SNAPSHOT_TEXT_MAX = 200;
const STEP_S = 1 / 60;

export type PropPhase = "reaching" | "carried" | "throwing" | "flying" | "settling" | "resting" | "healing";

type Prop = {
  obj: ObjectId;
  phase: PropPhase;
  ownership: number;
  snapshot: PropSnapshot;
  /** px, for drawing and the body. */
  size: { w: number; h: number };
  target: GrabTarget;
  /** The source anchor's box when it was taken: the placeholder follows its moves. */
  anchorBoxAtGrab: { x: number; y: number } | null;
  body: number | null;
  view: PropView | null;
  placeholder: Placeholder | null;
  restSteps: number;
  /** Floating home: from where it was to the centre of its spot, measured when the heal was confirmed. */
  float: { from: { x: number; y: number }; to: { x: number; y: number }; t: number } | null;
};

export type GrabRecord = { obj: ObjectId; kind: string; requestedAt: number; answeredAt: number | null; granted: boolean | null };

export type PropsStatus = {
  props: { obj: ObjectId; phase: PropPhase; ownership: number; kind: string }[];
  grabs: GrabRecord[];
  statics: { alive: number; wanted: number };
};

export type PropsOptions = {
  doc: Document;
  win: Window;
  root: Element;
  layer: DocumentLayer;
  room: RoomAuthority;
  rules: readonly ClassifierRule[];
  physics: PropPhysics;
  gravityPx: number;
  now: () => number;
};

const fileNameOf = (src: string): string | undefined => {
  // upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Name.jpg/220px-Name.jpg → Name.jpg
  const parts = new URL(src).pathname.split("/").filter(Boolean);
  const thumb = parts.indexOf("thumb");
  const name = thumb >= 0 ? parts[thumb + 3] : parts.at(-1);
  return name ? decodeURIComponent(name).replace(/[/\\]/g, "") : undefined;
};

const clip = (text: string): string => text.slice(0, codePointStart(text, Math.min(text.length, SNAPSHOT_TEXT_MAX)));

export const createProps = (o: PropsOptions) => {
  const classifier = createClassifier(o.rules);
  const props = new Map<ObjectId, Prop>();
  const grabs: GrabRecord[] = [];
  let reading: Reading | null = null;
  let physics: Physics | null = null;
  let level: Level | null = null;
  let nextObj = 1;
  let disposed = false;
  let pendingGrab: { wizard: Wizard; held: { x: number; crouch: boolean; jump: boolean } } | null = null;
  let emPx = 16;

  const read = (): Reading => (reading ??= readPage(o.root));

  const ensurePhysics = (): Physics | null => {
    if (!physics && level) {
      physics = createPhysics({ level, physics: o.physics, gravityPx: o.gravityPx, rng: seededRng(1) });
    }
    return physics;
  };

  const carried = (): Prop | undefined => [...props.values()].find((p) => p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching");

  const lookOfPage = () => {
    const p = o.root.querySelector("p") ?? o.root;
    const a = o.root.querySelector("p a[href]") ?? p;
    const cs = o.win.getComputedStyle(p);
    setPageLook(o.layer, { font: cs.fontFamily, text: cs.color, link: o.win.getComputedStyle(a).color, emPx: parseFloat(cs.fontSize) || 16 });
  };
  let looked = false;

  /** The snapshot of a grab target (ADR-008): its kind, text and size, never its HTML. */
  const snapshotOf = (t: GrabTarget): PropSnapshot | null => {
    const w = t.box.w / emPx;
    const h = t.box.h / emPx;
    if (!(w > 0 && h > 0)) return null;
    switch (t.kind) {
      case "image": {
        const src = (t.el as HTMLImageElement).currentSrc || (t.el as HTMLImageElement).src;
        let host = "";
        try {
          host = new URL(src).host;
        } catch {
          return null;
        }
        const file = host === "upload.wikimedia.org" ? fileNameOf(src) : undefined;
        return file ? { kind: "image", imageFile: file, role: "body", w, h } : null;
      }
      case "heading":
        return { kind: "heading", text: clip(t.text ?? ""), role: t.el.localName === "h2" ? "h2" : "h3", w, h };
      case "link":
        return { kind: "link", text: clip(t.text ?? ""), role: "link", w, h };
      case "word":
        return { kind: "word", text: clip(t.text ?? ""), role: "body", w, h };
    }
  };

  /** Is this spot already taken (under a placeholder)? */
  const taken = (box: { x: number; y: number; w: number; h: number }): boolean => {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    for (const p of props.values()) {
      const b = placeholderBox(p);
      if (b && cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) return true;
    }
    return false;
  };

  const placeholderBox = (p: Prop) => {
    if (!p.placeholder) return null;
    if (p.target.kind === "image") {
      const r = p.target.el.getBoundingClientRect();
      return { x: r.left + o.win.scrollX, y: r.top + o.win.scrollY, w: r.width, h: r.height };
    }
    const now = p.anchorBoxAtGrab ? boxOf(read(), p.target.anchor) : null;
    if (!now || !p.anchorBoxAtGrab) return p.target.box;
    return { ...p.target.box, x: p.target.box.x + now.x - p.anchorBoxAtGrab.x, y: p.target.box.y + now.y - p.anchorBoxAtGrab.y };
  };

  /** A resting prop of ours under a point, to grab again. */
  const restingAt = (x: number, y: number): Prop | undefined => {
    if (!physics) return undefined;
    for (const p of props.values()) {
      if (p.phase !== "resting" || p.body === null) continue;
      const s = physics.prop(p.body);
      if (Math.abs(x - s.x) <= s.w / 2 + 2 && Math.abs(y - s.y) <= s.h / 2 + 2) return p;
    }
    return undefined;
  };

  /** Grab what's at a document point: a resting prop of ours, else the page. Returns what was requested. */
  const grabAt = (x: number, y: number): ObjectId | null => {
    if (disposed || carried()) return null;
    const again = restingAt(x, y);
    if (again) {
      again.phase = "reaching";
      request(again, false);
      return again.obj;
    }
    const p = ensurePhysics();
    if (!p || p.props().length >= o.physics.maxDynamicProps) return null;
    const target = liftableAt(read(), classifier, o.root, { x, y });
    if (!target || taken(target.box)) return null;
    if (!looked) {
      lookOfPage();
      looked = true;
    }
    const snapshot = snapshotOf(target);
    if (!snapshot) return null;
    const anchorBox = boxOf(read(), target.anchor);
    const prop: Prop = {
      obj: `${LOCAL_OBJECT_PREFIX}p${nextObj++}`,
      phase: "reaching",
      ownership: 0,
      snapshot,
      size: { w: target.box.w, h: target.box.h },
      target,
      anchorBoxAtGrab: anchorBox ? { x: anchorBox.x, y: anchorBox.y } : null,
      body: null,
      view: null,
      placeholder: null,
      restSteps: 0,
      float: null,
    };
    props.set(prop.obj, prop);
    request(prop, true);
    return prop.obj;
  };

  /** grab.request → grab.granted: only then is anything lifted. */
  const request = (prop: Prop, first: boolean) => {
    const record: GrabRecord = { obj: prop.obj, kind: prop.snapshot.kind, requestedAt: o.now(), answeredAt: null, granted: null };
    grabs.push(record);
    void o.room.grab({ obj: prop.obj, t: Math.max(0, o.now()) }).then((res) => {
      record.answeredAt = o.now();
      record.granted = res.ok;
      if (disposed) return;
      if (!res.ok) {
        if (first) props.delete(prop.obj);
        else prop.phase = "resting";
        return;
      }
      prop.ownership = res.data.ownership;
      const p = ensurePhysics()!;
      if (first) {
        prop.placeholder = createPlaceholder(o.layer, prop.target.box);
        const look = prop.snapshot.kind === "image"
          ? { role: prop.snapshot.role, imageSrc: (prop.target.el as HTMLImageElement).currentSrc || (prop.target.el as HTMLImageElement).src, ...prop.size }
          : { role: prop.snapshot.role, text: prop.snapshot.text ?? "", ...prop.size };
        prop.view = createPropView(o.layer, look);
        const b = prop.target.box;
        prop.body = p.addProp({ kind: prop.snapshot.kind, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
      }
      prop.phase = "carried";
    });
  };

  const throwCarried = (wizard: Wizard, held: { crouch: boolean; jump: boolean }) => {
    const prop = carried();
    if (!prop || prop.phase !== "carried" || prop.body === null || !physics) return;
    const cap = physics.speedCapPx;
    const v = held.crouch ? { vx: 0, vy: 0 } : held.jump ? { vx: wizard.facing * cap * 0.15, vy: -cap * 0.8 } : { vx: wizard.facing * cap * 0.7, vy: -cap * 0.3 };
    const s = physics.prop(prop.body);
    const here = anchorAt(read(), { x: s.x, y: s.y + s.h / 2 + 2 }) ?? prop.target.anchor;
    const predicted: Rest = { on: prop.target.anchor };
    prop.phase = "throwing";
    void o.room
      .throw({
        obj: prop.obj,
        ownership: prop.ownership,
        from: { mode: "ground", at: here, facing: wizard.facing },
        launch: { vx: v.vx / emPx, vy: v.vy / emPx },
        keyframes: [],
        rest: predicted,
        flightMs: 0,
      })
      .then((res) => {
        if (disposed || prop.phase !== "throwing") return;
        if (!res.ok) {
          prop.phase = "carried"; // stale: still ours in the hand
          return;
        }
        physics!.throwProp(prop.body!, v.vx, v.vy);
        prop.phase = "flying";
      });
  };

  /** Where a resting prop is, as a Rest: the text or element under its bottom edge. */
  const restOf = (prop: Prop): Rest => {
    const s = physics!.prop(prop.body!);
    const under: Anchor | null = anchorAt(read(), { x: s.x, y: s.y + s.h / 2 + 2 });
    return { on: under ?? prop.target.anchor };
  };

  const settle = (prop: Prop) => {
    prop.phase = "settling";
    void o.room.settle({ obj: prop.obj, ownership: prop.ownership, rest: restOf(prop) }).then((res) => {
      if (disposed || prop.phase !== "settling") return;
      prop.phase = res.ok ? "resting" : "flying";
      prop.restSteps = 0;
    });
  };

  const heal = (prop: Prop) => {
    prop.phase = "healing";
    void o.room.heal({ obj: prop.obj }).then((res) => {
      if (disposed || prop.phase !== "healing") return;
      if (!res.ok) {
        prop.phase = "resting";
        prop.restSteps = 0;
        return;
      }
      prop.ownership = res.data.ownership;
      const s = physics!.prop(prop.body!);
      physics!.removeProp(prop.body!);
      prop.body = null;
      const home = placeholderBox(prop) ?? prop.target.box; // read here, outside the frame
      prop.float = { from: { x: s.x, y: s.y }, to: { x: home.x + home.w / 2, y: home.y + home.h / 2 }, t: 0 };
    });
  };

  return {
    /** The level in play (first, and after each rescan). */
    setLevel(next: Level) {
      level = next;
      emPx = next.contentEmPx || emPx;
      physics?.setLevel(next);
    },
    /** The page's reading and classifier, shared with targeting (Section 5.11): normalized once. */
    reading: (): Reading => read(),
    classifier,
    /** A content change: the page's text may have moved between blocks. */
    textChanged() {
      reading = null;
    },
    /** The grab key: throw what's carried, or grab what's in reach (in the task after the frame). */
    press(wizard: Wizard, held: { x: number; crouch: boolean; jump: boolean }) {
      pendingGrab = { wizard: { ...wizard }, held: { ...held } };
    },
    hasPending: () => pendingGrab !== null,
    /** The task after the frame: the hit test reads layout here, never inside the frame. */
    afterFrame() {
      const press = pendingGrab;
      pendingGrab = null;
      if (!press || disposed) return;
      const w = press.wizard;
      if (carried()) {
        throwCarried(w, press.held);
        return;
      }
      const front = w.x + w.w / 2 + w.facing * (w.w / 2 + REACH_PX);
      const middle = w.x + w.w / 2;
      for (const [x, y] of [
        [front, w.y + w.h * 0.35],
        [front, w.y + w.h * 0.75],
        [front, w.y + w.h + 6],
        [middle, w.y + w.h + 6],
      ] as const) {
        if (grabAt(x, y)) return;
      }
    },
    /** One fixed step, after the wizard's. */
    step(wizard: Wizard) {
      if (!physics) return;
      for (const p of props.values()) {
        // Still in the hand while a throw waits for its answer: a kinematic body left alone keeps its last velocity.
        if ((p.phase === "carried" || p.phase === "throwing") && p.body !== null) physics.carry(p.body, wizard.x + wizard.w / 2, wizard.y - p.size.h / 2 - 2);
      }
      if (props.size > 0) physics.step();
      for (const p of [...props.values()]) {
        if (p.phase === "flying" && p.body !== null && physics.prop(p.body).mode === "resting") settle(p);
        else if (p.phase === "resting" && ++p.restSteps >= HEAL_AFTER_S / STEP_S) heal(p);
        else if (p.float) {
          p.float.t += STEP_S / HEAL_FLOAT_S;
          if (p.float.t >= 1) {
            p.view?.destroy();
            p.placeholder?.destroy();
            props.delete(p.obj);
          }
        }
      }
    },
    /** Where thrown props met the page since the last call (ADR-021, decision 2). */
    takeHits: (): Hit[] => physics?.takeHits() ?? [],
    /** Draws every prop where it is now. */
    draw() {
      for (const p of props.values()) {
        if (!p.view) continue;
        if (p.float) {
          const { from, to } = p.float;
          const k = Math.min(1, p.float.t);
          p.view.moveTo(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, 0);
        } else if (p.body !== null && physics) {
          const s = physics.prop(p.body);
          p.view.moveTo(s.x, s.y, s.angle);
        }
      }
    },
    /** Placeholders follow a rescan (the page reflowed). */
    relayout() {
      for (const p of props.values()) {
        const b = placeholderBox(p);
        if (b && p.placeholder) p.placeholder.moveTo(b);
      }
    },
    /** End-to-end builds: grab at a document point, as if it were in reach. */
    grabAt,
    status: (): PropsStatus => ({
      props: [...props.values()].map((p) => ({ obj: p.obj, phase: p.phase, ownership: p.ownership, kind: p.snapshot.kind })),
      grabs: grabs.map((g) => ({ ...g })),
      statics: physics?.statics() ?? { alive: 0, wanted: 0 },
    }),
    dispose() {
      disposed = true;
    },
  };
};

export type Props = ReturnType<typeof createProps>;
