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
import { anchorAt, createClassifier, elementOf, graphemeStarts, liftableAt, liftableAtAnchor, wikiPath, readPage, textStyleOf, type GrabTarget, type Reading, type TextStyle } from "@webwiz/adapters";
import { ABILITIES, EDITION_NAMESPACES, type GrabGranularity, type PiecePhysics, type PropPhysics } from "@webwiz/content";
import {
  type BlockRef,
  blockRef,
  codePointStart,
  isImageSrc,
  savedSource,
  seededRng,
  type Anchor,
  type GrabGranted,
  type Heal,
  type Item,
  type ObjectId,
  type PageRef,
  type PropSnapshot,
  type Res,
  type Rest,
  type RoomAuthority,
  type SavedSource,
  type Settle,
  type Throw as ThrowMsg,
} from "@webwiz/protocol";
import { JAY_CARRY_PX, createPropView, isImageUrl, setPageLook, type DocumentLayer, type PageBox, type PageLook, type PropLook, type PropView } from "@webwiz/render";
import { createPhysics, type ClassifierRule, type Hit, type Hitter, type Level, type Physics, type PropSurface, type Strike, type Wizard } from "@webwiz/sim";
import { createSupportLoad } from "./support-load";
import { clearance, type InTheWay } from "./clearance";
import { createHoles, type HolesStatus } from "./holes";
import { createPieces, materialGlyph, type FreedPiece, type PiecesStatus } from "./pieces";
import { ruleMaterial } from "./rule-material";

/** Objects the game mints for its local room carry this prefix, so they never collide
 * with IDs a room server mints (week 6, answer 7; ADR doc, ObjectId). */
export const LOCAL_OBJECT_PREFIX = "l:";
/** How long floating home takes. */
const HEAL_FLOAT_S = 0.5;
/** How far in front of the wizard a grab reaches, px. */
const REACH_PX = 14;
/** A throw toward the pointer goes at this share of the speed cap (ADR-024, decision 1). */
const THROW_SHARE = 0.75;
/** A put-down prop stands this far in front of the wizard, and this far above his line (it settles onto it), px. */
const PLACE_GAP_PX = 2;
const PLACE_LIFT_PX = 0.5;

type Point = { x: number; y: number };
/** How a throw goes: toward a document point, forward, or let go where it is. */
type Throw = Point | "forward" | "drop";
/**
 * A press (ADR-024, decision 1): E grabs the outlined word at `at` (or throws toward
 * `aim`); a click in the reach ring grabs at its point (or throws toward it); R puts
 * down; "drop" lets go where it is (end-to-end builds).
 */
/** How much a carried-in text item took when it was grabbed: one grapheme is a character, else a word (an element lifts whole either way). */
const grainOf = (s: PropSnapshot): "character" | "word" => (s.text !== undefined && s.text.length > 0 && graphemeStarts(s.text).length === 1 ? "character" : "word");

export type Press =
  | { kind: "grab"; at: Point | null; aim: Point | null }
  | { kind: "click"; at: Point; grain: "character" | "word" }
  | { kind: "putDown" }
  | { kind: "drop" };
const SNAPSHOT_TEXT_MAX = 200;
const STEP_S = 1 / 60;

/** "breaking": a live word whose page weld broke, on its way off the page through the room (P1); never in the hands. */
export type PropPhase = "reaching" | "carried" | "throwing" | "breaking" | "flying" | "settling" | "resting" | "healing";

/** Where a prop came from: this page, or another one, carried in through a link (M1 PR H). */
export type PropFrom = "page" | "link";

/**
 * How a kept item draws from its snapshot alone (ADR-008), at this page's em size:
 * its picture, or for an image saved without one its file name; text in its own style.
 * The bag's cells (M2 S2) and props from other pages draw this way.
 */
export const itemLook = (s: PropSnapshot, emPx: number): PropLook => {
  const size = { w: s.w * emPx, h: s.h * emPx };
  if (s.kind === "image" && s.img) return { role: s.role, imageSrc: s.img.src, ...size };
  const text = s.kind === "image" ? (s.imageFile ?? "").replace(/_/g, " ") : (s.text ?? "");
  return { role: s.role, text, ...(s.style ? { style: s.style } : {}), ...size };
};

/** An item's name for people (the bag's labels, the live region): its text, its file name, or its crate label. */
export const itemName = (s: PropSnapshot): string =>
  (s.kind === "image" ? (s.imageFile ?? "").replace(/_/g, " ") : s.kind === "crate" ? (s.label ?? "") : (s.text ?? "")).trim() || s.kind;

type Prop = {
  obj: ObjectId;
  phase: PropPhase;
  ownership: number;
  snapshot: PropSnapshot;
  /** px, for drawing and the body. */
  size: { w: number; h: number };
  /** What it was lifted from on this page; null for an item from another page, which has no home here. */
  target: GrabTarget | null;
  /** The page position its messages fall back on: its target's anchor, or where it arrived. */
  anchor: Anchor;
  from: PropFrom;
  /** Lifted from the rest of the page around the article (ADR-024, decision 6): no saved anchor, so it never travels. */
  outside: boolean;
  /** A word broken off the page (P1): ephemeral, never an item, never saved, never in the bag or a ghost run. */
  piece: boolean;
  stripColor?: string;
  /** As an item (Section 7.1): kept through links, so it arrives as the same item. */
  item: { id: string; acquiredAt: number; source: SavedSource | null };
  body: number | null;
  view: PropView | null;
  /** The hole it left (ADR-023), from the grab's grant until it heals. */
  hole: number | null;
  /** Exclusive original-source reservation while an ordinary request is pending. */
  reservation?: number;
  restSteps: number;
  /** Floating home: from where it was to the centre of its spot, measured when the heal was confirmed. */
  float: { from: { x: number; y: number }; to: { x: number; y: number }; t: number } | null;
  /** In flight since a confirmed throw, for the observer: the message and the bounces seen so far (ADR-002 keyframes). */
  flight?: { t0: number; msg: ThrowMsg; keyframes: ThrowMsg["keyframes"]; vy: number } | null;
};

/** A bounce is a fall turned upward faster than this, px/s. */
const BOUNCE_MIN_PX_S = 60;
/** Keyframes kept per throw. */
const MAX_KEYFRAMES = 16;

/**
 * Sees the room messages as they are confirmed (S12 records them in a ghost run).
 * A throw is reported once it settles, with the bounces it made as ADR-002 keyframes
 * and its real flight time: the live message still predicts none (`keyframes: []`).
 */
export type PropObserver = {
  grabbed(t: number, grab: GrabGranted, snapshot: PropSnapshot): void;
  thrown(t: number, msg: ThrowMsg): void;
  settled(t: number, msg: Settle): void;
  healed(t: number, msg: Heal): void;
  /** A text anchor near a document point, from the level (no layout read); null when there's none. */
  anchorNear(x: number, y: number): Anchor | null;
};

export type GrabRecord = { obj: ObjectId; kind: string; requestedAt: number; answeredAt: number | null; granted: boolean | null };

export type PropsStatus = {
  /**
   * Each prop: its centre and angle (document px, radians) while in the simulation, its
   * size, how many characters (graphemes) of text it carries, its sampled style, and
   * whether it has a link path; never its text.
   */
  props: {
    obj: ObjectId;
    phase: PropPhase;
    ownership: number;
    kind: string;
    at: { x: number; y: number } | null;
    angle: number | null;
    size: { w: number; h: number };
    chars: number;
    style: TextStyle | null;
    linked: boolean;
    from: PropFrom;
    home: boolean;
    material: boolean;
    /** A loose material body still supported by a chain of page bonds. */
    suspended: boolean;
    item: string;
    /** How it draws: its picture, or text (an image saved without one draws its file name). */
    look: "image" | "text" | "strip" | null;
  }[];
  grabs: GrabRecord[];
  /** The prop in hand last drawn: over how many frames, and how far it drifted from its place over the drawn wizard, px. */
  carry: { frames: number; maxDriftPx: number } | null;
  statics: { alive: number; wanted: number };
  holes: HolesStatus;
  pieces: PiecesStatus;
};

/** A link prop the wizard touches or the player clicks (ADR-023, decision 6). */
export type LinkProp = { obj: ObjectId; href: string | null; text: string; box: PageBox };

export type PropsOptions = {
  doc: Document;
  /** This page, for saved anchors; null on a special page, where nothing is anchored (ADR-024, amendment 1). */
  page: PageRef | null;
  win: Window;
  root: Element;
  layer: DocumentLayer;
  room: RoomAuthority;
  rules: readonly ClassifierRule[];
  physics: PropPhysics;
  /** Live pieces (P1); without them, no word is live. */
  pieces?: PiecePhysics;
  /** The article's block for a platform's blockId (the scanner's), for the live zone. */
  blockRefOf?(blockId: number): BlockRef | null;
  ruleOwner?(box: PageBox): Element | null;
  gravityPx: number;
  now: () => number;
  /** Seconds a resting prop waits before floating home (the tuning's healAfter, live in the playtest panel). */
  healAfterS: () => number;
  /** Sends a message to the service worker (the holes' stylesheet). */
  send(message: unknown): void;
  /** A grab was refused because nothing on the page matches it exactly (the player gets a toast). */
  refused(): void;
  /** What's in hand to the Store, as a hand operation (ADR-024, decision 4; H1c): the item on every confirmed grab, null after a throw or put down. */
  held(item: Item | null): void;
  /**
   * The held item, about to be left on a page it has no home on (M2 S3): the Store
   * marks it resting, so it comes back to the bag when the wizard leaves. Asked before
   * the room's throw; a refusal ("full": no room to come back) keeps it in hand.
   */
  rest(itemId: string): Promise<Res<{ rev: number }>>;
  /** A put down or throw kept in hand: the bag has no room for it to come back to. */
  restRefused(): void;
  /** Confirmed room messages, for a ghost run (S12). */
  observe?: PropObserver;
};

const fileNameOf = (src: string): string | undefined => {
  // {upload,thumb}.wikimedia.org/wikipedia/commons/thumb/a/ab/Name.jpg/220px-Name.jpg → Name.jpg
  const parts = new URL(src).pathname.split("/").filter(Boolean);
  const thumb = parts.indexOf("thumb");
  const name = thumb >= 0 ? parts[thumb + 3] : parts.at(-1);
  return name ? decodeURIComponent(name).replace(/[/\\]/g, "") : undefined;
};

const clip = (text: string): string => text.slice(0, codePointStart(text, Math.min(text.length, SNAPSHOT_TEXT_MAX)));

const itemId = (win: Window): string => `it-${[...win.crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;

/** The same thing as a snapshot says it was: its kind and text (a word lifted again, a heading come home). */
const sameThing = (a: PropSnapshot | null, b: PropSnapshot): boolean => a !== null && a.kind === b.kind && (a.text ?? a.imageFile) === (b.text ?? b.imageFile);

export const createProps = (o: PropsOptions) => {
  const classifier = createClassifier(o.rules);
  const holes = createHoles({ doc: o.doc, win: o.win, layer: o.layer });
  /** Words live around the wizard (P1); null when the game runs without pieces. */
  const pieces = o.pieces
    ? createPieces({
        tuning: o.pieces,
        read: () => read(),
        blockRefOf: (id) => o.blockRefOf?.(id) ?? null,
        ruleOwner: box => o.ruleOwner?.(box) ?? null,
        taken: (target, reading) => holes.claimed(target, reading),
      })
    : null;
  /** A hole opened or closed: live words in it stop being live, and the zone is read again. */
  const holesChanged = () => pieces?.holesChanged(physics);
  const props = new Map<ObjectId, Prop>();
  const grabs: GrabRecord[] = [];
  let reading: Reading | null = null;
  let physics: Physics | null = null;
  let level: Level | null = null;
  let nextObj = 1;
  let disposed = false;
  let pendingPress: { wizard: Wizard; press: Press } | null = null;
  /** While the Store stows the held item (M2 S2), presses are dropped: nothing thrown that's already in the bag. */
  let handsLocked = false;
  /** An item carried in through a link, waiting for the first level to be taken in hand (M1 PR H). */
  let arriving: Item | null = null;
  let wizardAt: Wizard | null = null;
  // One provisional player support load. The solver must first propose the
  // exact piece, then the post-frame mask/prop transaction must commit it.
  const supportLoad = createSupportLoad();
  let emPx = 16;

  const read = (): Reading => (reading ??= readPage(o.root));
  /** The rest of the page around the article (ADR-024, decision 6): for grabs there only, never saved. */
  let restReading: Reading | null = null;
  const readRest = (): Reading => (restReading ??= readPage(o.doc.body, o.root));
  const readingOf = (p: { outside: boolean }): Reading => (p.outside ? readRest() : read());

  const ensurePhysics = (): Physics | null => {
    if (!physics && level) {
      physics = createPhysics({ level, physics: o.physics, gravityPx: o.gravityPx, rng: seededRng(1), ...(o.pieces ? { pieces: o.pieces } : {}) });
    }
    return physics;
  };

  /**
   * Whether a room answer is still for a prop on the page: one removed meanwhile (a
   * Store rejection or a restore reconciled it away, or it went into the bag) is
   * gone, and its late answers change nothing.
   */
  const live = (p: Prop): boolean => !disposed && props.get(p.obj) === p;

  const carried = (): Prop | undefined => [...props.values()].find((p) => p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching");

  /** A text anchor at the start of the reading's first block with text: the last fallback for where something is. */
  const firstAnchor = (): Anchor | null => {
    const block = read().blocks.find((b) => b.text.length > 0);
    return block ? { kind: "text", block: blockRef(block), offset: 0 } : null;
  };

  /** A saved anchor for what a grab lifted (ADR-001's saved anchors; M1 PR G): computed at the grant, from this reading. */
  const sourceOf = (target: GrabTarget): SavedSource | null => {
    const r = read();
    const found = r.table.resolve(target.anchor.block);
    const block = found.index === null ? undefined : r.blocks[found.index];
    return block && o.page ? savedSource(o.page, target.anchor, block, r.table) : null;
  };

  const lookOfPage = () => {
    const p = o.root.querySelector("p") ?? o.root;
    const a = o.root.querySelector("p a[href]") ?? p;
    const cs = o.win.getComputedStyle(p);
    pageLookNow = { font: cs.fontFamily, text: cs.color, link: o.win.getComputedStyle(a).color, emPx: parseFloat(cs.fontSize) || 16 };
    setPageLook(o.layer, pageLookNow);
  };
  let looked = false;
  let pageLookNow: PageLook | null = null;

  /** The snapshot of a grab target (ADR-008): its kind, text and size, never its HTML. */
  const snapshotOf = (t: GrabTarget, r: Reading = read()): PropSnapshot | null => {
    const w = t.box.w / emPx;
    const h = t.box.h / emPx;
    if (!(w > 0 && h > 0)) return null;
    switch (t.kind) {
      case "image": {
        const src = (t.el as HTMLImageElement).currentSrc || (t.el as HTMLImageElement).src;
        const file = isImageUrl(src) ? fileNameOf(src) : undefined;
        if (!file) return null;
        // Its picture goes along (ADR-024, decision 5): another page draws the image, not its name.
        const el = t.el as HTMLImageElement;
        const img = isImageSrc(src) && el.naturalWidth >= 1 && el.naturalHeight >= 1 && el.naturalWidth <= 100_000 && el.naturalHeight <= 100_000
          ? { img: { src, w: el.naturalWidth, h: el.naturalHeight } }
          : {};
        return { kind: "image", imageFile: file, role: "body", ...img, w, h };
      }
      case "heading":
        return { kind: "heading", text: clip(t.text ?? ""), role: t.el.localName === "h2" ? "h2" : "h3", ...styleOf(t.el), w, h };
      case "link": {
        const href = wikiPath(t.el, new URL(o.win.location.href), EDITION_NAMESPACES);
        return { kind: "link", text: clip(t.text ?? ""), role: "link", ...(href !== null ? { href } : {}), ...styleOf(t.el), w, h };
      }
      case "word": {
        const at = elementOf(r, t.anchor); // the element the word's text is in (a bold run, say)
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

  /** Where a prop's spot is now: its hole, or where it was taken (only props with a home here heal). */
  const homeBox = (p: Prop, target: GrabTarget): PageBox => (p.hole !== null ? holes.box(p.hole) : null) ?? target.box;

  /** A resting prop of ours under a point, to grab again. */
  const restingAt = (x: number, y: number): Prop | undefined => {
    if (!physics) return undefined;
    for (const p of props.values()) {
      if (p.body === null) continue;
      const s = physics.prop(p.body);
      // A slowly swinging, already detached glyph may be tugged by its free end.
      // Fast debris and ordinary in-flight props remain ungrabbable.
      if (p.phase !== "resting" && !(p.piece && p.phase === "flying" &&
        Math.hypot(s.vx, s.vy) <= 120 && physics.suspended(p.body))) continue;
      if (Math.abs(x - s.x) <= s.w / 2 + 2 && Math.abs(y - s.y) <= s.h / 2 + 2) return p;
    }
    return undefined;
  };

  /** Grab what's at a document point: a resting prop of ours, else the page. Returns what was requested. */
  const grabAt = (x: number, y: number, grain: GrabGranularity = "word"): ObjectId | null => {
    if (disposed || carried() || arriving) return null;
    const again = restingAt(x, y);
    if (again) {
      if (again.piece && physics && again.body !== null) {
        if (o.pieces && physics.mass(again.body) > o.pieces.maxCarryMass) { o.refused(); return null; }
        again.phase = "carried";
        if (wizardAt) { const at = carryAt(wizardAt, again); physics.carry(again.body, at.x, at.y); }
      } else {
        again.phase = "reaching";
        request(again, false);
      }
      return again.obj;
    }
    const p = ensurePhysics();
    if (!p || p.props().length >= o.physics.maxDynamicProps) return null;
    if (!ABILITIES.wizard.grabs.includes(grain)) return null;
    // E takes a word, a click a character (ADR-024, decision 3); the article first, then the rest of the page (decision 6).
    let outside = false;
    let target = liftableAt(read(), classifier, o.root, { x, y }, grain);
    if (!target && o.doc.body) {
      target = liftableAt(readRest(), classifier, o.doc.body, { x, y }, grain);
      outside = target !== null;
    }
    if (!target || (target.kind === "image" && taken(target.box))) return null;
    const r = outside ? readRest() : read();
    // Every displaced element leaves a hole; one that can't be matched exactly isn't lifted.
    const why = holes.refusal(target, r);
    if (why) {
      // No hole, no grab, and the usual toast: whatever the reason (no exact match, the
      // 64-element limit, or the site dropped our sheet), nothing visible is copied.
      o.refused();
      return null;
    }
    if (!looked) {
      lookOfPage();
      looked = true;
    }
    const snapshot = snapshotOf(target, r);
    if (!snapshot) return null;
    const reservation = holes.reserve(target, r);
    if (reservation === null) { o.refused(); return null; }
    const prop: Prop = {
      obj: `${LOCAL_OBJECT_PREFIX}p${nextObj++}`,
      phase: "reaching",
      ownership: 0,
      snapshot,
      size: { w: target.box.w, h: target.box.h },
      target,
      anchor: target.anchor,
      from: "page",
      outside,
      piece: false,
      reservation,
      item: { id: itemId(o.win), acquiredAt: Date.now(), source: null },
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

  /**
   * An item carried in through a link (M1 PR H; Section 7.3): taken in hand through
   * the room like any grab. On the page it came from, it finds its spot again and
   * leaves its hole there, so it isn't on the page twice, and heals home as usual.
   * Anywhere else it has no home: thrown, it rests where it lands until grabbed again
   * or the wizard leaves without it.
   */
  const arrive = (item: Item) => {
    const p = ensurePhysics();
    if (!p) return;
    let target: GrabTarget | null = null;
    const src = item.source;
    if (src && o.page && src.lang === o.page.lang && src.pageId === o.page.pageId) {
      const t = liftableAtAnchor(read(), classifier, o.root, src.anchor, grainOf(item.snapshot));
      if (t && !taken(t.box) && !holes.refusal(t, read()) && sameThing(snapshotOf(t), item.snapshot)) target = t;
    }
    const reservation = target ? holes.reserve(target, read()) : null;
    if (target && reservation === null) target = null;
    const w = wizardAt;
    const anchor = target?.anchor ?? (w ? anchorAt(read(), { x: w.x + w.w / 2, y: w.y + w.h + 2 }) : null) ?? firstAnchor();
    if (!anchor) { if (reservation !== null) holes.release(reservation); return; } // no anchor
    if (!looked) {
      lookOfPage();
      looked = true;
    }
    const prop: Prop = {
      obj: `${LOCAL_OBJECT_PREFIX}p${nextObj++}`,
      phase: "reaching",
      ownership: 0,
      snapshot: item.snapshot,
      size: { w: item.snapshot.w * emPx, h: item.snapshot.h * emPx },
      target,
      anchor,
      from: "link",
      outside: false,
      piece: false,
      ...(reservation === null ? {} : { reservation }),
      item: { id: item.id, acquiredAt: item.acquiredAt, source: item.source ?? null },
      body: null,
      view: null,
      hole: null,
      restSteps: 0,
      float: null,
    };
    props.set(prop.obj, prop);
    request(prop, true);
  };

  /**
   * What the wizard holds, as an item, to carry through a link (Section 7.3): only
   * a prop in hand, granted and not being thrown; null with empty hands, or when the
   * thing held has no saved anchor (its block isn't in the reading).
   */
  const heldItem = (): Item | null => {
    const p = carried();
    // Lifted around the article: no saved anchor, so it never travels (ADR-024, decision 6). Lifted on a
    // special page: no page to anchor to, and it travels all the same, with no source (amendment 1).
    // An item carried in travels on, source or not.
    if (!p || p.phase !== "carried" || p.outside || p.piece || (p.from === "page" && !p.item.source && o.page !== null)) return null;
    const source = p.item.source ? { source: p.item.source } : {};
    return { id: p.item.id, snapshot: p.snapshot, ...source, held: true, acquiredAt: p.item.acquiredAt, origin: "local", season: "s0" };
  };

  const releaseReservation = (prop: Prop) => {
    if (prop.reservation !== undefined) holes.release(prop.reservation);
    delete prop.reservation;
  };
  const undoGranted = (prop: Prop) => {
    // Authority allows heal from resting, not held. Return the unused claim through
    // the existing protocol instead of leaving a ghost held object in the room.
    void o.room.settle({ obj: prop.obj, ownership: prop.ownership, rest: { on: prop.anchor } }).then(res => {
      if (res.ok) void o.room.heal({ obj: prop.obj });
    });
  };
  /** grab.request → grab.granted: only then is anything lifted. */
  const request = (prop: Prop, first: boolean) => {
    const record: GrabRecord = { obj: prop.obj, kind: prop.snapshot.kind, requestedAt: o.now(), answeredAt: null, granted: null };
    grabs.push(record);
    void o.room.grab({ obj: prop.obj, t: Math.max(0, o.now()) }).then((res) => {
      record.answeredAt = o.now();
      record.granted = res.ok;
      if (!live(prop)) { releaseReservation(prop); return; }
      if (!res.ok) {
        releaseReservation(prop);
        if (first) props.delete(prop.obj);
        else prop.phase = "resting";
        return;
      }
      prop.ownership = res.data.ownership;
      const p = ensurePhysics();
      if (!p || (first && p.props().length >= o.physics.maxDynamicProps)) {
        releaseReservation(prop); props.delete(prop.obj); undoGranted(prop); return;
      }
      if (first) {
        const target = prop.target;
        if (target) {
          prop.hole = prop.reservation === undefined ? null : holes.open(target, readingOf(prop), prop.reservation);
          releaseReservation(prop);
          if (prop.hole !== null) holesChanged();
          if (prop.hole === null && prop.from === "link") {
            prop.target = null; // its spot changed meanwhile: it stays an item from elsewhere
          } else if (prop.hole === null) {
            // The page changed under the grab: give the object back, lift nothing.
            props.delete(prop.obj);
            undoGranted(prop);
            return;
          }
        }
        if (prop.from === "page" && prop.target && !prop.outside && !prop.piece) prop.item.source = sourceOf(prop.target);
        prop.view = createPropView(o.layer, lookOf(prop));
        const w = wizardAt;
        const at = prop.from === "page" && prop.target
          ? { x: prop.target.box.x + prop.target.box.w / 2, y: prop.target.box.y + prop.target.box.h / 2 }
          : w ? carryAt(w, prop) : { x: 0, y: 0 };
        prop.body = p.addProp({ kind: prop.snapshot.kind, x: at.x, y: at.y, w: prop.size.w, h: prop.size.h });
        if (prop.body === null) {
          prop.view?.destroy();
          if (prop.hole !== null) { holes.close(prop.hole); holesChanged(); }
          props.delete(prop.obj); undoGranted(prop); return;
        }
      }
      o.observe?.grabbed(o.now(), res.data, prop.snapshot);
      prop.phase = "carried";
      // Kept through any navigation from now on (ADR-024, decision 4): a mouse click on a link, Back, a reload.
      const item = heldItem();
      if (item) o.held(item);
    });
  };

  /**
   * How a prop draws: from its snapshot (ADR-008). An image lifted here shows the
   * page's own image; one from another page shows the picture its snapshot carries
   * (ADR-024, decision 5), and only one saved without it shows its file name, framed.
   */
  const lookOf = (prop: Prop) => {
    const s = prop.snapshot;
    if (prop.stripColor) return { role: "body" as const, solidColor: prop.stripColor, ...prop.size };
    if (s.kind === "image" && prop.from === "page" && prop.target) {
      const img = prop.target.el as HTMLImageElement;
      return { role: s.role, imageSrc: img.currentSrc || img.src, ...prop.size };
    }
    return { ...itemLook(s, emPx), ...prop.size, ...(prop.piece ? { glyph: true } : {}) };
  };

  /** Where a put-down prop's centre goes: just in front of the wizard's feet, its bottom on his line, inside the page. */
  /** The prop's bottom meets the painted hand; the kinematic body uses the same fixed socket. */
  const carryAt = (w: { x: number; y: number; w: number; h: number }, p: Prop) => ({ x: w.x + w.w / 2, y: w.y + w.h - JAY_CARRY_PX - p.size.h / 2 });
  /** How far the drawn prop in hand has moved relative to the drawn wizard since it was taken (end-to-end checks: 0). */
  let carryDrift: { obj: ObjectId; first: { x: number; y: number }; frames: number; max: number } | null = null;

  const placeAt = (w: Wizard, prop: Prop): { x: number; y: number } => {
    const half = prop.size.w / 2;
    const x = w.x + w.w / 2 + w.facing * (w.w / 2 + half + PLACE_GAP_PX);
    const width = level?.width ?? Infinity;
    return { x: Math.min(Math.max(x, half), width - half), y: w.y + w.h - prop.size.h / 2 - PLACE_LIFT_PX };
  };

  /**
   * The launch of a throw (ADR-024, decision 1): toward the pointer when there's an
   * aim, else forward; "drop" lets go where it is (end-to-end builds).
   */
  const launchOf = (wizard: Wizard, from: { x: number; y: number }, how: Throw): { vx: number; vy: number } => {
    const cap = physics!.speedCapPx;
    if (how === "drop") return { vx: 0, vy: 0 };
    if (how !== "forward") {
      const dx = how.x - from.x;
      const dy = how.y - from.y;
      const d = Math.hypot(dx, dy);
      if (d >= 1) return { vx: (dx / d) * cap * THROW_SHARE, vy: (dy / d) * cap * THROW_SHARE };
    }
    return { vx: wizard.facing * cap * 0.7, vy: -cap * 0.3 };
  };

  /**
   * Let go of what's carried, through the room (throw.request → confirmed): thrown
   * (`how`), or put down upright at the wizard's feet, resting on his line (`place`).
   */
  const release = (wizard: Wizard, how: Throw | "place") => {
    const prop = carried();
    if (!prop || prop.phase !== "carried" || prop.body === null || !physics) return;
    const s = physics.prop(prop.body);
    const v = how === "place" ? { vx: 0, vy: 0 } : launchOf(wizard, s, how);
    const spot = how === "place" ? placeAt(wizard, prop) : null;
    if (prop.piece) {
      if (spot) physics.placeProp(prop.body, spot.x, spot.y);
      else physics.throwProp(prop.body, v.vx, v.vy);
      prop.phase = "flying";
      return;
    }
    const here = anchorAt(read(), { x: s.x, y: s.y + s.h / 2 + 2 }) ?? prop.anchor;
    const predicted: Rest = { on: prop.anchor };
    // No home on this page (M2 S3): it rests here, in the Store first, and comes back
    // to the bag when the wizard leaves. A homed prop heals home instead. (Read while
    // it's still "carried": heldItem() is only for a prop in hand.)
    const kept = prop.target === null ? heldItem() : null;
    prop.phase = "throwing";
    const msg: ThrowMsg = {
      obj: prop.obj,
      ownership: prop.ownership,
      from: { mode: "ground", at: here, facing: wizard.facing },
      launch: { vx: v.vx / emPx, vy: v.vy / emPx },
      keyframes: [],
      rest: predicted,
      flightMs: 0,
    };
    const allowed: Promise<boolean> = kept
      ? o.rest(kept.id).then((r) => {
          if (r.ok) return true;
          if (live(prop) && prop.phase === "throwing") {
            prop.phase = "carried";
            if (r.error === "full") o.restRefused();
          }
          return false;
        })
      : Promise.resolve(true);
    void allowed.then(async (go) => {
      if (!go || !live(prop) || prop.phase !== "throwing") return;
      const res = await o.room.throw(msg);
      if (!live(prop) || prop.phase !== "throwing") return;
      if (!res.ok) {
        prop.phase = "carried"; // stale: still ours in the hand
        if (kept) o.held(kept); // and in the Store's hand again
        return;
      }
      if (!kept) o.held(null); // out of the hands: the next page starts empty-handed (a resting item already left them)
      if (spot) physics!.placeProp(prop.body!, spot.x, spot.y);
      else physics!.throwProp(prop.body!, v.vx, v.vy);
      prop.phase = "flying";
      if (o.observe) prop.flight = { t0: o.now(), msg, keyframes: [], vy: 0 };
    });
  };

  /** Where a resting prop is, as a Rest: the text or element under its bottom edge. */
  const restOf = (prop: Prop): Rest => {
    const s = physics!.prop(prop.body!);
    const under: Anchor | null = anchorAt(read(), { x: s.x, y: s.y + s.h / 2 + 2 });
    return { on: under ?? prop.anchor };
  };

  const settle = (prop: Prop) => {
    if (prop.piece) { prop.phase = "resting"; prop.restSteps = 0; return; }
    prop.phase = "settling";
    const msg: Settle = { obj: prop.obj, ownership: prop.ownership, rest: restOf(prop) };
    void o.room.settle(msg).then((res) => {
      if (!live(prop) || prop.phase !== "settling") return;
      prop.phase = res.ok ? "resting" : "flying";
      prop.restSteps = 0;
      const flight = prop.flight;
      if (!res.ok || !flight || !o.observe || prop.piece) return;
      prop.flight = null;
      o.observe.thrown(flight.t0, { ...flight.msg, keyframes: flight.keyframes, rest: msg.rest, flightMs: Math.round(o.now() - flight.t0) });
      o.observe.settled(o.now(), msg);
    });
  };

  /** A bounce of a prop in flight: a fall turned upward (ADR-002 keyframe), at the text under it. */
  const watchFlight = (p: Prop) => {
    const flight = p.flight;
    if (!flight || p.body === null || !physics || !o.observe) return;
    const s = physics.prop(p.body);
    if (flight.vy > BOUNCE_MIN_PX_S && s.vy < 0 && flight.keyframes.length < MAX_KEYFRAMES) {
      const at = o.observe.anchorNear(s.x, s.y + s.h / 2);
      if (at) flight.keyframes.push({ at, t: Math.round(o.now() - flight.t0), kind: "bounce" });
    }
    flight.vy = s.vy;
  };

  /** A prop leaves the page and the hands: its hole closes, and the room lets the object go. */
  const removeProp = (p: Prop) => {
    releaseReservation(p);
    p.view?.destroy();
    if (p.body !== null) physics?.removeProp(p.body);
    p.body = null;
    if (p.hole !== null) {
      holes.close(p.hole);
      holesChanged();
    }
    p.hole = null;
    props.delete(p.obj);
    if (!p.piece) void o.room.heal({ obj: p.obj });
  };

  const heal = (prop: Prop) => {
    if (prop.piece) return; // physical material has no time-based healing
    prop.phase = "healing";
    void o.room.heal({ obj: prop.obj }).then((res) => {
      if (!live(prop) || prop.phase !== "healing") return;
      if (!res.ok) {
        prop.phase = "resting";
        prop.restSteps = 0;
        return;
      }
      if (!prop.piece) o.observe?.healed(o.now(), { obj: prop.obj });
      prop.ownership = res.data.ownership;
      const s = physics!.prop(prop.body!);
      physics!.removeProp(prop.body!);
      prop.body = null;
      const home = homeBox(prop, prop.target!); // read here, outside the frame; only props with a home heal
      prop.float = { from: { x: s.x, y: s.y }, to: { x: home.x + home.w / 2, y: home.y + home.h / 2 }, t: 0 };
    });
  };

  /** Page-local fracture: own the exact source, cut it and promote the same
   * physical body in one post-frame task. No saved/shared state or room messages. */
  const breakOff = (f: FreedPiece) => {
    const p = ensurePhysics();
    const done = (ok: boolean, notWord = false) => {
      pieces?.left(physics, f.key, ok, notWord);
      supportLoad.resolve(f.state.id, ok);
    };
    if (!p || disposed || !p.canDetachPiece(f.state.id)) return done(false);
    if ("strip" in f.word) {
      const chunk = f.word.strip;
      const anchor = firstAnchor();
      if (!anchor || !chunk.el.isConnected) return done(false, true);
      // Revalidate original source paint before first masking. Subsequent
      // fragments share the same tracked mask and stable layout epoch.
      const platform = level?.platforms[f.line];
      if (!platform || platform.kind !== "rule") return done(false, true);
      if (!holes.stripMasked(chunk)) {
        const now = ruleMaterial(platform, chunk.el, o.win);
        if (!now || now.side !== chunk.side || now.color !== chunk.color) return done(false, true);
      }
      const prop: Prop = {
        obj: `${LOCAL_OBJECT_PREFIX}p${nextObj++}`, phase: "flying", ownership: 0,
        snapshot: { kind: "crate", role: "crate", w: chunk.box.w / emPx, h: chunk.box.h / emPx },
        size: { w: f.state.w, h: f.state.h }, target: null, anchor, from: "page", outside: false,
        piece: true, stripColor: chunk.color, item: { id: `piece-${f.state.id}`, acquiredAt: 0, source: null },
        body: null, view: null, hole: null, restSteps: 0, float: null,
      };
      prop.view = createPropView(o.layer, lookOf(prop));
      prop.hole = holes.openStrip(chunk, f.line);
      if (prop.hole === null) { prop.view.destroy(); return done(false, true); }
      prop.body = p.detachPiece(f.state.id, f.state);
      if (prop.body === null) { holes.close(prop.hole); prop.view.destroy(); return done(false); }
      props.set(prop.obj, prop);
      prop.view.moveTo(f.state.x, f.state.y, f.state.angle);
      done(true);
      holesChanged();
      return;
    }
    const r = read();
    const source = f.word.source;
    const target = materialGlyph(r, source.anchor, source.word.start, source.word.end);
    const same = (a: PageBox, b: PageBox) => Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2 && Math.abs(a.w - b.w) <= 2 && Math.abs(a.h - b.h) <= 2;
    if (!target || !o.root.contains(target.el) || target.text !== source.text || !same(target.box, f.word.box)) return done(false, true);
    const snapshot = snapshotOf(target, r);
    if (!snapshot || snapshot.text !== source.text) return done(false, true);
    const reservation = holes.reserve(target, r);
    if (reservation === null) return done(false);
    if (!looked) { lookOfPage(); looked = true; }
    const prop: Prop = {
      obj: `${LOCAL_OBJECT_PREFIX}p${nextObj++}`,
      phase: "flying",
      ownership: 0,
      snapshot,
      size: { w: f.state.w, h: f.state.h },
      target,
      anchor: target.anchor,
      from: "page",
      outside: false,
      piece: true,
      item: { id: `piece-${f.state.id}`, acquiredAt: 0, source: null },
      body: null,
      view: null,
      hole: null,
      restSteps: 0,
      float: null,
    };
    // All checks above precede mutation. Reserve rendering before masking.
    prop.view = createPropView(o.layer, lookOf(prop));
    prop.hole = holes.open(target, r, reservation, f.line);
    if (prop.hole === null) { prop.view.destroy(); return done(false); }
    prop.body = p.detachPiece(f.state.id, f.state);
    if (prop.body === null) {
      holes.close(prop.hole); prop.view.destroy(); return done(false);
    }
    props.set(prop.obj, prop);
    prop.view.moveTo(f.state.x, f.state.y, f.state.angle);
    done(true);
    holesChanged();
  };

  return {
    /** The level in play (first, and after each rescan). */
    setLevel(next: Level) {
      // Geometry epochs invalidate only ephemeral destruction, including in-hand
      // rubble and pending weld breaks. Ordinary Authority claims remain intact.
      for (const prop of [...props.values()]) if (prop.piece) removeProp(prop);
      pieces?.reset(physics);
      supportLoad.clear();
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
      restReading = null;
    },
    /** E, R or a click in the reach ring (ADR-024, decision 1): handled in the task after the frame. */
    press(wizard: Wizard, press: Press) {
      pendingPress = { wizard: { ...wizard }, press };
    },
    hasPending: () => [...props.values()].some(p => p.piece && p.hole !== null && !holes.has(p.hole)) || pendingPress !== null || (arriving !== null && level !== null) || (pieces !== null && (pieces.hasFreed() || pieces.due(wizardAt, level))),
    /** The task after the frame: the hit test reads layout here, never inside the frame. */
    afterFrame(readMaterial = true) {
      // The live zone first, while nothing has changed the page since it was laid out.
      if (readMaterial && pieces && !disposed && level && wizardAt && !pieces.hasFreed() && pieces.due(wizardAt, level)) {
        const p = ensurePhysics();
        if (p) pieces.read(p, level, wizardAt, emPx);
      }
      if (pieces && !disposed) for (const f of pieces.takeFreed()) breakOff(f);
      for (const p of [...props.values()]) if (p.piece && p.hole !== null && !holes.has(p.hole)) removeProp(p);
      if (arriving && level && !disposed) {
        const item = arriving;
        arriving = null;
        arrive(item);
      }
      const pending = pendingPress;
      pendingPress = null;
      if (!pending || disposed || handsLocked) return; // the hand is on its way into the bag (M2 S2)
      const { wizard: w, press } = pending;
      if (carried()) {
        if (press.kind === "putDown") release(w, "place");
        else if (press.kind === "drop") release(w, "drop");
        else if (press.kind === "click") release(w, press.at);
        else release(w, press.aim ?? "forward");
        return;
      }
      if (press.kind === "click") {
        grabAt(press.at.x, press.at.y, press.grain);
        return;
      }
      if (press.kind !== "grab") return;
      if (press.at && grabAt(press.at.x, press.at.y, "word")) return; // what the outline shows (ADR-024, decision 2)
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
    /** One fixed step, after the wizard's. Detached material survives rest and scrolling. */
    step(wizard: Wizard) {
      wizardAt = wizard;
      if (!physics) return;
      for (const p of props.values()) {
        // Still in the hand while a throw waits for its answer: a kinematic body left alone keeps its last velocity.
        if ((p.phase === "carried" || p.phase === "throwing") && p.body !== null) {
          const at = carryAt(wizard, p);
          physics.carry(p.body, at.x, at.y);
        }
      }
      if (props.size > 0 || (pieces !== null && pieces.count() > 0)) physics.step();
      if (pieces) {
        const breaks = physics.takeBreaks();
        supportLoad.solved(breaks);
        pieces.broke(breaks);
      }
      /** Healing waits until nothing else is in the hole: the wizard, or another prop (ADR-023); detached material is never removed to clear an ordinary hole. */
      const clear = (p: Prop): boolean => {
        const hole = p.hole;
        if (hole === null) return true;
        const others: InTheWay<Prop>[] = [];
        for (const q of props.values()) {
          if (q === p || q.body === null) continue;
          const s = physics!.prop(q.body);
          const bw = Math.abs(Math.cos(s.angle)) * s.w + Math.abs(Math.sin(s.angle)) * s.h;
          const bh = Math.abs(Math.sin(s.angle)) * s.w + Math.abs(Math.cos(s.angle)) * s.h;
          others.push({ key: q, box: { x: s.x - bw / 2, y: s.y - bh / 2, w: bw, h: bh }, piece: q.piece, resting: q.phase === "resting" && q.target !== null });
        }
        const c = clearance((boxes) => holes.blocked(hole, boxes), { x: wizard.x, y: wizard.y, w: wizard.w, h: wizard.h }, others);
        return c.clear;
      };
      for (const p of [...props.values()]) {
        if (p.piece && p.body !== null && p.phase !== "carried" && level) {
          const s = physics.prop(p.body);
          if (p.phase === "resting" && s.mode === "flying") p.phase = "flying";
          // A completely escaped fragment is exceptional, never a timer or viewport rule.
          if ((s.y - s.h > level.height + 256 || s.x + s.w < -256 || s.x - s.w > level.width + 256) && clear(p)) {
            removeProp(p); continue;
          }
        }
        if (p.phase === "flying") watchFlight(p);
        if (p.phase === "flying" && p.body !== null && physics.prop(p.body).mode === "resting") settle(p);
        else if (p.phase === "resting" && p.target) {
          p.restSteps = Math.min(p.restSteps + 1, Math.ceil(o.healAfterS() / STEP_S));
          if (!p.piece && p.restSteps * STEP_S >= o.healAfterS() && clear(p)) heal(p);
        } else if (p.float) {
          p.float.t = Math.min(1, p.float.t + STEP_S / HEAL_FLOAT_S);
          // Home, and the hole closes, but never around the wizard or a prop.
          if (p.float.t >= 1 && clear(p)) {
            p.view?.destroy();
            if (p.hole !== null) {
              holes.close(p.hole);
              holesChanged();
            }
            props.delete(p.obj);
          }
        }
      }
    },
    /** The wizard strikes the live words (P1): a kick or a hard landing; nothing without a strike or a live word. */
    strike(s: Strike | null, support = false): number | null {
      const id = s && physics && pieces && pieces.count() > 0 ? physics.strike(s.at, s.impulse, s.reach, s.constraints) : null;
      if (support) supportLoad.arm(id);
      return id;
    },
    /** Only a terminal outcome is consumed, never a guessed or delayed break. */
    takeSupportLoad: supportLoad.take,
    /** The live pieces' tuning (play computes the strikes with it); null when no word is live. */
    pieceTuning: (): PiecePhysics | null => o.pieces ?? null,
    /** Where thrown props met the page since the last call (ADR-021, decision 2). */
    takeHits: (): Hit[] => physics?.takeHits() ?? [],
    /** M3 combat: thrown props in flight this step, their boxes and speeds (a bug they touch fast enough is squashed). */
    hitters: (): Hitter[] => {
      if (!physics) return [];
      const out: Hitter[] = [];
      for (const p of props.values()) {
        if ((p.phase !== "flying" && p.phase !== "throwing") || p.body === null) continue;
        const s = physics.prop(p.body);
        out.push({ x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h, speed: Math.hypot(s.vx, s.vy) });
      }
      return out;
    },
    /** This step's prop surfaces for the wizard (ADR-023, decision 3); carried props aren't any. */
    surfaces: (): PropSurface[] => physics?.surfaces() ?? [],
    /** The wizard landed on a prop: it wobbles. */
    landedOn(body: number, speed: number) {
      physics?.push(body, speed);
    },
    /**
     * Draws every prop where it is now. A prop in hand is drawn from the wizard as drawn
     * (the frame's interpolated position), so it never lags him by a step; its kinematic
     * body follows only for collisions (ADR-024, decision 3).
     */
    draw(drawn: { x: number; y: number; w: number; h: number }) {
      for (const p of props.values()) {
        if (!p.view) continue;
        if ((p.phase === "carried" || p.phase === "throwing") && p.body !== null) {
          const at = carryAt(drawn, p);
          p.view.moveTo(at.x, at.y, 0);
          const off = { x: at.x - drawn.x, y: at.y - drawn.y };
          if (!carryDrift || carryDrift.obj !== p.obj) carryDrift = { obj: p.obj, first: off, frames: 0, max: 0 };
          carryDrift.frames++;
          carryDrift.max = Math.max(carryDrift.max, Math.hypot(off.x - carryDrift.first.x, off.y - carryDrift.first.y));
        } else if (p.float) {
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
    /** End-to-end builds: grab at a document point, as if it were in reach (a word, unless asked otherwise). */
    grabAt: (x: number, y: number, grain?: GrabGranularity) => grabAt(x, y, grain),
    /** The item carried in through a link (game.ready's reply): taken in hand once the first level is in. */
    arrive(item: Item) {
      if (!disposed) arriving = item;
    },
    /**
     * What the wizard holds, as an item, to carry through a link (Section 7.3): only
     * a prop in hand, granted and not being thrown; null with empty hands, or when the
     * thing held has no saved anchor (its block isn't in the reading).
     */
    heldItem: (): Item | null => heldItem(),
    /** Whether the hands are busy: a grab waiting for its answer, a prop in hand, or one being thrown. */
    handsBusy: (): boolean => carried() !== undefined,
    /** Whether a prop is in hand, granted and not being thrown. */
    holdsProp: (): boolean => carried()?.phase === "carried",
    /** Locks the hands while the held item goes into the bag (M2 S2): no grab, throw or put down meanwhile. */
    lockHands(lock: boolean) {
      handsLocked = lock;
    },
    /** How a kept item draws on this page (the bag, M2 S2). */
    itemLook: (item: Item): PropLook => itemLook(item.snapshot, emPx),
    /** The page's body font and colors, as the props draw with them (sampled now if no grab has yet). */
    pageLook(): PageLook | null {
      if (!looked) {
        lookOfPage();
        looked = true;
      }
      return pageLookNow;
    },
    /**
     * The held item went into the bag (M2 S2, confirmed by the Store): the prop leaves
     * the hands and the page, its hole closes, and the room lets the object go. False
     * if that item isn't in hand any more.
     */
    stowCarried(itemId: string): boolean {
      const p = carried();
      if (!p || p.piece || p.phase !== "carried" || p.item.id !== itemId) return false;
      removeProp(p);
      return true;
    },
    /**
     * Back from the back/forward cache (M2 N1, Section 7.4): this page matches the Store
     * again. Items carried in that aren't in hand went back to the bag meanwhile, so
     * they leave the page; a prop in hand that the Store no longer holds leaves the
     * hands, its hole closing. The Store's hand, if this page doesn't hold it, comes in
     * as an arrival does. Homed props lying on the page stay: they were never saved.
     */
    reconcile(held: Item | null) {
      if (disposed) return;
      arriving = null;
      for (const p of [...props.values()]) {
        const inHand = p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching";
        if (inHand && held !== null && p.item.id === held.id) continue;
        if (inHand || p.target === null) removeProp(p);
      }
      if (held && !carried()) arriving = held;
    },
    /** The held prop, when it's a link (V travels through it): null otherwise. */
    heldLink(): LinkProp | null {
      const p = carried();
      if (!p || p.phase !== "carried" || p.snapshot.kind !== "link" || p.body === null || !physics) return null;
      const s = physics.prop(p.body);
      return { obj: p.obj, href: p.snapshot.href ?? null, text: p.snapshot.text ?? "", box: { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h } };
    },
    /**
     * What a grab at a document point would take, without taking it: its box, for the
     * outline (ADR-024, decision 2). Reads layout: in the task after the frame only.
     */
    preview(x: number, y: number, grain: GrabGranularity): PageBox | null {
      if (disposed || !ABILITIES.wizard.grabs.includes(grain)) return null;
      const again = restingAt(x, y);
      if (again && physics && again.body !== null) {
        const s = physics.prop(again.body);
        return { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
      }
      const target = liftableAt(read(), classifier, o.root, { x, y }, grain) ?? (o.doc.body ? liftableAt(readRest(), classifier, o.doc.body, { x, y }, grain) : null);
      return target && !taken(target.box) ? target.box : null;
    },
    /** Link props in the simulation whose box meets `box` (grown by `slack` px): touched by the wizard, or clicked (`withHeld`). */
    linksTouching(box: PageBox, slack: number, withHeld: boolean): LinkProp[] {
      if (!physics) return [];
      const out: LinkProp[] = [];
      const inHand = carried();
      for (const p of props.values()) {
        if (p.snapshot.kind !== "link" || p.body === null) continue;
        if (p === inHand && !withHeld) continue; // F never takes the held prop (ADR-024, decision 1)
        const s = physics.prop(p.body);
        const b = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
        if (b.x - slack > box.x + box.w || b.x + b.w + slack < box.x || b.y - slack > box.y + box.h || b.y + b.h + slack < box.y) continue;
        out.push({ obj: p.obj, href: p.snapshot.href ?? null, text: p.snapshot.text ?? "", box: b });
      }
      return out;
    },
    status: (): PropsStatus => ({
      props: [...props.values()].map((p) => {
        const s = physics && p.body !== null ? physics.prop(p.body) : null;
        return {
          obj: p.obj,
          phase: p.phase,
          ownership: p.ownership,
          kind: p.snapshot.kind,
          at: s ? { x: s.x, y: s.y } : null,
          angle: s ? s.angle : null,
          size: { ...p.size },
          chars: p.snapshot.text ? graphemeStarts(p.snapshot.text).length : 0,
          style: p.snapshot.style ?? null,
          linked: p.snapshot.href !== undefined,
          from: p.from,
          home: p.target !== null,
          material: p.piece,
          suspended: p.body !== null && physics !== null && physics.suspended(p.body),
          item: p.item.id,
          look: p.view === null ? null : p.stripColor ? "strip" : "imageSrc" in lookOf(p) ? "image" : "text",
        };
      }),
      grabs: grabs.map((g) => ({ ...g })),
      carry: carryDrift ? { frames: carryDrift.frames, maxDriftPx: carryDrift.max } : null,
      statics: physics?.statics() ?? { alive: 0, wanted: 0 },
      holes: holes.status(),
      pieces: pieces?.status(physics) ?? { live: 0, rules: 0, welds: 0, freed: 0, cut: 0, reads: 0, lastReadMs: 0 },
    }),
    dispose() {
      disposed = true;
      holes.dispose();
    },
  };
};

export type Props = ReturnType<typeof createProps>;
