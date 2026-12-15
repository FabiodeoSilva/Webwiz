// Shapes the extension saves or hands between contexts: prop snapshots
// (ADR-008, extension doc Section 5.8), inventory items (Section 7.1) and the
// activeGame record (Section 6.3).

import { CONTEXT_UTF16_UNITS } from "../limits.js";
import { LINK_TEXT_MAX } from "../messages.js";
import { AnchorSchema } from "./positions.js";
import { token, utf16Max } from "./strings.js";
import { z } from "./zod.js";

const positiveId = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
const timestampMs = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

/** Which page: language plus page ID, with the revision as information (ADR-001 layer 1). */
export const PageRefSchema = z.strictObject({
  /** Wiki language code, as in the subdomain: "en", "simple", "zh-min-nan". */
  lang: z.string().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/).max(32),
  pageId: positiveId,
  rev: positiveId,
});
export type PageRef = z.infer<typeof PageRefSchema>;

// Computed colors as the browser reports them. Snapshot colors end up in our
// stylesheet, so nothing else gets through: no names, no var(), no url().
const cssColor = z
  .string()
  .regex(/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/);

// A file name on the wiki: no path separators or characters titles can't hold.
const fileName = z.string().regex(/^[^/\\#<>[\]|{}\u0000-\u001f]{1,255}$/);

// A page path (ADR-023, decision 6; any namespace since ADR-024, decision 7), never a full URL: /wiki/ and
// an encoded title, nothing that could leave the path.
const articlePath = z.string().max(512).regex(/^\/wiki\/[^\s?#<>"'\\]+$/);
/**
 * An image's own picture (ADR-024, decision 5): https, on exactly Wikimedia's two
 * image hosts (rule 12), no port or credentials, nothing that could leave a URL.
 */
const imageSrc = z.string().max(2048).regex(/^https:\/\/(?:upload|thumb)\.wikimedia\.org\/[^\s"'<>\\]+$/);

// A text prop's look, sampled from the source's computed style (ADR-023, decision 6).
// Closed: it ends up in our stylesheet, so a family is names, quotes, commas and spaces only.
const propStyle = z.strictObject({
  family: z.string().regex(/^[A-Za-z0-9 ,"'_-]{1,200}$/),
  sizePx: z.number().min(1).max(200),
  weight: z.int().min(1).max(1000),
  italic: z.boolean(),
  color: cssColor,
  /** Right to left (Hebrew, Arabic) when the source's text is; absent for left to right (ADR-024, decision 7). Additive. */
  dir: z.literal("rtl").optional(),
});

const SNAPSHOT_TEXT_MAX = 200;
const CRATE_LABEL_MAX = 80;

export const PropSnapshotSchema = z
  .strictObject({
    kind: z.enum(["heading", "image", "link", "word", "crate"]),
    /** At most 200 characters, read with textContent. */
    text: utf16Max(SNAPSHOT_TEXT_MAX).optional(),
    /** Wikipedia file name, for images. */
    imageFile: fileName.optional(),
    /** Styled by OUR stylesheet. */
    role: z.enum(["h2", "h3", "body", "link", "crate"]),
    /** Crates only: the element's tag and a short excerpt. */
    label: utf16Max(CRATE_LABEL_MAX).optional(),
    /** Crates only: sampled from computed styles. */
    colors: z.strictObject({ fg: cssColor, bg: cssColor }).optional(),
    /** Links only: where it goes, a main-namespace article path. */
    href: articlePath.optional(),
    /** Text props (headings, links, words): the source's font and color. */
    style: propStyle.optional(),
    /** Images only: the picture drawn (its currentSrc) and its natural size, px. Additive; nothing persists it until M2. */
    img: z.strictObject({ src: imageSrc, w: z.int().positive().max(100_000), h: z.int().positive().max(100_000) }).optional(),
    /** Size in content em. */
    w: z.number().positive(),
    h: z.number().positive(),
  })
  .superRefine((s, ctx) => {
    const crate = s.kind === "crate";
    if (crate !== (s.role === "crate")) ctx.addIssue({ code: "custom", message: "role is crate exactly when kind is crate" });
    if (!crate && (s.label !== undefined || s.colors !== undefined)) {
      ctx.addIssue({ code: "custom", message: "label and colors are for crates only" });
    }
    if (s.href !== undefined && s.kind !== "link") ctx.addIssue({ code: "custom", message: "href is for links only" });
    if (s.style !== undefined && !(s.kind === "heading" || s.kind === "link" || s.kind === "word")) ctx.addIssue({ code: "custom", message: "style is for text props only" });
    if (s.img !== undefined && s.kind !== "image") ctx.addIssue({ code: "custom", message: "img is for images only" });
    if (s.kind === "image" && s.imageFile === undefined) ctx.addIssue({ code: "custom", message: "images need imageFile" });
  });
export type PropSnapshot = z.infer<typeof PropSnapshotSchema>;

/**
 * A saved anchor (ADR-001's saved anchors; M1 PR G): the page and revision, the
 * normalization version it was made with, the anchor with its block's copies, and
 * for a spot in text, about 16 characters on each side of it.
 */
export const SavedSourceSchema = z
  .strictObject({
    ...PageRefSchema.shape,
    normVersion: z.int().min(1).max(0xffff),
    anchor: AnchorSchema,
    context: z.strictObject({ before: utf16Max(CONTEXT_UTF16_UNITS), after: utf16Max(CONTEXT_UTF16_UNITS) }).optional(),
  })
  .superRefine((s, ctx) => {
    if ((s.anchor.kind === "text") !== (s.context !== undefined)) ctx.addIssue({ code: "custom", message: "context is for text anchors, and they need it" });
    if (s.anchor.block.copies === undefined) ctx.addIssue({ code: "custom", message: "a saved ref records its copies" });
  });
export type SavedSource = z.infer<typeof SavedSourceSchema>;

export const ItemSchema = z.strictObject({
  id: token(),
  /** The only drawing source (ADR-008). */
  snapshot: PropSnapshotSchema,
  /**
   * Where it came from (ADR-001), computed lazily. Absent for an item lifted on a
   * special page, which has no page identity (ADR-024, amendment 1): it has no home anywhere.
   */
  source: SavedSourceSchema.optional(),
  held: z.boolean(),
  /** Left on a page it has no home on (M2 S3): back in the bag when the wizard leaves. Never with `held`. */
  resting: z.literal(true).optional(),
  acquiredAt: timestampMs,
  /** Season 0: never economy data (ADR-011). */
  origin: z.literal("local"),
  season: z.literal("s0"),
});
export type Item = z.infer<typeof ItemSchema>;

/** A namespace: one per claim, `crypto.randomUUID()` minted by the worker (H1, R3-06). */
export const NamespaceSchema = z.uuid();

export const ActiveGameSchema = z.strictObject({
  tabId: z.int().min(0),
  startedAt: timestampMs,
  hp: z.number().min(0),
  /** A quest step ID from content data. */
  questStep: token().optional(),
  /** Where to appear next. */
  spawn: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("top") }),
    z.strictObject({ kind: z.literal("fromLink"), linkText: utf16Max(LINK_TEXT_MAX) }),
  ]),
  /** Null while the game is on a special page, which has no page identity (ADR-024, amendment 1). */
  lastPage: PageRefSchema.nullable(),
  // The holder (H1, "Claims"): the document whose claim is current. Every committed
  // claim raises the epoch and mints a new namespace.
  /** Chrome's `documentId` of the holder's document (Chrome 106). */
  documentId: z.string().min(1).max(128),
  epoch: z.int().min(1).max(Number.MAX_SAFE_INTEGER),
  ns: NamespaceSchema,
  /** When the holder became the page the player sees: system-clock milliseconds. */
  activation: z.number().min(0).max(Number.MAX_SAFE_INTEGER),
  /** `starting` after a summon, `transferring` after a page's claim, `active` once its game said game.ready. */
  state: z.enum(["starting", "transferring", "active"]),
});
export type ActiveGame = z.infer<typeof ActiveGameSchema>;

/**
 * How `activeGame` is stored (extension doc, Sections 6.3 and 7.2): `rev` rises on
 * every write, ending the game included (which stores `game: null`), so a write
 * that read an older record can't land after it.
 */
export const ActiveGameRecordSchema = z.strictObject({
  rev: z.int().min(0),
  game: ActiveGameSchema.nullable(),
});
export type ActiveGameRecord = z.infer<typeof ActiveGameRecordSchema>;
