// The props host (P2 A1): the state one createProps shares across its modules, and the
// operations they all use. Each module (admission, carry, publication, retirement) installs
// its operations on the host; every call between them goes through it, so moving code
// between modules never changes what runs.
import { blockExtents, createClassifier, createInk, domInk, graphemeStarts, readPage, type BlockExtents, type GrabTarget, type Reading, type TextStyle } from "@webwiz/adapters";
import { DEFAULT_JAY_MATTER, DEFAULT_STRIKE_ZONES, INK_TRIM_MIN_PX, MAX_SLOPE_DEG, PLANE_LOOK, type GrabGranularity, type JayMatter, type PiecePhysics, type PropPhysics } from "@webwiz/content";
import { type BlockRef, blockRef, codePointStart, seededRng, type Anchor, type GrabGranted, type Heal, type Item, type ObjectId, type PageRef, type PropSnapshot, type Res, type Rest, type RoomAuthority, type SavedSource, type Settle, type Throw as ThrowMsg } from "@webwiz/protocol";
import { type BakedIsland, createDebrisRenderer, createPlaneStage, type DocumentLayer, type PlaneStage, type PageBox, type PageLook, type PropLook, type PropView, type DebrisStats, type DebrisViewport } from "@webwiz/render";
import { DEFAULT_DORMANCY, createPhysics, gravityField, installGlove, type ClassifierRule, type Plane, type FractureGate, type Hit, type Hitter, type Level, type Physics, type Platform, type PropSurface, type Solid, type StrikeRecord, type StrikeResult, type Wizard } from "@webwiz/sim";
import { createHoles, type HolesStatus } from "../holes";
import { createGeometry, type GeometryQuery } from "../geometry";
import { createGrabHistory, type GrabRecord } from "../grab-history";
import { createLedger, type Interval } from "../ledger";
import { countTransactions, type RestoreCause, type TxCounts, type TxObserver } from "./transactions";
import { createPieces, type LiveWord, type MatterIndexStatus, type PiecesStatus } from "../pieces";
import { awakeCapacity } from "../pieces/strike-zones";
import type { HealReason } from "../pieces/reconcile";
import { wholeImageSpan } from "../image-pieces";

/** Objects the game mints for its local room carry this prefix, so they never collide
 * with IDs a room server mints (week 6, answer 7; ADR doc, ObjectId). */
export { LOCAL_OBJECT_PREFIX } from "../ledger";
/** How long floating home takes. */
export const HEAL_FLOAT_S = 0.5;
/** How far in front of the wizard a grab reaches, px. */
export const REACH_PX = 14;
/** A throw toward the pointer goes at this share of the speed cap (ADR-024, decision 1). */
export const THROW_SHARE = 0.75;
/** A put-down prop stands this far in front of the wizard, and this far above his line (it settles onto it), px. */
export const PLACE_GAP_PX = 2;
export const PLACE_LIFT_PX = 0.5;

export type Point = { x: number; y: number };
/** How a throw goes: toward a document point, forward, or let go where it is. */
export type Throw = Point | "forward" | "drop";
/**
 * A press (ADR-024, decision 1): E grabs the outlined word at `at` (or throws toward
 * `aim`); a click in the reach ring grabs at its point (or throws toward it); R puts
 * down; "drop" lets go where it is (end-to-end builds).
 */
/** How much a carried-in text item took when it was grabbed: one grapheme is a character, else a word (an element lifts whole either way). */
export const grainOf = (s: PropSnapshot): "character" | "word" => (s.text !== undefined && s.text.length > 0 && graphemeStarts(s.text).length === 1 ? "character" : "word");

export type Press =
  | { kind: "grab"; at: Point | null; aim: Point | null }
  | { kind: "click"; at: Point; grain: "character" | "word" }
  | { kind: "putDown" }
  | { kind: "drop" };
export const SNAPSHOT_TEXT_MAX = 200;
export const STEP_S = 1 / 60;
/**
 * Fracture admission limit (architect, ruling 3 on P1): a loose word reserves one
 * drawn slot even when several words share a physical body. Ordinary arrivals/grabs
 * retain their existing policy; they also count when admitting a fracture.
 * P3 A3 ruling 2: 60, counted per view (the view plus one screen on each side): a dormant
 * piece out there has released its elements and takes no slot until it is drawn again.
 */
export const MAX_DRAWN_PROPS = 60;
/**
 * ADR-030: dormant atoms the game keeps at most (the owner's decision, 2026-12-23: 2,000).
 * Past it the oldest dormant island goes home first. Dormant atoms still count as drawn,
 * except out of view, where they release their elements (P3 A3): this bounds the page total.
 */
export const DORMANT_ATOM_CAP = 2000;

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

export type Prop = {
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
  /**
   * How a piece was last drawn (B4, the architect's 2026-12-24 variants): still (asleep,
   * dormant or settled, not in hand) or away (outside the view plus one view each side),
   * and on which plane. A piece drawn still or away, and still so, gets no work that frame.
   */
  drawnAs?: { still: boolean; away: boolean; plane: string };
  /** P3 A3: dormant and out of view, its elements released; redrawn from its record on coming back. */
  released?: boolean;
  /** B4's preview-body renderer: the whole body as one element, for these atoms (their keys, in order). */
  bodyView?: { keys: string; view: PropView } | null;
  /** Last requested tilt of a carried fixture shell, session-local. */
  carryAngle?: number;
  /** Sent home by a dropped sheet (finding 1, step 4): goes as soon as it's neither held nor stood on. */
  homeBound?: boolean;
  /** As an item (Section 7.1): kept through links, so it arrives as the same item. */
  item: { id: string; acquiredAt: number; source: SavedSource | null };
  body: number | null;
  /** The lab's glove holds it (G2, playtest builds): no settling while it does. */
  gloved?: boolean;
  /** The room that last granted it, when it isn't the game's own (the lab's glove, G2). */
  room?: RoomAuthority;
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
export const BOUNCE_MIN_PX_S = 60;
/** Keyframes kept per throw. */
export const MAX_KEYFRAMES = 16;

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
  /** ADR-030: bodies alive, and the loose compounds and atoms held dormant (no bodies). */
  dormancy: { bodies: number; dormant: number; dormantAtoms: number; islands: number };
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
    /** Its velocity, document px/s, while it has a body. */
    v: { x: number; y: number } | null;
    /** Its plane (ADR-031), null without a body. */
    plane: Plane | null;
    /** ADR-030: dormant, drawn from its record without a body. */
    dormant: boolean;
    /** Asleep in the solver (no work this frame). */
    sleeping: boolean;
    /** Still hung from its line by a hinge (B2): loose, but not free. */
    hinged: boolean;
    /** The writing its text is in (the lab's readings: Latin breaks into letters, Arabic and Japanese stay whole). */
    script: "latin" | "arabic" | "cjk" | "other";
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
    /** The lab's hinge instrument (physics preview only; null in a p1 build): how far it has turned from where it first hung, and how far its hinge lets it, rad. */
    swing: number | null;
    hingeLimit: number | null;
    /** Its hinge's pivot, document px (the same instrument; dormant, from its record). */
    pivot: { x: number; y: number } | null;
  }[];
  /**
   * The lab's frame profile (physics preview only; null in a p1 build): the solver's bodies awake and
   * asleep, its contacts and joints, and the time spent in its steps since the page opened, ms.
   */
  census: { awake: number; asleep: number; statics: number; contacts: number; touching: number; joints: number; solverMs: number } | null;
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
  /** P3 A1: the page's matter record. */
  matterIndex: MatterIndexStatus;
  /** P3 A2: the epochs' reset reasons, and the pieces kept and moved with their blocks. */
  /** P3 A3 ruling 2: dormant pieces out of view with no elements now, and releases since the summon. */
  released: { now: number; total: number };
  /** Room left now: drawn slots in this view, bodies, hole rects. */
  room: { bodies: number; atoms: number; rects: number };
  epochs: { shifted: number; reasons: Partial<Record<HealReason, number>>; /** Loose pieces whose sources no longer check (they could never heal). */ stale: number };
  /** Matter transactions so far (#206): grants, publications, releases, restorations, layout epochs. */
  transactions: TxCounts;
  /** Presentation-only counters, never page text. */
  debris: { mode: "dom" | "canvas-candidate"; renderer: PieceRenderer; bodyViews: number; bodyElements: number; /** B4 preview-bake: atoms and tiles painted now, and the painted atoms' text. */ bakedAtoms: number; bakedTiles: number; bakedText: string[]; canvasAtoms: number; domAtoms: number; /** B4: piece views moved since the summon (none for matter that is still or away). */ pieceWrites: number; /** Of those, writes to a body asleep in that frame and the one before: none, by design. */ stillWrites: number; /** B4 variants: body elements built and islands painted since the summon. */ viewBuilds: number; backingPixels: number; reallocations: number; maxCanvasAtoms: number; maxBackingPixels: number };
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
  /** The lab's glove, a second holder (G2): playtest builds only. */
  gloveRoom?: RoomAuthority;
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
  /** Sees every matter transaction at its commit or refusal (#206); the host counts them too. */
  transactions?: TxObserver;
};

export const fileNameOf = (src: string): string | undefined => {
  // {upload,thumb}.wikimedia.org/wikipedia/commons/thumb/a/ab/Name.jpg/220px-Name.jpg → Name.jpg
  const parts = new URL(src).pathname.split("/").filter(Boolean);
  const thumb = parts.indexOf("thumb");
  const name = thumb >= 0 ? parts[thumb + 3] : parts.at(-1);
  return name ? decodeURIComponent(name).replace(/[/\\]/g, "") : undefined;
};

export const clip = (text: string): string => text.slice(0, codePointStart(text, Math.min(text.length, SNAPSHOT_TEXT_MAX)));

export const itemId = (win: Window): string => `it-${[...win.crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;

/** The same thing as a snapshot says it was: its kind and text (a word lifted again, a heading come home). */
export const sameThing = (a: PropSnapshot | null, b: PropSnapshot): boolean => a !== null && a.kind === b.kind && (a.text ?? a.imageFile) === (b.text ?? b.imageFile);


export const TOO_HEAVY: unique symbol = Symbol("heavy-image");

export const PIECE_RENDERERS = ["atom", "body", "bake"] as const;
export type PieceRenderer = typeof PIECE_RENDERERS[number];

/** The shared state and operations of one createProps: each module installs its operations here. */
export type Host = {
  tx: TxObserver;
  txCounts: TxCounts;
  classifier: ReturnType<typeof createClassifier>;
  holes: ReturnType<typeof createHoles>;
  /** The one geometry query (P2 A3): the level's grid, the hole overlay, the broadphase. */
  geometry: GeometryQuery;
  debrisCanvas: boolean;
  /**
   * B4's measurement variants (preview builds; the architect's 2026-12-24 request): each
   * atom its own element (what players get), one element per rigid body, or dormant islands
   * baked into canvas tiles with awake matter as atoms. Chosen before any piece exists.
   */
  pieceRenderer: PieceRenderer;
  debris: ReturnType<typeof createDebrisRenderer> | null;
  /** Where each view is drawn by its plane (ADR-031, decision 5); Back behind the page's holes. */
  planes: PlaneStage;
  /** The hole rectangles Back was last clipped to (the same array until a hole changes). */
  seenHoles: readonly PageBox[] | null;
  debrisStats: DebrisStats;
  lastDrawn: PageBox | null;
  /** B4 preview-bake: each dormant island painted into tiles, by island id: what it was painted from, and its bodies. */
  baked: Map<number, { sig: string; island: BakedIsland; bodies: Set<number>; texts: string[] }>;
  /** B4 preview-bake: drops the tiles holding any of these bodies (before their holes close). */
  dropBaked: (bodies: Iterable<number>) => void;
  /** B4: piece views moved since the summon. */
  pieceWrites: number;
  /** P3 A3: times a dormant piece out of view released its elements. */
  releases: number;
  /** B4: of those, writes to a body asleep in that frame and the one before (none, by design). */
  stillWrites: number;
  /** B4 variants: body elements built and islands painted since the summon. */
  viewBuilds: number;
  maxCanvasAtoms: number;
  maxBackingPixels: number;
  ledger: ReturnType<typeof createLedger>;
  pieces: ReturnType<typeof createPieces> | null;
  holesChanged: () => void;
  levels: number;
  stepCount: number;
  bodiless: () => number;
  props: Map<string, Prop>;
  grabHistory: ReturnType<typeof createGrabHistory>;
  reading: Reading | null;
  physics: Physics | null;
  level: Level | null;
  nextObj: number;
  disposed: boolean;
  drawnCap: number;
  /** P3 A2: the reset-reason counters (why loose pieces were restored at an epoch), and pieces moved with their blocks. */
  epochReasons: Partial<Record<HealReason, number>>;
  epochShifted: number;
  pendingPress: { wizard: Wizard; press: Press } | null;
  handsLocked: boolean;
  arriving: Item | null;
  wizardAt: Wizard | null;
  emPx: number;
  read: () => Reading;
  restReading: Reading | null;
  readRest: () => Reading;
  readingOf: (p: { outside: boolean; }) => Reading;
  extents: BlockExtents | null;
  restExtents: BlockExtents | null;
  extentsOf: (r: Reading) => BlockExtents;
  forgetExtents: () => void;
  innerScroll: (e: Event) => void;
  ensurePhysics: () => Physics | null;
  /** ADR-029's six values: the defaults, or the playtest panel's. */
  jayMatter: JayMatter;
  capacity: (reserveOrdinary?: number) => { bodies: number; atoms: number; rects: number; };
  canArrive: () => boolean;
  gate: (reserveOrdinary?: number) => FractureGate;
  gated: (p: Physics | null) => { takeAtoms: (keys: readonly string[]) => boolean; } | null;
  live: (p: Prop) => boolean;
  carried: () => Prop | undefined;
  firstAnchor: () => Anchor | null;
  sourceOf: (target: GrabTarget) => SavedSource | null;
  lookOfPage: () => void;
  looked: boolean;
  pageLookNow: PageLook | null;
  snapshotOf: (t: GrabTarget, r?: Reading) => PropSnapshot | null;
  styleOf: (el: Element) => { style?: TextStyle; };
  taken: (box: PageBox) => boolean;
  boxOf: (p: Prop) => PageBox;
  homeBox: (p: Prop, target: GrabTarget) => PageBox;
  restingAt: (x: number, y: number) => Prop | undefined;
  heavy: (box: { w: number; h: number; }) => boolean;
  /** P2 B3: a heading, link or word over his carry limit, by its own density (preview builds). */
  heavyText: (target: { kind: string; box: { w: number; h: number } }) => boolean;
  /** Refuses a lift too heavy for him: it strains where his hand is (B3); images also say so. */
  refuseHeavy: (strain?: { box: PageBox; at: { x: number; y: number } }, say?: boolean) => typeof TOO_HEAVY;
  /** The last refused heavy lift, for the strain drawing (B3); play clears it when he lets go. */
  lastHeavy: { box: PageBox; at: { x: number; y: number } } | null;
  targetSpan: (target: GrabTarget | null, outside: boolean) => Interval | undefined;
  claimTarget: (obj: ObjectId, target: GrabTarget | null, outside: boolean) => boolean;
  grabAt: (x: number, y: number, grain?: GrabGranularity) => ObjectId | null | typeof TOO_HEAVY;
  arrive: (item: Item) => void;
  heldItem: () => Item | null;
  releaseFailures: number;
  capacityRefusals: number;
  /** The lab (physics preview): time spent in the solver's steps since the page opened, ms. */
  solverMs: number;
  releaseGrant: ({ obj, ownership }: Pick<GrabGranted, "obj" | "ownership">) => Promise<void>;
  request: (prop: Prop, first: boolean) => void;
  lookOf: (prop: Prop) => PropLook;
  carryAt: (w: { x: number; y: number; w: number; h: number; }, p: Prop) => { x: number; y: number; };
  carryDrift: { obj: ObjectId; first: { x: number; y: number }; frames: number; max: number } | null;
  placeAt: (w: Wizard, prop: Prop) => { x: number; y: number; };
  launchOf: (wizard: Wizard, from: { x: number; y: number; }, how: Throw) => { vx: number; vy: number; };
  launchMatter: (prop: Prop, v: Point, spot: Point | null, facing?: 1 | -1) => boolean;
  release: (wizard: Wizard, how: Throw | "place") => void;
  restOf: (prop: Prop) => Rest;
  settle: (prop: Prop) => void;
  watchFlight: (p: Prop) => void;
  removeProp: (p: Prop, via?: RestoreCause) => void;
  forget: (p: Prop) => void;
  surfaceHoles: (p: Prop) => number[];
  cohortOf: (p: Prop) => Prop[];
  restoreMatter: (requested: readonly Prop[], via?: RestoreCause) => void;
  healPiece: (p: Prop, via?: RestoreCause) => void;
  /** ADR-030: before the step, the live zone for dormancy; after it, the dormant cap. */
  dormancyBefore: (wizard: Wizard) => void;
  dormancyAfter: (wizard: Wizard) => void;
  dormantCap: number;
  pieceProp: (body: number, atoms: NonNullable<Prop["atoms"]>) => Prop;
  atomView: (word: LiveWord) => PropView;
  absorb: () => void;
  abortBody: (body: number, claimed: boolean) => void;
  failedClosed: boolean;
  failClosed: (wizard: Wizard) => void;
  sendHome: (wizard: Wizard) => void;
  heal: (prop: Prop) => void;
  drawPieces: (drawn: PageBox | null, view?: DebrisViewport) => void;
  freezeDebris: () => void;
  strike: (r: StrikeRecord) => StrikeResult;
  takeHits: () => Hit[];
  hitters: () => Hitter[];
  surfaces: () => PropSurface[];
  retireBefore: (wizard: Wizard) => void;
  retireAfter: (wizard: Wizard) => void;
};

/** The host with its state, before the modules install their operations. */
export const createHost = (o: PropsOptions): Host => {
  const host = {} as Host;
  host.jayMatter = DEFAULT_JAY_MATTER;
  const counted = countTransactions();
  host.txCounts = counted.counts;
  host.tx = (r) => { counted.observe(r); o.transactions?.(r); };
  host.classifier = createClassifier(o.rules);
  host.holes = createHoles({ doc: o.doc, win: o.win, layer: o.layer });
  host.planes = createPlaneStage(o.layer, PLANE_LOOK);
  host.seenHoles = null;
  host.geometry = createGeometry({
    level: () => host.level,
    holes: { at: (x, y) => host.holes.holesAt(x, y), meeting: (b) => host.holes.holesMeeting(b), box: (id) => host.holes.box(id), blocked: (id, boxes) => host.holes.blocked(id, boxes) },
    physics: () => host.physics,
  });
  host.debrisCanvas = __PHYSICS_PREVIEW__ && o.debrisCanvas === true;
  // The debris canvas is compiled only into preview builds (ADR-028: opt-in).
  host.debris = __PHYSICS_PREVIEW__ ? createDebrisRenderer(o.layer, o.debrisFault) : null;
  host.debrisStats = { submitted: 0, drawn: 0, offscreen: 0, backingPixels: 0, reallocations: 0 };
  host.lastDrawn = null;
  host.pieceWrites = 0;
  host.releases = 0;
  host.baked = new Map();
  host.stillWrites = 0;
  host.viewBuilds = 0;
  host.pieceRenderer = "atom";
  host.maxCanvasAtoms = 0;
  host.maxBackingPixels = 0;
  /** One owner per piece of the page (L1): grabs and broken words claim their source here, synchronously. */
  host.ledger = createLedger();
  /** Words live around the wizard (P1); null when the game runs without pieces. */
  host.pieces = o.pieces
    ? createPieces({
        tuning: o.pieces,
        drawLimit: () => host.drawnCap,
        letters: o.physicalLetters === true, // B1: letters are in release
        rules: __PHYSICS_PREVIEW__ && o.physicalRules === true,
        ruleMasked: host.holes.ruleMasked,
        ruleOwner: (p) => o.ruleOwner?.(p) ?? null,
        images: __PHYSICS_PREVIEW__ && o.imageFracture === true,
        paint: __PHYSICS_PREVIEW__ && o.paintFracture === true,
        paintAvailable: host.holes.paintAvailable,
        paintFrames: o.paintFrames,
        structureFrames: __PHYSICS_PREVIEW__ && o.structureFrames === true,
        containmentFrames: __PHYSICS_PREVIEW__ && o.containmentFrames === true,
        detachedFrameSides: host.holes.detachedFrameSides,
        frameMasked: host.holes.frameMasked,
        propPhysics: o.physics,
        imageOwner: (s) => o.imageOwner?.(s) ?? null,
        // A pending Authority grab (or arriving saved item) owns the whole source.
        // Do not fracture it during the request/confirm window.
        imageAvailable: (el) => ![...host.props.values()].some((p) => p.target?.el === el),
        read: () => host.read(),
        blockRefOf: (id) => o.blockRefOf?.(id) ?? null,
        taken: (box) => host.taken(box),
        ledger: host.ledger,
        snapshot: (t, r) => host.snapshotOf(t, r),
        // Big words are matter only where their letters are (Section 5.5, amended).
        ...((m) => (m ? { ink: createInk(m, { minPx: INK_TRIM_MIN_PX }) } : {}))(domInk(o.win)),
      })
    : null;
  /** A hole opened or closed: the zone is read again. */
  host.holesChanged = () => host.pieces?.holesChanged();
  /** Layout epochs (L7): every level after the first is a real layout change. */
  host.levels = 0;
  /** Fixed steps taken: when each piece came loose. */
  host.stepCount = 0;
  /** Drawn props with no body: floating home, or waiting for the room's answer. */
  host.bodiless = () => {
    let n = 0;
    for (const p of host.props.values()) if (p.body === null) n++;
    return n;
  };
  host.props = new Map<ObjectId, Prop>();
  host.grabHistory = createGrabHistory();
  host.reading = null;
  host.physics = null;
  host.level = null;
  host.nextObj = 1;
  host.disposed = false;
  /** The drawn-props cap: MAX_DRAWN_PROPS, lowered only by end-to-end tests to reach it quickly. */
  host.drawnCap = MAX_DRAWN_PROPS;
  host.epochReasons = {};
  host.epochShifted = 0;
  host.dormantCap = DORMANT_ATOM_CAP;
  host.pendingPress = null;
  /** While the Store stows the held item (M2 S2), presses are dropped: nothing thrown that's already in the bag. */
  host.handsLocked = false;
  /** An item carried in through a link, waiting for the first level to be taken in hand (M1 PR H). */
  host.arriving = null;
  host.wizardAt = null;
  host.emPx = 16;

  host.read = (): Reading => (host.reading ??= readPage(o.root));
  /** The rest of the page around the article (ADR-024, decision 6): for grabs there only, never saved. */
  host.restReading = null;
  host.readRest = (): Reading => (host.restReading ??= readPage(o.doc.body, o.root));
  host.readingOf = (p: { outside: boolean }): Reading => (p.outside ? host.readRest() : host.read());
  /**
   * The outline preview's block boxes, per reading (ruling 4 on #203): measured once,
   * forgotten whenever the layout may have changed (geometryChanged: every rescan
   * trigger) and on any scroll inside the page (a scroll box moves its blocks without
   * a page scroll). Scrolling the page itself moves nothing in document px.
   */
  host.extents = null;
  host.restExtents = null;
  host.extentsOf = (r: Reading): BlockExtents => {
    if (r === host.reading) return host.extents?.reading === r ? host.extents : (host.extents = blockExtents(r));
    return host.restExtents?.reading === r ? host.restExtents : (host.restExtents = blockExtents(r));
  };
  host.forgetExtents = () => {
    host.extents?.forget();
    host.restExtents?.forget();
  };
  host.innerScroll = (e: Event) => {
    if (e.target !== o.doc) host.forgetExtents();
  };
  o.doc.addEventListener("scroll", host.innerScroll, { capture: true, passive: true });

  host.ensurePhysics = (): Physics | null => {
    if (!host.physics && host.level) {
      // The game's one field until spells use the others (P2 A5): gravity, the wizard's.
      host.physics = createPhysics({ level: host.level, physics: o.physics, gravityPx: o.gravityPx, fields: [gravityField(o.gravityPx)], rng: seededRng(1), jay: host.jayMatter, maxSlopeDeg: MAX_SLOPE_DEG, ...(o.pieces ? { pieces: { ...o.pieces, maxPieces: awakeCapacity(o.pieces.maxPieces, DEFAULT_STRIKE_ZONES) } } : {}),
        // The lab's glove (G2): its joint only in playtest builds; the release build drops the module.
        ...(import.meta.env.MODE === "playtest" ? { glove: installGlove } : {}) });
      // ADR-030: sleeping loose matter gives up its bodies (in release since the owner's 2026-12-24 decision).
      if (o.pieces) host.physics.setDormancy({ ...DEFAULT_DORMANCY, maxDormantAtoms: host.dormantCap });
    }
    return host.physics;
  };

  /**
   * What the engine may break this call (decision record after #161, finding 1): the
   * live words whose source checks pass and whose claim is free, while our sheet is
   * there, and room for loose bodies under MAX_DRAWN_PROPS. Prepared in the frame,
   * before the step or strike: DOM reads only, no layout.
   */
  // Pending ordinary props reserve draw AND body capacity before the Authority
  // answers. Compound bodies reserve one draw slot per visible atom.
  host.capacity = (reserveOrdinary = 0) => {
    let drawn = reserveOrdinary;
    for (const p of host.props.values()) drawn += p.piece ? (p.released ? 0 : (p.atoms?.length ?? 0)) : 1;
    return {
      bodies: Math.min(host.drawnCap, o.physics.maxDynamicProps) - (host.physics?.propCount() ?? 0) - host.bodiless() - reserveOrdinary,
      atoms: host.drawnCap - drawn,
      rects: host.holes.pooledRemaining(),
    };
  };
  host.canArrive = () => {
    const room = host.capacity(1);
    return room.atoms >= 0 && room.bodies >= 0 && !host.carried();
  };
  host.gate = (reserveOrdinary = 0): FractureGate => {
    const admissible = host.pieces && !host.holes.dropped() ? host.pieces.admissible(true) : new Set<string>();
    const rectsByAtom = host.pieces?.rectCosts(admissible) ?? new Map<string, number>();
    return { admissible, rectsByAtom, rectGroupByAtom: host.pieces?.rectGroups(admissible) ?? new Map<string, string>(), budget: host.capacity(reserveOrdinary) };
  };
  /** The engine's takeAtom with this moment's gate: a grab's neighbours come off only as a strike's would. */
  host.gated = (p: Physics | null) => (p ? { takeAtoms: (keys: readonly string[]) => {
    const taken = p.takeAtoms(keys, host.gate(1));
    if (taken) host.absorb();
    return taken;
  } } : null);

  /**
   * Whether a room answer is still for a prop on the page: one removed meanwhile (a
   * Store rejection or a restore reconciled it away, or it went into the bag) is
   * gone, and its late answers change nothing.
   */
  host.live = (p: Prop): boolean => !host.disposed && host.props.get(p.obj) === p;

  host.carried = (): Prop | undefined => [...host.props.values()].find((p) => p.phase === "carried" || p.phase === "throwing" || p.phase === "reaching");

  /** A text anchor at the start of the reading's first block with text: the last fallback for where something is. */
  host.firstAnchor = (): Anchor | null => {
    const block = host.read().blocks.find((b) => b.text.length > 0);
    return block ? { kind: "text", block: blockRef(block), offset: 0 } : null;
  };

  /** A saved anchor for what a grab lifted (ADR-001's saved anchors; M1 PR G): computed at the grant, from this reading. */

  host.looked = false;
  host.pageLookNow = null;

  /** Is this spot already taken (in a hole)? */
  host.taken = (box: PageBox): boolean => host.geometry.holeAt(box.x + box.w / 2, box.y + box.h / 2);
  /** A prop's bounds in the simulation now, document px. */
  host.boxOf = (p: Prop): PageBox => {
    const s = host.physics!.prop(p.body!);
    return { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
  };

  /** Where a prop's spot is now: its hole, or where it was taken (only props with a home here heal). */
  host.homeBox = (p: Prop, target: GrabTarget): PageBox => (p.hole !== null ? host.holes.box(p.hole) : null) ?? target.box;


  host.targetSpan = (target: GrabTarget | null, outside: boolean): Interval | undefined => {
    if (__PHYSICS_PREVIEW__ && target?.kind==="image") return wholeImageSpan(target.el);
    if (outside || !target?.word || target.anchor.kind!=="text") return undefined;
    const ref=target.anchor.block;
    return {block:`${ref.fp}:${ref.occ}`,start:target.word.start,end:target.word.end};
  };

  host.releaseFailures = 0;
  host.capacityRefusals = 0;
  host.solverMs = 0;

  host.carryDrift = null;

  /** A prop is gone from the page: its claim on the source goes with it (L1). */
  host.forget = (p: Prop) => {
    host.props.delete(p.obj);
    host.ledger.release(p.obj);
    if (host.targetSpan(p.target,p.outside) || (__PHYSICS_PREVIEW__ && o.containmentFrames)) host.holesChanged();
  };

  host.failedClosed = false;
  return host;
};
