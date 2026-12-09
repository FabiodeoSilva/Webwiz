// Grab, carry, throw and heal (extension doc, Section 5.8; slice 3). Every step goes
// through the room authority (ADR-011) as the ADR-002 messages, and nothing happens
// before it confirms: a grab lifts nothing until it's granted, a throw launches
// nothing until it's accepted, a heal removes nothing until it's done. Locally the
// authority is withLatency(LocalRoomAuthority): 250 ms round trips in the latency
// build, so the game is built for a real server's delays from the start.
//
// The grab sequence: classify what's in reach (adapters' liftableAt) → snapshot it
// (ADR-008) → draw the prop from the snapshot and leave a hole where it was (ADR-023:
// the text or element hidden, its surfaces cut, a catcher over it) → a physics body
// (mass = area × density) → carried (kinematic) → thrown (a dynamic bullet) → settles
// → heals home after the tuning's healAfter, once the hole is clear.
//
// The hit test reads layout, so a grab press is handled in the task after the frame
// (with the scan), never inside the frame (ADR-019).
import { anchorAt, createClassifier, elementOf, liftableAt, mainNamespacePath, readPage, textStyleOf, type GrabTarget, type Reading, type TextStyle } from "@webwiz/adapters";
import { ABILITIES, type PropPhysics } from "@webwiz/content";
import { codePointStart, seededRng, type Anchor, type ObjectId, type PropSnapshot, type Rest, type RoomAuthority } from "@webwiz/protocol";
import { createPropView, isImageUrl, setPageLook, type DocumentLayer, type PageBox, type PropView } from "@webwiz/render";
import { createPhysics, type ClassifierRule, type Hit, type Level, type Physics, type PropSurface, type Wizard } from "@webwiz/sim";
import { createHoles, type HolesStatus } from "./holes";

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
  body: number | null;
  view: PropView | null;
  /** The hole it left (ADR-023), from the grab's grant until it heals. */
  hole: number | null;
  restSteps: number;
  /** Floating home: from where it was to the centre of its spot, measured when the heal was confirmed. */
  float: { from: { x: number; y: number }; to: { x: number; y: number }; t: number } | null;
};

export type GrabRecord = { obj: ObjectId; kind: string; requestedAt: number; answeredAt: number | null; granted: boolean | null };

export type PropsStatus = {
  /** Each prop: its centre (document px) while in the simulation, its sampled style, and whether it has a link path; never its text. */
  props: { obj: ObjectId; phase: PropPhase; ownership: number; kind: string; at: { x: number; y: number } | null; style: TextStyle | null; linked: boolean }[];
  grabs: GrabRecord[];
  statics: { alive: number; wanted: number };
  holes: HolesStatus;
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
  /** Seconds a resting prop waits before floating home (the tuning's healAfter, live in the playtest panel). */
  healAfterS: () => number;
  /** Sends a message to the service worker (the holes' stylesheet). */
  send(message: unknown): void;
  /** A grab was refused because nothing on the page matches it exactly (the player gets a toast). */
  refused(): void;
};

const fileNameOf = (src: string): string | undefined => {
  // {upload,thumb}.wikimedia.org/wikipedia/commons/thumb/a/ab/Name.jpg/220px-Name.jpg → Name.jpg
  const parts = new URL(src).pathname.split("/").filter(Boolean);
  const thumb = parts.indexOf("thumb");
  const name = thumb >= 0 ? parts[thumb + 3] : parts.at(-1);
  return name ? decodeURIComponent(name).replace(/[/\\]/g, "") : undefined;
};

const clip = (text: string): string => text.slice(0, codePointStart(text, Math.min(text.length, SNAPSHOT_TEXT_MAX)));

export const createProps = (o: PropsOptions) => {
  const classifier = createClassifier(o.rules);
  const holes = createHoles({ doc: o.doc, win: o.win, layer: o.layer, send: o.send });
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
        const file = isImageUrl(src) ? fileNameOf(src) : undefined;
        return file ? { kind: "image", imageFile: file, role: "body", w, h } : null;
      }
      case "heading":
        return { kind: "heading", text: clip(t.text ?? ""), role: t.el.localName === "h2" ? "h2" : "h3", ...styleOf(t.el), w, h };
      case "link": {
        const href = mainNamespacePath(t.el, new URL(o.win.location.href));
        return { kind: "link", text: clip(t.text ?? ""), role: "link", ...(href !== null ? { href } : {}), ...styleOf(t.el), w, h };
      }
      case "word": {
        const at = elementOf(read(), t.anchor); // the element the word's text is in (a bold run, say)
        return { kind: "word", text: clip(t.text ?? ""), role: "body", ...(at ? styleOf(at) : {}), w, h };
      }
    }
  };

  /** A text prop's look, sampled from its source (ADR-023, decision 6); none when it can't be kept safely. */
  const styleOf = (el: Element): { style?: TextStyle } => {
    const style = textStyleOf(o.win.getComputedStyle(el));
    return style ? { style } : {};
  };

  /** Is this spot already taken (in a hole)? */
  const taken = (box: PageBox): boolean => holes.contains(box.x + box.w / 2, box.y + box.h / 2);

  /** Where a prop's spot is now: its hole, or where it was taken. */
  const homeBox = (p: Prop): PageBox => (p.hole !== null ? holes.box(p.hole) : null) ?? p.target.box;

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
    const target = liftableAt(read(), classifier, o.root, { x, y }, ABILITIES.wizard.grab); // the wizard grabs words (ADR-023, decision 5)
    if (!target || taken(target.box)) return null;
    // Every displaced element leaves a hole; one that can't be matched exactly isn't lifted.
    const why = holes.refusal(target, read());
    if (why) {
      if (why === "unmatched") o.refused();
      return null;
    }
    if (!looked) {
      lookOfPage();
      looked = true;
    }
    const snapshot = snapshotOf(target);
    if (!snapshot) return null;
    const prop: Prop = {
      obj: `${LOCAL_OBJECT_PREFIX}p${nextObj++}`,
      phase: "reaching",
      ownership: 0,
      snapshot,
      size: { w: target.box.w, h: target.box.h },
      target,
      body: null,
      view: null,
      hole: null,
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
        prop.hole = holes.open(prop.target, read());
        if (prop.hole === null) {
          // The page changed under the grab: give the object back, lift nothing.
          props.delete(prop.obj);
          void o.room.heal({ obj: prop.obj });
          return;
        }
        const look = prop.snapshot.kind === "image"
          ? { role: prop.snapshot.role, imageSrc: (prop.target.el as HTMLImageElement).currentSrc || (prop.target.el as HTMLImageElement).src, ...prop.size }
          : { role: prop.snapshot.role, text: prop.snapshot.text ?? "", ...(prop.snapshot.style ? { style: prop.snapshot.style } : {}), ...prop.size };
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
      const home = homeBox(prop); // read here, outside the frame
      prop.float = { from: { x: s.x, y: s.y }, to: { x: home.x + home.w / 2, y: home.y + home.h / 2 }, t: 0 };
    });
  };

  return {
    /** The level in play (first, and after each rescan). */
    setLevel(next: Level) {
      level = next;
      emPx = next.contentEmPx || emPx;
      holes.setLevel(next);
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
      /** Healing waits until nothing else is in the hole: the wizard, or another prop (ADR-023). */
      const clear = (p: Prop): boolean => {
        if (p.hole === null) return true;
        const boxes: PageBox[] = [{ x: wizard.x, y: wizard.y, w: wizard.w, h: wizard.h }];
        for (const q of props.values()) {
          if (q === p || q.body === null) continue;
          const s = physics!.prop(q.body);
          boxes.push({ x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h });
        }
        return !holes.blocked(p.hole, boxes);
      };
      for (const p of [...props.values()]) {
        if (p.phase === "flying" && p.body !== null && physics.prop(p.body).mode === "resting") settle(p);
        else if (p.phase === "resting") {
          p.restSteps = Math.min(p.restSteps + 1, Math.ceil(o.healAfterS() / STEP_S));
          if (p.restSteps * STEP_S >= o.healAfterS() && clear(p)) heal(p);
        } else if (p.float) {
          p.float.t = Math.min(1, p.float.t + STEP_S / HEAL_FLOAT_S);
          // Home, and the hole closes, but never around the wizard or a prop.
          if (p.float.t >= 1 && clear(p)) {
            p.view?.destroy();
            if (p.hole !== null) holes.close(p.hole);
            props.delete(p.obj);
          }
        }
      }
    },
    /** Where thrown props met the page since the last call (ADR-021, decision 2). */
    takeHits: (): Hit[] => physics?.takeHits() ?? [],
    /** This step's prop surfaces for the wizard (ADR-023, decision 3); carried props aren't any. */
    surfaces: (): PropSurface[] => physics?.surfaces() ?? [],
    /** The wizard landed on a prop: it wobbles. */
    landedOn(body: number, speed: number) {
      physics?.push(body, speed);
    },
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
    /** Holes follow a rescan (the page reflowed): measured again, cut again (in the task after the frame). */
    relayout() {
      holes.relayout();
    },
    /** End-to-end builds: grab at a document point, as if it were in reach. */
    grabAt,
    status: (): PropsStatus => ({
      props: [...props.values()].map((p) => {
        const s = physics && p.body !== null ? physics.prop(p.body) : null;
        return { obj: p.obj, phase: p.phase, ownership: p.ownership, kind: p.snapshot.kind, at: s ? { x: s.x, y: s.y } : null, style: p.snapshot.style ?? null, linked: p.snapshot.href !== undefined };
      }),
      grabs: grabs.map((g) => ({ ...g })),
      statics: physics?.statics() ?? { alive: 0, wanted: 0 },
      holes: holes.status(),
    }),
    dispose() {
      disposed = true;
      holes.dispose();
    },
  };
};

export type Props = ReturnType<typeof createProps>;
