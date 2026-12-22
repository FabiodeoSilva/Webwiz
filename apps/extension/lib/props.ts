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
import { anchorAt, blockExtents, createClassifier, elementOf, graphemeStarts, liftableAt, liftableAtAnchor, previewAt, wikiPath, readPage, textStyleOf, type BlockExtents, type GrabTarget, type Reading, type TextStyle } from "@webwiz/adapters";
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
import { JAY_CARRY_PX, createDebrisRenderer, planDebrisSurface, createPropView, isImageUrl, setPageLook, type DocumentLayer, type PageBox, type PageLook, type PropLook, type PropView, type DebrisAtom, type DebrisStats, type DebrisViewport } from "@webwiz/render";
import { createPhysics, groundOf, type ClassifierRule, type FractureGate, type Hit, type Hitter, type Level, type Physics, type Platform, type Solid, type PropSurface, type StrikeRecord, type StrikeResult, type Wizard } from "@webwiz/sim";
import { createHoles, type HolesStatus } from "./holes";
import { createGrabHistory, type GrabRecord } from "./grab-history";
import { publishBody, publishCohorts } from "./fracture";
import { commitDebrisPaint, rasterDebris } from "./debris-routing";
import { claimGrab, createLedger, type Interval } from "./ledger";
import { publishMatter } from "./matter-publication";
import { healOnEpoch, near, pickAtCap, TOUCH_SLACK_PX } from "./piece-heal";
import { createPieces, type LiveWord, type PiecesStatus } from "./pieces";
import { captureGrabSource, isImageSource, isPaintSource, isRuleSource, isSurfaceSource } from "./source";
import { wholeImageSpan } from "./image-pieces";
import { previewModules } from "./preview";
import { imageLiftable, imageMassKg, imageThrowFactor } from "./image-weight";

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
/**
 * Fracture admission limit (architect, ruling 3 on P1): a loose word reserves one
 * drawn slot even when several words share a physical body. Ordinary arrivals/grabs
 * retain their existing policy; they also count when admitting a fracture.
 */
export const MAX_DRAWN_PROPS = 30;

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
  /**
   * Words broken off the page (P1): ephemeral, never an item, never saved, never in the
   * bag or a ghost run, and never through the room. Its body is the compound they broke
   * off on (L2); each word draws on its own and has its own hole.
   */
  piece: boolean;
  /** A piece's words: where each is drawn, and its hole. */
  atoms?: { word: LiveWord; view: PropView | null; hole: number | null }[];
  /** The step a piece came loose: the oldest heals first at the cap (L8). */
  looseSince?: number;
  /** Last requested tilt of a carried fixture shell, session-local. */
  carryAngle?: number;
  /** Sent home by a dropped sheet (finding 1, step 4): goes as soon as it's neither held nor stood on. */
  homeBound?: boolean;
  /** As an item (Section 7.1): kept through links, so it arrives as the same item. */
  item: { id: string; acquiredAt: number; source: SavedSource | null };
  body: number | null;
  view: PropView | null;
  /** The hole it left (ADR-023), from the grab's grant until it heals. */
  hole: number | null;
  restSteps: number;
  /** A room heal has been granted; physical retirement waits for safe support. */
  healGranted?: boolean;
  /** Floating home: from where it was to the centre of its spot, measured when the heal begins. */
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

export type { GrabRecord };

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
    /** Words in it: a live piece's count, 0 for anything else. */
    atoms: number;
    style: TextStyle | null;
    linked: boolean;
    from: PropFrom;
    home: boolean;
    item: string;
    /** How it draws: its picture, or text (an image saved without one draws its file name). */
    look: "image" | "text" | null;
  }[];
  /** Most recent grab requests; counts include evicted diagnostics. */
  grabs: GrabRecord[];
  releaseFailures: number;
  capacityRefusals: number;
  containmentEnabled: boolean;
  /** The physics preview modules that ran ("ww-preview-<kind>"): always empty in a p1 build. */
  preview: string[];
  grabTotal: number;
  grabsDropped: number;
  /** The prop in hand last drawn: over how many frames, and how far it drifted from its place over the drawn wizard, px. */
  carry: { frames: number; maxDriftPx: number } | null;
  statics: { alive: number; wanted: number };
  holes: HolesStatus;
  pieces: PiecesStatus;
  /** Presentation-only counters, never page text. */
  debris: { mode: "dom" | "canvas-candidate"; canvasAtoms: number; domAtoms: number; backingPixels: number; reallocations: number; maxCanvasAtoms: number; maxBackingPixels: number };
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
  /** Letter-sized compounds are an opt-in playtest, not a saved mode. */
  physicalLetters?: boolean;
  physicalRules?: boolean;
  /** P4 opt-in image mass and carrying rules. */
  physicalImages?: boolean;
  imageFracture?: boolean;
  paintFracture?: boolean;
  paintFrames?(): boolean;
  structureFrames?: boolean;
  containmentFrames?: boolean;
  imageOwner?(s: Solid): Element | null;
  ruleOwner?(p: Platform): Element | null;
  /** Experimental playtest/e2e only; default keeps native selectable DOM props. */
  debrisCanvas?: boolean;
  debrisFault?(error: Error): void;
  /** The article's block for a platform's blockId (the scanner's), for the live zone. */
  blockRefOf?(blockId: number): BlockRef | null;
  gravityPx: number;
  now: () => number;
  /** Seconds a resting prop waits before floating home (the tuning's healAfter, live in the playtest panel). */
  healAfterS: () => number;
  /** Sends a message to the service worker (the holes' stylesheet). */
  send(message: unknown): void;
  /** A grab was refused because nothing on the page matches it exactly (the player gets a toast). */
  refused(): void;
  tooHeavy?(): void;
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
  let debrisCanvas = __PHYSICS_PREVIEW__ && o.debrisCanvas === true;
  // The debris canvas is compiled only into preview builds (ADR-028: opt-in).
  const debris = __PHYSICS_PREVIEW__ ? createDebrisRenderer(o.layer, o.debrisFault) : null;
  let debrisStats: DebrisStats = { submitted: 0, drawn: 0, offscreen: 0, backingPixels: 0, reallocations: 0 };
  let lastDrawn: PageBox | null = null;
  let maxCanvasAtoms = 0;
  let maxBackingPixels = 0;
  /** One owner per piece of the page (L1): grabs and broken words claim their source here, synchronously. */
  const ledger = createLedger();
  /** Words live around the wizard (P1); null when the game runs without pieces. */
  const pieces = o.pieces
    ? createPieces({
        tuning: o.pieces,
        drawLimit: () => drawnCap,
        letters: __PHYSICS_PREVIEW__ && o.physicalLetters === true,
        rules: __PHYSICS_PREVIEW__ && o.physicalRules === true,
        ruleMasked: holes.ruleMasked,
        ruleOwner: (p) => o.ruleOwner?.(p) ?? null,
        images: __PHYSICS_PREVIEW__ && o.imageFracture === true,
        paint: __PHYSICS_PREVIEW__ && o.paintFracture === true,
        paintAvailable: holes.paintAvailable,
        paintFrames: o.paintFrames,
        structureFrames: __PHYSICS_PREVIEW__ && o.structureFrames === true,
        containmentFrames: __PHYSICS_PREVIEW__ && o.containmentFrames === true,
        detachedFrameSides: holes.detachedFrameSides,
        frameMasked: holes.frameMasked,
        propPhysics: o.physics,
        imageOwner: (s) => o.imageOwner?.(s) ?? null,
        // A pending Authority grab (or arriving saved item) owns the whole source.
        // Do not fracture it during the request/confirm window.
        imageAvailable: (el) => ![...props.values()].some((p) => p.target?.el === el),
        read: () => read(),
        blockRefOf: (id) => o.blockRefOf?.(id) ?? null,
        taken: (box) => taken(box),
        ledger,
        snapshot: (t, r) => snapshotOf(t, r),
      })
    : null;
  /** A hole opened or closed: the zone is read again. */
  const holesChanged = () => pieces?.holesChanged();
  /** Layout epochs (L7): every level after the first is a real layout change. */
  let levels = 0;
  /** Fixed steps taken: when each piece came loose. */
  let stepCount = 0;
  /** Drawn props with no body: floating home, or waiting for the room's answer. */
  const bodiless = () => {
    let n = 0;
    for (const p of props.values()) if (p.body === null) n++;
    return n;
  };
  const props = new Map<ObjectId, Prop>();
  const grabHistory = createGrabHistory();
  let reading: Reading | null = null;
  let physics: Physics | null = null;
  let level: Level | null = null;
  let nextObj = 1;
  let disposed = false;
  /** The drawn-props cap: MAX_DRAWN_PROPS, lowered only by end-to-end tests to reach it quickly. */
  let drawnCap = MAX_DRAWN_PROPS;
  let pendingPress: { wizard: Wizard; press: Press } | null = null;
  /** While the Store stows the held item (M2 S2), presses are dropped: nothing thrown that's already in the bag. */
  let handsLocked = false;
  /** An item carried in through a link, waiting for the first level to be taken in hand (M1 PR H). */
  let arriving: Item | null = null;
  let wizardAt: Wizard | null = null;
  let emPx = 16;

  const read = (): Reading => (reading ??= readPage(o.root));
  /** The rest of the page around the article (ADR-024, decision 6): for grabs there only, never saved. */
  let restReading: Reading | null = null;
  const readRest = (): Reading => (restReading ??= readPage(o.doc.body, o.root));
  const readingOf = (p: { outside: boolean }): Reading => (p.outside ? readRest() : read());
  /**
   * The outline preview's block boxes, per reading (ruling 4 on #203): measured once,
   * forgotten whenever the layout may have changed (geometryChanged: every rescan
   * trigger) and on any scroll inside the page (a scroll box moves its blocks without
   * a page scroll). Scrolling the page itself moves nothing in document px.
   */
  let extents: BlockExtents | null = null;
  let restExtents: BlockExtents | null = null;
  const extentsOf = (r: Reading): BlockExtents => {
    if (r === reading) return extents?.reading === r ? extents : (extents = blockExtents(r));
    return restExtents?.reading === r ? restExtents : (restExtents = blockExtents(r));
  };
  const forgetExtents = () => {
    extents?.forget();
    restExtents?.forget();
  };
  const innerScroll = (e: Event) => {
    if (e.target !== o.doc) forgetExtents();
  };
  o.doc.addEventListener("scroll", innerScroll, { capture: true, passive: true });

  const ensurePhysics = (): Physics | null => {
    if (!physics && level) {
      physics = createPhysics({ level, physics: o.physics, gravityPx: o.gravityPx, rng: seededRng(1), ...(o.pieces ? { pieces: o.pieces } : {}) });
    }
    return physics;
  };

  /**
   * What the engine may break this call (decision record after #161, finding 1): the
   * live words whose source checks pass and whose claim is free, while our sheet is
   * there, and room for loose bodies under MAX_DRAWN_PROPS. Prepared in the frame,
   * before the step or strike: DOM reads only, no layout.
   */
  // Pending ordinary props reserve draw AND body capacity before the Authority
  // answers. Compound bodies reserve one draw slot per visible atom.
  const capacity = (reserveOrdinary = 0) => {
    let drawn = reserveOrdinary;
    for (const p of props.values()) drawn += p.piece ? (p.atoms?.length ?? 0) : 1;
    return {
      bodies: Math.min(drawnCap, o.physics.maxDynamicProps) - (physics?.propCount() ?? 0) - bodiless() - reserveOrdinary,
      atoms: drawnCap - drawn,
      rects: holes.pooledRemaining(),
    };
  };
  const canArrive = () => {
    const room = capacity(1);
    return room.atoms >= 0 && room.bodies >= 0 && !carried();
  };
  const gate = (reserveOrdinary = 0): FractureGate => {
    const admissible = pieces && !holes.dropped() ? pieces.admissible(true) : new Set<string>();
    const rectsByAtom = pieces?.rectCosts(admissible) ?? new Map<string, number>();
    return { admissible, rectsByAtom, rectGroupByAtom: pieces?.rectGroups(admissible) ?? new Map<string, string>(), budget: capacity(reserveOrdinary) };
  };
  /** The engine's takeAtom with this moment's gate: a grab's neighbours come off only as a strike's would. */
  const gated = (p: Physics | null) => (p ? { takeAtoms: (keys: readonly string[]) => {
    const taken = p.takeAtoms(keys, gate(1));
    if (taken) absorb();
    return taken;
  } } : null);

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
  /** A prop's bounds in the simulation now, document px. */
  const boxOf = (p: Prop): PageBox => {
    const s = physics!.prop(p.body!);
    return { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
  };

  /** Where a prop's spot is now: its hole, or where it was taken (only props with a home here heal). */
  const homeBox = (p: Prop, target: GrabTarget): PageBox => (p.hole !== null ? holes.box(p.hole) : null) ?? target.box;

  /** A resting prop of ours under a point, to grab again. */
  const restingAt = (x: number, y: number): Prop | undefined => {
    if (!physics) return undefined;
    for (const p of props.values()) {
      if (p.body === null || (p.phase !== "resting" && !(p.phase === "flying" && physics.fixtureBody(p.body)))) continue;
      const s = physics.prop(p.body);
      if (p.phase === "flying" && Math.hypot(s.vx,s.vy) > 180) continue;
      const fixture = physics.fixtureAt(p.body,x,y,2);
      if (fixture ?? (Math.abs(x - s.x) <= s.w / 2 + 2 && Math.abs(y - s.y) <= s.h / 2 + 2)) return p;
    }
    return undefined;
  };

  // A deliberate but refused heavy-image target consumes the action rather
  // than falling through to an unrelated word under E's fallback probes.
  const TOO_HEAVY = Symbol("heavy-image");
  const heavy = (box: { w: number; h: number }) => __PHYSICS_PREVIEW__ && o.physicalImages === true && !imageLiftable(imageMassKg(box, o.physics.density.image));
  const refuseHeavy = (): typeof TOO_HEAVY => {
    (o.tooHeavy ?? o.refused)();
    return TOO_HEAVY;
  };

  // Whole images share the same span space as fractured image tiles.
  // Article text uses normalized offsets; other whole elements remain legacy.
  const targetSpan = (target: GrabTarget | null, outside: boolean): Interval | undefined => {
    if (__PHYSICS_PREVIEW__ && target?.kind==="image") return wholeImageSpan(target.el);
    if (outside || !target?.word || target.anchor.kind!=="text") return undefined;
    const ref=target.anchor.block;
    return {block:`${ref.fp}:${ref.occ}`,start:target.word.start,end:target.word.end};
  };
  const claimTarget = (obj: ObjectId, target: GrabTarget | null, outside: boolean): boolean => {
    const span=targetSpan(target,outside);
    if (!span) return true;
    const ok=claimGrab(ledger,pieces?.live()??new Map(),gated(physics),obj,span);
    if (ok) holesChanged();
    return ok;
  };

  /** Grab what's at a document point: a resting prop of ours, else the page. */
  const grabAt = (x: number, y: number, grain: GrabGranularity = "word"): ObjectId | null | typeof TOO_HEAVY => {
    if (disposed || carried() || arriving) return null;
    const again = restingAt(x, y);
    if (again) {
      if (again.piece) {
        const shell = physics!.fixtureBody(again.body!);
        if (__PHYSICS_PREVIEW__ && (again.snapshot.kind === "image" || shell) && !imageLiftable(physics!.mass(again.body!))) return refuseHeavy();
        if (shell) again.carryAngle = physics!.prop(again.body!).angle;
        again.phase = "carried"; // a piece is ours alone: no room, in hand at once
        return again.obj;
      }
      again.phase = "reaching";
      request(again, false);
      return again.obj;
    }
    const p = ensurePhysics();
    if (!p) return null;
    if (!ABILITIES.wizard.grabs.includes(grain)) return null;
    // E takes a word, a click a character (ADR-024, decision 3); the article first, then the rest of the page (decision 6).
    let outside = false;
    let target = liftableAt(read(), classifier, o.root, { x, y }, grain);
    if (!target && o.doc.body) {
      target = liftableAt(readRest(), classifier, o.doc.body, { x, y }, grain);
      outside = target !== null;
    }
    if (!target || taken(target.box)) return null;
    if (target.kind === "image" && heavy(target.box)) return refuseHeavy();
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
    // Existing local debris can still be picked up at the cap; creating a
    // new ordinary prop may not bypass the same accounting as fractures.
    const room = capacity(1);
    if (room.atoms < 0 || room.bodies < 0) { capacityRefusals++; o.refused(); return null; }
    const obj: ObjectId = `${LOCAL_OBJECT_PREFIX}p${nextObj++}`;
    // Its source, claimed now (L1): refused if a broken word already holds it; a live word under it leaves its compound.
    if (!claimTarget(obj,target,outside)) return null;
    const prop: Prop = {
      obj,
      phase: "reaching",
      ownership: 0,
      snapshot,
      size: { w: target.box.w, h: target.box.h },
      target,
      anchor: target.anchor,
      from: "page",
      outside,
      piece: false,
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
    const w = wizardAt;
    const anchor = target?.anchor ?? (w ? anchorAt(read(), { x: w.x + w.w / 2, y: w.y + w.h + 2 }) : null) ?? firstAnchor();
    if (!anchor) return; // an article with no text at all: nothing to stand the item on
    if (!looked) {
      lookOfPage();
      looked = true;
    }
    const obj: ObjectId = `${LOCAL_OBJECT_PREFIX}p${nextObj++}`;
    // A returning item may only reclaim a home that is still free. Otherwise
    // preserve the item as a source-less arrival, not a duplicate of the page.
    if (!claimTarget(obj,target,false)) target=null;
    const prop: Prop = {
      obj,
      phase: "reaching",
      ownership: 0,
      snapshot: item.snapshot,
      size: { w: item.snapshot.w * emPx, h: item.snapshot.h * emPx },
      target,
      anchor,
      from: "link",
      outside: false,
      piece: false,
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

  // A grant can outlive its local view. Never retire a newer grant for the same ID.
  let releaseFailures = 0;
  let capacityRefusals = 0;
  const releaseGrant = async ({ obj, ownership }: Pick<GrabGranted, "obj" | "ownership">) => {
    if (!ownership) return; // Pending request. Its reply owns compensation.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await o.room.release({ obj, ownership });
        if (res.ok || res.error === "stale") return;
        break;
      } catch {
        // One safe retry if the acknowledgment was lost.
      }
    }
    releaseFailures++;
  };

  /** grab.request → grab.granted: only then is anything lifted. */
  const request = (prop: Prop, first: boolean) => {
    const record = grabHistory.begin(prop.obj, prop.snapshot.kind, o.now());
    const originalReading=first && prop.target ? readingOf(prop) : null;
    const sourceCurrent=originalReading && prop.target
      ? captureGrabSource(prop.target,originalReading,prop.outside?o.doc.body:o.root) : null;
    void o.room.grab({ obj: prop.obj, t: Math.max(0, o.now()) }).then((res) => {
      record.answeredAt = o.now();
      record.granted = res.ok;
      if (!live(prop)) {
        // A reconciliation may have removed the request before its grant.
        // Retire a late successful room object, never republish it locally.
        if (res.ok) void releaseGrant(res.data);
        return;
      }
      if (!res.ok) {
        if (first) forget(prop);
        else prop.phase = "resting";
        return;
      }
      prop.ownership = res.data.ownership;
      if (first) {
        const p = ensurePhysics();
        const published = p && publishMatter(tx=>{
          let target = prop.target;
          if (target && (!sourceCurrent?.() ||
              (target.kind === "link" && wikiPath(target.el, new URL(o.win.location.href), EDITION_NAMESPACES) !== (prop.snapshot.href ?? null)) ||
              (target.kind!=="image" && readingOf(prop)!==originalReading))) {
            if (prop.from!=="link") return null;
            // The transported item is real; its proposed home is not.
            prop.target=target=null;
            ledger.release(prop.obj);
            holesChanged();
          }
          let hole: number | null = null;
          if (target) {
            // Recheck the actual source rectangle before allocation. Preserve
            // the existing saved-arrival sizing and heavy-image policy.
            const recheck = (box: PageBox) => {
              if (o.physicalImages && prop.from==="page" && target?.kind==="image") {
                if (heavy(box)) { refuseHeavy(); return false; }
                prop.size={w:box.w,h:box.h};
                prop.snapshot={...prop.snapshot,w:box.w/emPx,h:box.h/emPx};
              }
              // Even if sizing policy is unchanged, extraction begins at
              // the newly measured source, not the request's stale position.
              if (target) prop.target={...target,box};
              return true;
            };
            hole = holes.open(target, readingOf(prop), recheck);
            if (hole === null) {
              if (prop.from !== "link") return null;
              prop.target = null;
              ledger.release(prop.obj);
              holesChanged();
            } else {
              const id=hole;
              tx.undo(()=>{holes.close(id);holesChanged();});
            }
          }
          const span=targetSpan(prop.target,prop.outside);
          if (span && ledger.ownerOf(span)!==prop.obj) return null;
          const w=wizardAt;
          const at=prop.from==="page" && prop.target
            ? {x:prop.target.box.x+prop.target.box.w/2,y:prop.target.box.y+prop.target.box.h/2}
            : w?carryAt(w,prop):{x:0,y:0};
          const body=p.addProp({kind:prop.snapshot.kind,x:at.x,y:at.y,w:prop.size.w,h:prop.size.h,
            matter:{key:`prop:${prop.obj}`,...(span?{sourceSpan:span}:{})}});
          if (body===null) return null;
          tx.undo(()=>p.removeProp(body));
          const view=createPropView(o.layer,lookOf(prop));
          tx.undo(()=>view.destroy());
          const source=prop.from==="page" && prop.target && !prop.outside && !prop.piece ? sourceOf(prop.target) : prop.item.source;
          return {hole,body,view,source};
        });
        if (!published) {
          // Includes late solver-capacity refusal, not just a refused mask.
          // Never publish a carried object with no body or leave its claim.
          forget(prop);
          holesChanged();
          void releaseGrant(res.data);
          return;
        }
        prop.hole=published.hole;
        prop.body=published.body;
        prop.view=published.view;
        prop.item.source=published.source;
        if (prop.hole!==null) holesChanged();
      }
      prop.phase = "carried";
      if (!prop.piece) o.observe?.grabbed(o.now(), res.data, prop.snapshot);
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
    if (s.kind === "image" && prop.from === "page" && prop.target) {
      const img = prop.target.el as HTMLImageElement;
      return { role: s.role, imageSrc: img.currentSrc || img.src, ...prop.size };
    }
    return { ...itemLook(s, emPx), ...prop.size };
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

  /** One physical release operation. The authority policy determines when
   * it is called, not how a body is launched or placed. */
  const launchMatter = (prop: Prop, v: Point, spot: Point | null) => {
    if (!physics || prop.body===null) return;
    if (spot) {
      const s=physics.prop(prop.body);
      if (physics.fixtureBody(prop.body)) physics.placeProp(prop.body,s.x,s.y,s.angle);
      else physics.placeProp(prop.body,spot.x,spot.y);
    } else physics.throwProp(prop.body,v.x,v.y);
    prop.phase="flying";
  };

  /**
   * Let go of what's carried, through the room (throw.request → confirmed): thrown
   * (`how`), or put down upright at the wizard's feet, resting on his line (`place`).
   */
  const release = (wizard: Wizard, how: Throw | "place") => {
    const prop = carried();
    if (!prop || prop.phase !== "carried" || prop.body === null || !physics) return;
    const s = physics.prop(prop.body);
    const launch = how === "place" ? { vx: 0, vy: 0 } : launchOf(wizard, s, how);
    // Reduce the confirmed launch itself, not just the rendered motion.
    // Mass is frozen at extraction and already known by the physics wrapper.
    const factor = __PHYSICS_PREVIEW__ && ((o.physicalImages && prop.snapshot.kind === "image") || physics.fixtureBody(prop.body)) ? imageThrowFactor(physics.mass(prop.body)) : 1;
    const v = { vx: launch.vx * factor, vy: launch.vy * factor };
    const spot = how === "place" ? placeAt(wizard, prop) : null;
    if (prop.piece) {
      // Ephemeral matter is local; saved objects wait for the room.
      launchMatter(prop,{x:v.vx,y:v.vy},spot);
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
      launchMatter(prop,{x:v.vx,y:v.vy},spot);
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
    if (prop.piece) {
      prop.phase = "resting";
      return;
    }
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

  /** A prop leaves the page and the hands: retire local matter, then the room. */
  const removeProp = (p: Prop) => {
    restoreMatter([p]);
    if (!p.piece) void releaseGrant(p);
  };

  /** A prop is gone from the page: its claim on the source goes with it (L1). */
  const forget = (p: Prop) => {
    props.delete(p.obj);
    ledger.release(p.obj);
    if (targetSpan(p.target,p.outside) || (__PHYSICS_PREVIEW__ && o.containmentFrames)) holesChanged();
  };

  /**
   * A piece goes home (L8), in one step: its words show again (holes closed), its claim
   * is released and its body leaves the simulation. Never through the room: it was
   * never an object there.
   */
  // One body may own several paint masks, and a later split may share
  // any subset of them. Healing follows actual shared hole ownership,
  // transitively, not whichever source happens to be first in the body.
  const surfaceHoles = (p: Prop) => (p.atoms ?? []).flatMap((a) =>
    a.hole !== null && isSurfaceSource(a.word.source) ? [a.hole] : []);
  const cohortOf = (p: Prop): Prop[] => {
    const group = [p];
    const holes = new Set(surfaceHoles(p));
    if (!holes.size) return group;
    const remaining = [...props.values()].filter((q) => q !== p && q.piece);
    for (let changed = true; changed;) {
      changed = false;
      for (let i = remaining.length - 1; i >= 0; i--) {
        const q = remaining[i]!;
        const owned = surfaceHoles(q);
        if (!owned.some((h) => holes.has(h))) continue;
        for (const h of owned) holes.add(h);
        group.push(q);
        remaining.splice(i, 1);
        changed = true;
      }
    }
    return group;
  };
  /** One synchronous retirement boundary for ordinary and fractured matter.
   * Plan the masks before changing anything. A shared source is revealed only
   * after its last displaced owner leaves. No frame or room await in this call.
   * Retirement is irreversible; unexpected cleanup exceptions go to the guard. */
  const restoreMatter = (requested: readonly Prop[]) => {
    const group=[...new Set(requested)].filter(p=>props.get(p.obj)===p);
    if (!group.length) return;
    const retiring=new Set(group);
    if (group.some(p=>p.atoms?.some(a=>a.view===null))) freezeDebris();
    const maskIds=(p:Prop)=>[...(p.hole===null?[]:[p.hole]),
      ...(p.atoms??[]).flatMap(a=>a.hole===null?[]:[a.hole])];
    const retained=new Set([...props.values()].filter(p=>!retiring.has(p)).flatMap(maskIds));
    const closing=new Set(group.flatMap(maskIds).filter(id=>!retained.has(id)));
    const retiredPieces: number[]=[];
    for (const p of group) {
      p.view?.destroy();
      for (const a of p.atoms??[]) a.view?.destroy();
      if (p.body!==null) {
        physics?.removeProp(p.body);
        if (p.piece) retiredPieces.push(p.body);
      }
      p.body=null;
      p.view=null;
      p.atoms=[];
      p.hole=null;
    }
    holes.batchPooled(()=>{for(const id of closing) holes.close(id);});
    for(const body of retiredPieces) pieces?.healed(body);
    for(const p of group) forget(p);
    holesChanged();
  };
  const healPiece = (p: Prop) => restoreMatter([p]);

  /** Reclaim only on real denied fracture demand, never merely because the cap is full.
   * Plan complete cohorts against all three scarce resources before restoring anything.
   * The blocked strike is not replayed: the next strike uses the new geometry. */
  const reclaimFor = (wizard: Wizard, demand: { bodies: number; atoms: number; rects: number }) => {
    if (!physics) return;
    const all = [...props.values()].filter((q) => q.body !== null);
    const loose = all.filter((p) => p.piece);
    const ground = groundOf(wizard);
    const him = { x: wizard.x, y: wizard.y, w: wizard.w, h: wizard.h };
    const supporting = new Set(physics.supports().map(([lower]) => lower));
    let candidates = loose.map((p) => {
      const cohort = cohortOf(p);
      const others: PageBox[] = [him, ...all.filter((q) => !cohort.includes(q)).map((q) => physics!.bounds(q.body!))];
      return {
        key: p,
        looseSince: Math.min(...cohort.map((q) => q.looseSince ?? 0)),
        box: boxOf(p),
        held: cohort.some((q) => q.body === null || q.phase !== "resting" || physics!.prop(q.body).mode !== "resting" || !physics!.prop(q.body).sleeping),
        stoodOn: ground?.kind === "prop" && cohort.some((q) => ground.id === q.body),
        supporting: cohort.some((q) => supporting.has(q.body!)),
        touchingWizard: cohort.some((q) => near(boxOf(q), him, TOUCH_SLACK_PX)),
        destinationBlocked: cohort.some((q) => (q.atoms ?? []).some((a) => a.hole !== null && holes.blocked(a.hole, others))),
        sourceCurrent: cohort.every((q) => (q.atoms ?? []).every((a) => a.word.unchanged?.() !== false)),
      };
    });
    const selected = new Set<Prop>();
    const remaining = { ...demand };
    while (remaining.bodies > 0 || remaining.atoms > 0 || remaining.rects > 0) {
      const pick = pickAtCap(candidates, him);
      if (!pick) return; // no partial reclamation for a request that still cannot fit
      const cohort = cohortOf(pick);
      const ids = new Set(cohort.flatMap((q) => (q.atoms ?? []).flatMap((a) => a.hole === null ? [] : [a.hole])));
      const freed = { bodies: cohort.length, atoms: cohort.reduce((n, q) => n + (q.atoms?.length ?? 0), 0), rects: [...ids].reduce((n, id) => n + holes.pooledCost(id), 0) };
      candidates = candidates.filter((c) => !cohort.includes(c.key));
      if (!(remaining.bodies > 0 && freed.bodies || remaining.atoms > 0 && freed.atoms || remaining.rects > 0 && freed.rects)) continue;
      for (const p of cohort) selected.add(p);
      remaining.bodies -= freed.bodies;
      remaining.atoms -= freed.atoms;
      remaining.rects -= freed.rects;
    }
    restoreMatter([...selected]);
  };

  /** A piece's record for a loose body: its words, each drawn on its own, with the holes they left. */
  const pieceProp = (body: number, atoms: NonNullable<Prop["atoms"]>): Prop => {
    const first = atoms[0]!.word;
    const s = physics!.prop(body);
    return {
      obj: `${LOCAL_OBJECT_PREFIX}w${body}`,
      phase: "flying",
      ownership: 0,
      snapshot: first.snapshot,
      size: { w: s.w, h: s.h },
      target: null,
      anchor: first.anchor,
      from: "page",
      outside: false,
      piece: true,
      atoms,
      looseSince: stepCount,
      item: { id: `piece-${body}`, acquiredAt: 0, source: null },
      body,
      view: null,
      hole: null,
      restSteps: 0,
      float: null,
    };
  };

  /**
   * What the strikes did this step (inside the frame, L2): words that came off open their
   * holes now, from what the zone measured, and are drawn where their body is; a loose
   * body that split takes its words with it. No layout read, no room.
   */
  const atomView = (word: LiveWord) => {
    const source = word.source;
    const look = isImageSource(source)
      ? { role: "body" as const, imageSrc: source.src, imageCrop: { u: source.u, v: source.v, du: source.du, dv: source.dv } }
      : itemLook(word.snapshot, emPx);
    const view = createPropView(o.layer, { ...look, w: word.box.w, h: word.box.h });
    if (isRuleSource(word.source) || isPaintSource(word.source)) {
      view.el.classList.remove("text");
      view.el.style.backgroundColor = word.source.color;
    }
    return view;
  };
  const absorb = () => {
    if (!physics || !pieces) return;
    const events = physics.takeEvents();
    if (events.length === 0) return;
    const { loosened, splits, refused } = pieces.take(events);
    // Never a body with no hole and no owner: welded back home (finding 1's abort path).
    const refusedSet = new Set(refused);
    const badBatches = new Set(events.flatMap((e) => e.kind === "loose" && e.batch !== undefined && refusedSet.has(e.id) ? [e.batch] : []));
    for (const body of refused) abortBody(body, false);
    const groups = new Map<string, typeof loosened>();
    for (const l of loosened) {
      if (l.batch !== undefined && badBatches.has(l.batch)) {
        abortBody(l.body, true);
        continue;
      }
      const key = l.batch === undefined ? `body:${l.body}` : `batch:${l.batch}`;
      const group = groups.get(key) ?? [];
      group.push(l);
      groups.set(key, group);
    }
    // Treat the three pieces of a stroke as one publication transaction. An
    // unexpected mask refusal closes ALL its holes and reattaches ALL bodies.
    for (const group of groups.values()) {
      const words = group.flatMap((l) => l.words);
      const atoms = holes.batchPooled(() => {
        if (!words.some((w) => isSurfaceSource(w.source))) return publishBody(words, {
          open: (w) => isRuleSource(w.source) ? holes.openRule(w.source, w.rects) : holes.openText(w.ranges, w.rects, w.textSource),
          close: (hole) => holes.close(hole),
          view: atomView,
          destroy: view=>view.destroy(),
        });
        return publishCohorts(words, {
          key: (w) => isSurfaceSource(w.source) ? `surface:${w.source.group}` : `atom:${w.key}`,
          valid: (cohort) => {
            const s = cohort[0]?.source;
            if (!s) return false;
            if (!isSurfaceSource(s)) return cohort.length === 1;
            return cohort.length === s.count &&
              new Set(cohort.map((w) => w.key)).size === cohort.length &&
              cohort.every((w) => isSurfaceSource(w.source) && w.source.kind === s.kind && w.source.group === s.group && w.source.count === s.count);
          },
          open: (cohort) => {
            const w = cohort[0]!, s = w.source;
            return isImageSource(s) ? holes.openImage(s) : isPaintSource(s) ? holes.openPaint(s) :
              isRuleSource(s) ? holes.openRule(s, w.rects) : holes.openText(w.ranges, w.rects, w.textSource);
          },
          close: (hole) => holes.close(hole),
          view: atomView,
          destroy: view=>view.destroy(),
        });
      });
      if (!atoms) {
        for (const l of group) abortBody(l.body, true);
        continue;
      }
      let i = 0;
      for (const l of group) {
        const prop = pieceProp(l.body, atoms.slice(i, i + l.words.length));
        i += l.words.length;
        props.set(prop.obj, prop);
      }
    }
    for (const s of splits) {
      const parent = [...props.values()].find((p) => p.piece && p.body === s.from);
      if (!parent || !parent.atoms) {
        abortBody(s.body, true); // its parent was never published: no orphan
        continue;
      }
      const keys = new Set(pieces.wordsOf(s.body).map((w) => w.key));
      const moving = parent.atoms.filter((a) => keys.has(a.word.key));
      parent.atoms = parent.atoms.filter((a) => !keys.has(a.word.key));
      const ps = physics.prop(s.from);
      parent.size = { w: ps.w, h: ps.h };
      const child = pieceProp(s.body, moving);
      if (parent.phase === "carried") child.phase = "flying";
      props.set(child.obj, child);
    }
    if (loosened.length > 0) holesChanged();
  };

  /**
   * A loose body that can't be published is welded back where it came from, and its
   * claim released if it had one (finding 1, step 3). Never a normal outcome: the gate
   * prevents it; this is the guard, and what failure injection exercises.
   */
  const abortBody = (body: number, claimed: boolean) => {
    if (claimed) pieces?.unloose(body);
    if (!physics?.reattach(body)) physics?.removeProp(body);
  };

  /**
   * The site dropped our sheet (finding 1, step 4): every hidden word shows again, so the
   * visible page wins. Every piece not held or stood on goes home now; a held one is let
   * go and a stood-on one waits, each going home once it's neither. Nothing new breaks
   * off until the next game (the gate admits nothing while the sheet is gone).
   */
  let failedClosed = false;
  const failClosed = (wizard: Wizard) => {
    failedClosed = true;
    const ground = groundOf(wizard);
    for (const p of [...props.values()]) {
      if (!p.piece || p.body === null) continue;
      if (p.phase === "carried") {
        physics?.throwProp(p.body, 0, 0);
        p.phase = "flying";
      }
      p.homeBound = true;
      if (!(ground?.kind === "prop" && ground.id === p.body)) healPiece(p);
    }
  };
  /** Pieces sent home by a dropped sheet that were stood on: home as soon as he's off them. */
  const sendHome = (wizard: Wizard) => {
    const ground = groundOf(wizard);
    for (const p of [...props.values()]) {
      if (!p.piece || !p.homeBound || p.body === null || p.phase === "carried") continue;
      if (!(ground?.kind === "prop" && ground.id === p.body)) healPiece(p);
    }
  };

  const heal = (prop: Prop) => {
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
      // The grant may arrive after Jay has stepped onto the prop, or after
      // another body has landed on it. Keep it physical until safe to retire.
      prop.healGranted=true;
    });
  };

  /** One paint owner per atom. All positions come from the same physics record.
   * Keep DOM views until the painter has successfully drawn. A failure goes to the
   * existing game guard; never drop an atom to make a frame fit. */
  const drawPieces = (drawn: PageBox | null, view?: DebrisViewport) => {
    // Avoid a surface plan/allocation in ordinary play or when no debris exists.
    let hasPieces = false;
    for (const p of props.values()) if (p.piece) { hasPieces = true; break; }
    if (!hasPieces) {
      if (debris && debrisStats.backingPixels > 0) debrisStats = debris.clear();
      return;
    }
    const surface = __PHYSICS_PREVIEW__ && debrisCanvas && view && view.width > 0 && view.height > 0 ? planDebrisSurface(view) : null;
    const paint: DebrisAtom[] = [];
    const retire: NonNullable<Prop["atoms"]> = [];
    const seen = new Set<string>();
    for (const p of props.values()) {
      if (!p.piece) continue;
      if (!p.atoms || p.body === null || !physics) {
        if (debrisCanvas) throw new Error("debris body missing from paint");
        continue;
      }
      const s = physics.prop(p.body);
      const at = p.phase === "carried" && drawn && !physics.fixtureBody(p.body) ? carryAt(drawn, p) : { x: s.x, y: s.y };
      const bodyAtoms = physics.atoms(p.body);
      const poses = new Map(bodyAtoms.map((a) => [a.key, a]));
      if (debrisCanvas && (poses.size !== p.atoms.length || poses.size !== bodyAtoms.length)) throw new Error("debris body/paint cardinality mismatch");
      for (const a of p.atoms) {
        const pose = poses.get(a.word.key);
        if (!pose || seen.has(a.word.key)) {
          if (debrisCanvas) throw new Error("unmatched or duplicate debris pose");
          if (!pose) continue; // unchanged legacy DOM path
        }
        seen.add(a.word.key);
        const x = pose.x + at.x - s.x, y = pose.y + at.y - s.y;
        const snapshot = a.word.snapshot;
        const command: DebrisAtom | null = surface && snapshot.style && snapshot.text ? {
          id: a.word.key, x, y, angle: pose.angle, w: a.word.box.w, h: a.word.box.h,
          text: snapshot.text, style: snapshot.style,
        } : null;
        if (__PHYSICS_PREVIEW__ && rasterDebris(command, p.phase, surface)) {
          paint.push(command);
          if (a.view) retire.push(a);
        } else {
          a.view ??= atomView(a.word);
          a.view.moveTo(x, y, pose.angle);
        }
      }
    }
    // An uncovered fragment always has a real DOM view. No spatial culling of
    // physics or masks, even when the cached viewport is a frame out of date.
    if (__PHYSICS_PREVIEW__ && debris && paint.length && view) {
      debrisStats = commitDebrisPaint(paint.length, () => debris.draw(view, paint), retire);
      maxCanvasAtoms = Math.max(maxCanvasAtoms, debrisStats.drawn);
      maxBackingPixels = Math.max(maxBackingPixels, debrisStats.backingPixels);
    } else if (debris && debrisStats.backingPixels > 0) {
      debrisStats = debris.clear();
    }
  };
  /** Paused/parked/hidden pages can scroll arbitrarily with no loop. Freeze their
   * debris into native text and release the canvas; resume routes it anew. */
  const freezeDebris = () => {
    if (debrisStats.backingPixels > 0) drawPieces(lastDrawn ?? wizardAt);
  };

  return {
    /** End-to-end builds only: puts a loose prop at a document point, at rest's start (falling from there). */
    placePropAt(obj: ObjectId, x: number, y: number): boolean {
      const p = props.get(obj);
      if (!p || p.body === null || !physics || p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching") return false;
      physics.placeProp(p.body, x, y);
      p.phase = "flying";
      return true;
    },
    /** End-to-end builds only: a lower drawn-props cap, to reach it with a few pieces. */
    setDrawnCap(n: number) {
      drawnCap = n;
    },
    /** The level in play (first, and after each rescan). */
    setLevel(next: Level) {
      level = next;
      emPx = next.contentEmPx || emPx;
      holes.setLevel(next);
      physics?.setLevel(next);
      // A real layout change (L7): attached words rebuild, breakage resets, and every loose
      // piece nobody holds goes home.
      if (levels++ > 0 && pieces) {
        pieces.newEpoch(physics);
        const loose = [...props.values()].filter((p) => p.piece && p.body !== null);
        restoreMatter(healOnEpoch(loose.map((p) => ({ key: p, held: cohortOf(p).some((q) => q.phase === "carried") }))));
      }
    },
    /** The page's reading and classifier, shared with targeting (Section 5.11): normalized once. */
    reading: (): Reading => read(),
    classifier,
    /** The page changed in a way that can move words (a mutation, resize, style or font change, finding 6): no word read before may break until read again. */
    ownsSheet: (sheet: CSSStyleSheet) => holes.ownsSheet(sheet),
    geometryChanged() {
      forgetExtents();
      pieces?.geometryChanged();
    },
    /** A content change: the page's text may have moved between blocks. */
    textChanged() {
      reading = null;
      restReading = null;
    },
    /** E, R or a click in the reach ring (ADR-024, decision 1): handled in the task after the frame. */
    press(wizard: Wizard, press: Press) {
      pendingPress = { wizard: { ...wizard }, press };
    },
    /** An input ownership boundary cancels a not-yet-dispatched press, never an authority request or arriving item. */
    cancelPress: () => { pendingPress = null; },
    hasPendingAction: () => pendingPress !== null || (arriving !== null && level !== null && canArrive()),
    liveZoneDue: () => pieces !== null && pieces.due(wizardAt, level),
    /** DOM read and simulation update only; no page/layer paint mutation. */
    readLiveZone() {
      if (pieces && !disposed && level && wizardAt && pieces.due(wizardAt, level)) {
        const p = ensurePhysics();
        if (p) pieces.read(p, level, wizardAt, emPx);
      }
    },
    /** Exclusive interaction lane: may write or queue an authority action. */
    processActions() {
      if (arriving && level && !disposed && canArrive()) {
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
    /** One fixed step, after the wizard's. */
    step(wizard: Wizard, aim?: () => { x: number; y: number } | null) {
      wizardAt = wizard;
      stepCount++;
      if (!physics) return;
      for (const p of props.values()) {
        // Still in the hand while a throw waits for its answer: a kinematic body left alone keeps its last velocity.
        if ((p.phase === "carried" || p.phase === "throwing") && p.body !== null) {
          const at = carryAt(wizard, p);
          if (physics.fixtureBody(p.body)) {
            const point = aim?.();
            // Move the pointer around Jay: above is upright, sides tip it,
            // below turns it upside down. Stop moving to keep the chosen tilt.
            if (point) {
              const dx = point.x - (wizard.x + wizard.w / 2), dy = point.y - (wizard.y + wizard.h / 2);
              if (Math.hypot(dx,dy) >= 12) p.carryAngle = Math.atan2(dx,-dy);
            }
            physics.carry(p.body, at.x, at.y, p.carryAngle);
          } else physics.carry(p.body, at.x, at.y);
        }
      }
      if (pieces && holes.dropped()) {
        if (!failedClosed) failClosed(wizard);
        else sendHome(wizard);
      }
      // The source was removed or changed by the site. Don't keep a stale
      // image mask or let it consume the fracture budget indefinitely.
      const surfaceFracture = __PHYSICS_PREVIEW__ && (o.imageFracture || o.paintFracture);
      const imageGround = surfaceFracture ? groundOf(wizard) : null;
      for (const p of surfaceFracture ? [...props.values()] : []) {
        if (!surfaceHoles(p).length || p.body === null || p.phase === "carried" ||
            (imageGround?.kind === "prop" && imageGround.id === p.body)) continue;
        if (p.atoms?.some((a) => a.hole !== null && holes.box(a.hole) === null)) healPiece(p);
      }
      if (props.size > 0 || (pieces !== null && pieces.count() > 0)) physics.step(gate());
      absorb();
      /** Healing waits until nothing else is in the hole: the wizard, or another prop (ADR-023). */
      const clear = (p: Prop): boolean => {
        if (p.hole === null) return true;
        const boxes: PageBox[] = [{ x: wizard.x, y: wizard.y, w: wizard.w, h: wizard.h }];
        for (const q of props.values()) {
          if (q === p || q.body === null) continue;
          boxes.push(boxOf(q));
        }
        return !holes.blocked(p.hole, boxes);
      };
      const safeToFloat = (p:Prop):boolean => {
        if (p.body===null || physics!.prop(p.body).mode!=="resting") return false;
        const ground=groundOf(wizard);
        if (ground?.kind==="prop" && ground.id===p.body) return false;
        return !physics!.supports().some(([lower])=>lower===p.body) && clear(p);
      };
      for (const p of [...props.values()]) {
        if (p.piece) {
          if (p.phase === "flying" && p.body !== null && physics.prop(p.body).mode === "resting") settle(p);
          continue;
        }
        if (p.phase === "flying") watchFlight(p);
        if (p.phase === "flying" && p.body !== null && physics.prop(p.body).mode === "resting") settle(p);
        else if (p.phase === "resting" && p.target) {
          p.restSteps = Math.min(p.restSteps + 1, Math.ceil(o.healAfterS() / STEP_S));
          if (p.restSteps * STEP_S >= o.healAfterS() && safeToFloat(p)) heal(p);
        } else if (p.healGranted && p.body!==null && p.target && safeToFloat(p)) {
          const pose=physics.prop(p.body);
          const home=homeBox(p,p.target);
          physics.removeProp(p.body);
          p.body=null;
          p.float={from:{x:pose.x,y:pose.y},to:{x:home.x+home.w/2,y:home.y+home.h/2},t:0};
        } else if (p.float) {
          p.float.t = Math.min(1, p.float.t + STEP_S / HEAL_FLOAT_S);
          // Home, and the hole closes, but never around the wizard or a prop.
          if (p.float.t >= 1 && clear(p)) {
            restoreMatter([p]);
          }
        }
      }
    },
    /**
     * A strike by the wizard (P1, L4–L6): a kick, or a landing being judged. What breaks
     * off leaves the page in this same call (absorb), so a judged landing sees the hole.
     */
    strike(r: StrikeRecord): StrikeResult {
      if (!physics || !pieces || (pieces.count() === 0 && props.size === 0)) return { hit: "none" };
      const result = physics.strike(r, gate());
      const demand = physics.takeCapacityDemand();
      absorb();
      if (demand && r.prop === undefined && result.hit === "piece" && result.loose === null) {
        capacityRefusals++;
        if (wizardAt) reclaimFor(wizardAt, demand);
      }
      // A solver release is provisional until the source and views publish.
      if (result.hit==="piece" && result.loose!==null && ![...props.values()].some(p=>p.body===result.loose)) return {...result,loose:null};
      return result;
    },
    unifiedContacts: () => __PHYSICS_PREVIEW__ && o.containmentFrames === true,
    /** The live pieces' tuning (play computes the strikes with it); null when no word is live. */
    pieceTuning: (): PiecePhysics | null => o.pieces ?? null,
    /** A word's density (the live words' mass per area, for a landing's strike mass). */
    wordDensity: (): number => o.physics.density.word,
    /** Where thrown props met the page since the last call (ADR-021, decision 2). */
    takeHits: (): Hit[] => physics?.takeHits() ?? [],
    /** M3 combat: thrown props in flight this step, their boxes and speeds (a bug they touch fast enough is squashed). */
    hitters: (): Hitter[] => {
      if (!physics) return [];
      const out: Hitter[] = [];
      for (const p of props.values()) {
        if ((p.phase !== "flying" && p.phase !== "throwing") || p.body === null) continue;
        const s = physics.prop(p.body);
        const speed = Math.hypot(s.vx, s.vy);
        if (physics.fixtureBody(p.body)) {
          for (const a of physics.atoms(p.body)) {
            const c = Math.abs(Math.cos(a.angle)), d = Math.abs(Math.sin(a.angle));
            const w = a.w*c + a.h*d, h = a.w*d + a.h*c;
            out.push({ x:a.x-w/2, y:a.y-h/2, w, h, speed });
          }
        } else out.push({ x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h, speed });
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
    draw(drawn: PageBox, view?: DebrisViewport) {
      lastDrawn = drawn;
      drawPieces(drawn, view);
      for (const p of props.values()) {
        if (p.piece) continue;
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
    freezeDebris,
    /** E2E hook: pick the candidate before any fragment exists. Never changes a live paint owner. */
    setDebrisCanvas(enabled: boolean): boolean {
      if (!__PHYSICS_PREVIEW__ || disposed || [...props.values()].some((p) => p.piece)) return false;
      debrisCanvas = enabled;
      return true;
    },
    /** Holes follow a rescan (the page reflowed): measured again, cut again (in the task after the frame). */
    prepareRelayout: () => holes.prepareRelayout(),
    /** End-to-end builds: grab at a document point, as if it were in reach (a word, unless asked otherwise). */
    grabAt: (x: number, y: number, grain?: GrabGranularity): ObjectId | null => {
      const result = grabAt(x, y, grain);
      return result === TOO_HEAVY ? null : result;
    },
    /** The item carried in through a link (game.ready's reply): taken in hand once the first level is in. */
    canArrive: () => !arriving && canArrive(),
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
    handsBusy: (): boolean => arriving !== null || carried() !== undefined,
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
      if (!p || p.phase !== "carried" || p.item.id !== itemId) return false;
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
    reconcile(held: Item | null, resume = true) {
      if (disposed) return;
      arriving = null;
      for (const p of [...props.values()]) {
        const inHand = p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching";
        if (inHand && held !== null && p.item.id === held.id) continue;
        // Debris belongs to the simulation. It has no inventory target either.
        if (!p.piece && (inHand || (resume && p.from === "link" && p.target === null))) removeProp(p);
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
      // The hit element's block first, then remembered block boxes (ruling 4 on #203): the same box as a grab's full search.
      const r = read();
      const target = previewAt(r, classifier, o.root, { x, y }, grain, extentsOf(r)) ?? (o.doc.body ? previewAt(readRest(), classifier, o.doc.body, { x, y }, grain, extentsOf(readRest())) : null);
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
          chars: p.piece ? (p.atoms ?? []).reduce((n, a) => n + graphemeStarts(a.word.snapshot.text ?? "").length, 0) : p.snapshot.text ? graphemeStarts(p.snapshot.text).length : 0,
          atoms: p.piece ? (p.atoms ?? []).length : 0,
          style: p.snapshot.style ?? null,
          linked: p.snapshot.href !== undefined,
          from: p.from,
          home: p.target !== null,
          item: p.item.id,
          look: p.piece ? (p.snapshot.kind === "image" ? "image" : "text") : p.view === null ? null : "imageSrc" in lookOf(p) ? "image" : "text",
        };
      }),
      releaseFailures,
      capacityRefusals,
      containmentEnabled: __PHYSICS_PREVIEW__ && o.containmentFrames === true,
      /** The physics preview modules that ran: always empty in a p1 build. */
      preview: previewModules(),
      ...grabHistory.snapshot(),
      carry: carryDrift ? { frames: carryDrift.frames, maxDriftPx: carryDrift.max } : null,
      statics: physics?.statics() ?? { alive: 0, wanted: 0 },
      holes: holes.status(),
      debris: {
        mode: debrisCanvas ? "canvas-candidate" : "dom",
        canvasAtoms: debrisStats.drawn,
        domAtoms: [...props.values()].reduce((n, p) => n + (p.atoms?.filter((a) => a.view !== null).length ?? 0), 0),
        backingPixels: debrisStats.backingPixels,
        reallocations: debrisStats.reallocations,
        maxCanvasAtoms,
        maxBackingPixels,
      },
      pieces: pieces?.status() ?? { live: 0, loose: 0, freed: 0, cracked: 0, cut: 0, split: 0, healed: 0, aborted: 0, epoch: 0, reads: 0, lastReadMs: 0 },
    }),
    dispose() {
      o.doc.removeEventListener("scroll", innerScroll, { capture: true });
      disposed = true;
      try { debris?.destroy(); } finally { holes.dispose(); }
    },
  };
};

export type Props = ReturnType<typeof createProps>;
