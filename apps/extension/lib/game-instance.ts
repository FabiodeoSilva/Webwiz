import type { PageRef } from "@webwiz/protocol";
import type { LevelInput, PlatformDensity } from "@webwiz/sim";
import type { Tuning } from "@webwiz/content";
import type { CameraTuning, ConsentSwitches, CueStyle, DrawPlane, JayPart, PauseView } from "@webwiz/render";
import type { PlayStatus } from "./play";

// The running game registers itself under this key in the extension's isolated
// world (Section 2.3: injection is idempotent). Page scripts can't see it.
export const GAME_INSTANCE_KEY = "__webwizGame";

// Set in the same world when a game ends in this page (dismissed or crashed), and
// cleared when a game starts again. Navigation never sets it: a page hide isn't
// an ending. It lets the worker tell "dismissed" from "still loading" (ADR-016).
export const GAME_ENDED_KEY = "__webwizGameEnded";

/** A ghost run being recorded, and the echo being replayed if any (S12). */
export type GhostStatus = {
  /** Null on a special page: nothing is recorded there (ADR-024, amendment 1). */
  recording: { bytes: number; full: boolean; frames: number } | null;
  replay: { frames: number; of: number; unplaced: number; echo: { x: number; y: number } | null; props: { obj: string; mode: string; at: { x: number; y: number } | null }[]; finished: boolean } | null;
};

/** `menu`: the pause menu's view, or null while playing (M1 PR F). */
/** `page`: null on a special page, which has no identity (ADR-024, amendment 1). */
/** The bag (M2 S2): closed, opening (its record asked for), open, taking an item out; the ids drawn; a stow under way. */
export type BagStatus = { state: "closed" | "opening" | "open" | "taking"; shown: string[]; stowing: boolean };

/** The back/forward cache (M2 N1): how often this page's game went into it, and how often it resumed after the worker's answer. */
export type CacheStatus = { stored: number; resumed: number };

/** Once-per-profile notices this game showed (M2 N3). */
export type NoticesStatus = { shown: string[] };
/** Consent (R3): what Privacy's switches show, and whether the game sends frame samples. */
export type PrivacyStatus = { shown: ConsentSwitches; sharesStats: boolean };
/** The Store session (R1): suspended means saving has stopped for this game. */
export type StoreStatus = { suspended: boolean };
export type GameStatus = PlayStatus & { page: PageRef | null; menu: PauseView | null; bag: BagStatus; ghost: GhostStatus; cache: CacheStatus; notices: NoticesStatus; privacy: PrivacyStatus; store: StoreStatus };

export type GameInstance = {
  dismiss(): void;
  /** The namespace of this document's claim, as last heard; null before game.ready (the toolbar's probe reports it, R2). */
  namespace(): string | null;
  status(): GameStatus;
  /** The level as scanned so far (end-to-end tests, the level inspector). */
  level(): LevelInput;
  /** Switches the platform-density preset and rescans (the S1 tuning panel). */
  setDensity(density: PlatformDensity): void;
  /** The grab cue's look (playtest builds: the cue menu, and the lab's rail). */
  setCueStyle?(style: CueStyle): void;
  /** Changes some movement values (playtest builds: the lab's Settings sheet); the rest stay as they are. */
  setTuning?(change: Partial<Tuning>): void;
  /** The game's time (playtest builds: the lab's glove): 1, ½, ¼, ⅒, or 0 to stop it. */
  setTimeScale?(scale: number): void;
  timeScale?(): number;
  /** Jay at each step of the game since the lab last asked (playtest builds): its readings count game time, not the screen's. */
  labTrace?(): readonly { step: number; x: number; y: number; w: number; h: number; onGround: boolean; contact: "ground" | "wall" | "ledge" | "air" }[];
  /** Changes some of the camera's values (playtest builds: the lab's Settings sheet). */
  setCamera?(change: Partial<CameraTuning>): void;
  /** Shows the Back plane whole, not only through the page's holes (playtest builds: the lab's Look). */
  seeBehind?(on: boolean): void;
  /** Hides or shows one plane's drawings (playtest builds: the lab's planes stack). */
  showPlane?(plane: DrawPlane, on: boolean): void;
  /** The hosts of the game's two layers, the document's then the screen's (playtest builds: the lab's speed test hides them). */
  layerHosts?(): readonly HTMLElement[];
  /** The lab's glove as a hand (G2), document px: take what's there (held, asked of the room, refused, or nothing), pull it, let it go. */
  gloveTake?(x: number, y: number): "held" | "asking" | "refused" | "none";
  gloveTo?(x: number, y: number): void;
  gloveLetGo?(): void;
  /** The lab's glove (G3): a stroke, document px, cuts the bonds of text it crosses. */
  gloveCut?(path: readonly { x: number; y: number }[]): { cut: number; refused: boolean };
  /** What the glove holds (its object), or null. */
  gloveHeld?(): string | null;
  /** While time is stopped, lives one step of the game (1/60 s) on the next frame. */
  stepFrame?(): void;
  /** Playtest builds: the angles Jay was last drawn at, degrees from rest, and his motion (the lab's record). */
  jayAngles?(): { head: number; lean: number; motion: string } | null;
  /** The part of Jay drawn at a point (client px), deepest first, with his motion and how far into it; null where he isn't. */
  jayAt?(clientX: number, clientY: number): { parts: JayPart[]; motion: string; phase: number } | null;
};
