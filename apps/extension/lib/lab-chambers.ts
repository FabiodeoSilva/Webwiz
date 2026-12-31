// The physics lab (every playtest build; p1 shows only its own sections): one long walk toward the
// horizon on the right, its sections side by side and parted by faint beacons (owner, 2026-12-27,
// reversing "separate rooms": "he can test literally everything as he walks"). Everything here is authored
// DOM that the normal adapter reads like an article's paint and glyphs; nothing runs physics,
// creates bespoke colliders or scripts a fracture. What a room tests is drawn in bone ink and
// can break; its furniture is rounded stone paint, which the game keeps whole.
/** What a check reads (lib/lab-readings.ts), shown beside it and carried in the report. */
import { LETTER_PIECE_PHYSICS } from "@webwiz/content";
import type { Group, Rule } from "./lab-verdict";
export type ReadingId = "topSpeed" | "jump" | "airJump" | "fall" | "landing" | "pieceSpeed" | "freed" | "refused" | "fpsLow"
  | "crouchH" | "wallSlide" | "wallKick" | "hang" | "swing" | "settle" | "unhooked" | "landingFreed" | "moved" | "scripts"
  | "dropFreed" | "strained" | "pieces" | "split" | "pushSpeed" | "pushJitter" | "carrySpeed" | "carryJump" | "hitFreed" | "hangDormant" | "hangWake";
/** The values a check's own text quotes from the settings in use ($1, $2…): what the game should do. */
export type ExpectId = "walk" | "run" | "ramp" | "sprint" | "jump" | "jump2" | "hingeLimit";
/** One check (owner, 2026-12-27: measured, with its pass mark): the readings it shows, the settings
 *  its text quotes, and `question` for what the owner describes rather than passes or fails. */
/** `rule`: how the lab suggests a verdict from the reading (lib/lab-verdict.ts); the owner still judges.
 *  `of`: the specimens its readings are of (owner, 2026-12-29: its own target, not the room's totals). */
type Check = { readings?: readonly ReadingId[]; quotes?: readonly ExpectId[]; question?: true; rule?: Rule; of?: Group };
/** The specimens checks read, by their names in `specimens` below. */
const LONE: Group = { label: "labTarget_lone", names: ["lone-a", "lone-b", "lone-c"] };
const PARAGRAPH: Group = { label: "labTarget_paragraph", names: ["paragraph"] };
const CONSTELLATION: Group = { label: "labTarget_constellation", names: ["lone-c"] };
const SMALL_LETTERS: Group = { label: "labTarget_smallLetters", names: ["letter-10", "letter-14", "letter-20"] };
const LARGE_LETTERS: Group = { label: "labTarget_largeLetters", names: ["letter-40", "letter-56", "letter-76"] };
const BLOCK: Group = { label: "labTarget_block", names: ["wall"] };
const STONE_TARGET: Group = { label: "labTarget_stone", names: ["monument"] };
const ROCK: Group = { label: "labTarget_rock", names: ["rock"] };
const PEBBLE: Group = { label: "labTarget_pebble", names: ["pebble"] };
/** A section: its title and checks; `preview` marks those whose matter is still preview-only (docs/plans/physics.md). */
type Room = { id: string; title: string; checks: readonly Check[]; preview?: true };
/** Every section, in the walk's order, from the start toward the horizon. */
export const ALL_CHAMBERS = [
  { id:"moves", title:"labMovesTitle", checks:[
    { readings:["topSpeed"], quotes:["walk","run","ramp"], rule:{ kind:"near", reading:"topSpeed", expect:"run", unless:"sprint" } },
    { readings:["topSpeed"], quotes:["sprint"], rule:{ kind:"near", reading:"topSpeed", expect:"sprint" } },
    { readings:["jump"], quotes:["jump"], rule:{ kind:"near", reading:"jump", expect:"jump" } },
    { readings:["airJump"], quotes:["jump2"], rule:{ kind:"near", reading:"airJump", expect:"jump2" } },
    { readings:["crouchH"] }] },
  { id:"walls", title:"labWallsTitle", checks:[{ readings:["wallSlide"] }, { readings:["wallKick"] }, { readings:["hang"] }] },
  { id:"words", title:"labWordsTitle", checks:[
    { readings:["pieceSpeed"], of:LONE },
    { readings:["pieceSpeed"], of:PARAGRAPH, rule:{ kind:"less", of:PARAGRAPH, than:LONE } },
    { readings:["split"], of:CONSTELLATION, rule:{ kind:"split", of:CONSTELLATION } }] },
  { id:"text", title:"labTextTitle", checks:[{ readings:["freed","scripts"], rule:{ kind:"letters" } }, { readings:["scripts"], rule:{ kind:"whole" } },
    { readings:["pieceSpeed"], of:LARGE_LETTERS, rule:{ kind:"less", of:LARGE_LETTERS, than:SMALL_LETTERS } }] },
  { id:"hinges", title:"labHingesTitle", checks:[{ readings:["swing"] }, { readings:["settle"] }, { readings:["unhooked"], rule:{ kind:"atLeast", reading:"unhooked", value:1 } },
    { readings:["swing"], quotes:["hingeLimit"], rule:{ kind:"atMost", reading:"swing", expect:"hingeLimit" } },
    // ADR-030, amended 2026-12-29: left alone, a hanging word goes dormant and still hangs when he comes back.
    { readings:["hangDormant", "hangWake"] }] },
  { id:"letgo", title:"labLetGoTitle", checks:[{}, { readings:["dropFreed"], rule:{ kind:"zero", reading:"dropFreed" } }] },
  { id:"impact", title:"labImpactTitle", checks:[{ readings:["fall","landing","landingFreed"], question:true }, { readings:["pieces"], of:BLOCK, rule:{ kind:"intact", of:BLOCK } }] },
  { id:"strain", title:"labStrainTitle", checks:[{}, { readings:["strained","moved"], of:STONE_TARGET, rule:{ kind:"still", of:STONE_TARGET, within:8 } }, {},
    { readings:["pushSpeed","pushJitter"], rule:{ kind:"steady" } }] },
  // Heavy props (ADR-029 point 10; architect, 12-30, ruling 2): an E-grabbed prop stays one box; its weight
  // slows him, and a heavy throw breaks page words that a light one at the same energy doesn't.
  { id:"heavy", title:"labHeavyTitle", checks:[
    { readings:["carrySpeed"], rule:{ kind:"carry", reading:"carrySpeed" } },
    { readings:["carryJump"], rule:{ kind:"carry", reading:"carryJump" } },
    { readings:["hitFreed"], of:ROCK, rule:{ kind:"more", of:ROCK, than:PEBBLE } },
    { readings:["dropFreed"], rule:{ kind:"zero", reading:"dropFreed" } }] },
  { id:"stress", title:"labStressTitle", checks:[{ readings:["fpsLow"], rule:{ kind:"atLeast", reading:"fpsLow", value:50 } }, {}] },
  // P2's exit (owner, 2026-12-29): the script list and the whole-word rules, then dormancy (ADR-030).
  { id:"scripts", title:"labScriptsTitle", checks:[{}, {}, {}, {}] },
  { id:"dormant", title:"labDormantTitle", checks:[{}, {}, {}] },
  { id:"images", title:"labImagesTitle", checks:[{ readings:["pieceSpeed"] }, { readings:["refused"], rule:{ kind:"atLeast", reading:"refused", value:1 } }], preview: true },
  { id:"open", title:"labOpenTitle", checks:[{ readings:["freed"] }, {}], preview: true },
  { id:"closed", title:"labClosedTitle", checks:[{}, {}], preview: true },
  { id:"rules", title:"labRulesTitle", checks:[{ readings:["freed"] }, {}], preview: true },
  { id:"panels", title:"labPanelsTitle", checks:[{}, { question:true }], preview: true },
  { id:"frames", title:"labFramesTitle", checks:[{}, {}], preview: true },
] as const satisfies readonly Room[];
export type ChamberId = typeof ALL_CHAMBERS[number]["id"];
type Chamber = typeof ALL_CHAMBERS[number];
/** The rooms a build has: all of them in preview, only the player build's matter in p1. */
export const chambersFor = (preview: boolean): readonly Chamber[] => ALL_CHAMBERS.filter((c) => preview || !("preview" in c));
export const CHAMBERS = chambersFor(__PHYSICS_PREVIEW__);
/** A section's checks: the check and how to run it (locale keys), and what it reads, quotes and is. */
export const checksOf = (c: Chamber) => c.checks.map((k: Check, i) => ({
  key: `labCheck_${c.id}_${i + 1}`, hint: `labCheck_${c.id}_${i + 1}_hint`,
  readings: k.readings ?? [], quotes: k.quotes ?? [], question: k.question === true, rule: k.rule ?? null, of: k.of ?? null,
}));
/** A section's hypothesis (locale key). */
export const hypothesisOf = (c: Chamber) => `labHyp_${c.id}`;
/** What the settings in use say the game should do, in metres and seconds, for a check's text. */
/**
 * How high a jump at speed v rises under gravity g, px, as the game steps it: 60 steps a second,
 * gravity first and then the move (sim world.ts, step 3). v²/2g is the smooth answer; each step
 * loses a little of it, v·dt/2 in all, about 4 cm at the shipped settings (owner's report,
 * 2026-12-27: "A held jump rises 0.94 m" ✗, measured 0.89–0.90 m).
 */
export const riseOf = (v: number, g: number, dt = 1 / 60) => {
  if (!(v > 0) || !(g > 0)) return 0;
  const n = Math.floor(v / (g * dt));
  return dt * (n * v - (g * dt * n * (n + 1)) / 2);
};
type ExpectTuning = { walkSpeed: number; runSpeed: number; runRampTime: number; sprintSpeed: number; jumpSpeed: number; gravity: number; airJumps: number };
/** How far a hinge lets a word turn either way, rad: the preview letters' stops (P2 B2). */
export const HINGE_LIMIT = LETTER_PIECE_PHYSICS.hingeLimit ?? 0;
/** The same, as numbers: px/s for speeds, px for rises, s for the ramp, rad for the hinge (the suggested verdicts compare readings with these). */
export const expectedPx = (tuning: ExpectTuning): Record<ExpectId, number> => {
  const rise = riseOf(tuning.jumpSpeed, tuning.gravity);
  return { walk: tuning.walkSpeed, run: tuning.runSpeed, ramp: tuning.runRampTime, sprint: tuning.sprintSpeed, jump: rise, jump2: rise * (1 + Math.min(1, tuning.airJumps)), hingeLimit: HINGE_LIMIT };
};
export const expected = (id: ExpectId, tuning: ExpectTuning, pxPerMetre: number): string => {
  const m = (px: number) => (px / pxPerMetre).toFixed(2);
  const rise = riseOf(tuning.jumpSpeed, tuning.gravity);
  switch (id) {
    case "walk": return m(tuning.walkSpeed);
    case "run": return m(tuning.runSpeed);
    case "ramp": return tuning.runRampTime.toFixed(2);
    case "sprint": return m(tuning.sprintSpeed);
    case "jump": return m(rise);
    // Each air jump starts again from the top at full jump speed.
    case "jump2": return m(rise * (1 + Math.min(1, tuning.airJumps)));
    case "hingeLimit": return String(Math.round((HINGE_LIMIT * 180) / Math.PI));
  }
};
/** The room's number in the list: 01, 02, … */
export const roomNumber = (i: number) => String(i + 1).padStart(2, "0");
type Translate = (key: string) => string;
type Spec = { tag:"p"|"div"|"hr"|"img"|"span"|"h2"; at:[number,number]; style?:Partial<CSSStyleDeclaration>; text?:string; name?:string; image?:string };

/** The walk's geometry, document px: where the first section starts (clear of the room list), each
 *  section's width, the floor, and the sand that runs on past the last section toward the horizon. */
export const ROOM = {
  x: 240,
  width: 1000,
  floor: 640, floorThickness: 24,
  /** The sand past the last section: the horizon, nothing to test. */
  tail: 520,
} as const;
/** Where section `i` starts, document px. */
export const sectionX = (i: number) => ROOM.x + i * ROOM.width;
/** The section a document x is in (clamped to the walk). */
export const sectionAt = (x: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((x - ROOM.x) / ROOM.width)));
/** The page's size: every section side by side, then the tail. */
export const walkWidth = (n: number) => sectionX(n) + ROOM.tail;
export const roomHeight = () => ROOM.floor + ROOM.floorThickness + 16;

// Under test: bone ink, sage and terracotta, bright on the night. Furniture: dark stone.
const STONE = "rgb(44, 54, 68)";
/** The floor is the sand's own colour (draft 1: mostly sky); there are no walls (owner, 2026-12-27). */
const SAND = "rgb(44, 57, 75)";
const INK = "rgb(243, 238, 228)";
const PAINT = "rgb(122, 160, 132)";
const RUST = "rgb(210, 122, 90)";
// A Commons photograph already present in the repository's captured Toaster
// fixture. This is the lab page's own image; keep the existing image allowlist.
export const LAB_IMAGE_SRC = "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a2/Toast-1.jpg/250px-Toast-1.jpg";
const p = (text:string,x:number,y:number,style:Partial<CSSStyleDeclaration>={}, name?:string):Spec =>
  ({tag:"p",text,at:[x,y],style,...(name?{name}:{})});
const solid = (x:number,y:number,w:number,h:number,backgroundColor=PAINT,name?:string):Spec =>
  ({tag:"div",at:[x,y],style:{width:`${w}px`,height:`${h}px`,backgroundColor,border:"0",padding:"0"},...(name?{name}:{})});
const rule = (x:number,y:number,w:number,h:number,name?:string):Spec =>
  ({tag:"hr",at:[x,y],style:{width:`${w}px`,height:`${h}px`,backgroundColor:INK,border:"0",padding:"0",margin:"0"},...(name?{name}:{})});
const frame = (text:string,x:number,y:number,w:number,h:number,thickness:number,open:boolean,name?:string):Spec =>
  p(text,x,y,{width:`${w}px`,height:`${h}px`,padding:"16px",border:`${thickness}px solid ${INK}`,...(open?{borderTop:"0"}:{}),backgroundColor:"transparent",fontSize:"18px",textAlign:"center"},name);
const label = (text:string,x:number,y:number):Spec => ({tag:"span",text,at:[x,y],name:"label"});
const img = (x:number,y:number,w:number,h:number,name:string):Spec =>
  ({tag:"img",at:[x,y],style:{width:`${w}px`,height:`${h}px`,objectFit:"fill",border:"0",padding:"0"},image:LAB_IMAGE_SRC,name});
const shelf = () => solid(45,590,850,14,PAINT,"shelf");
/** A shelf that isn't under test: rounded paint, which the game keeps whole. */
const shelfAt = (x:number,y:number,w:number,name:string):Spec =>
  ({tag:"div",at:[x,y],style:{width:`${w}px`,height:"14px",backgroundColor:STONE,border:"0",padding:"0",borderRadius:"7px"},name});

/** The kicking-letters row: one "a" in each size, px, and where each stands (a letter's width apart, and a gap). */
export const LETTER_SIZES = [10, 14, 20, 28, 40, 56, 76] as const;
const LETTER_X = LETTER_SIZES.reduce<number[]>((xs, f, i) => [...xs, i === 0 ? 110 : xs[i - 1]! + LETTER_SIZES[i - 1]! * 0.6 + 34], []);
/** A room's specimens, relative to its left edge. */
const specimens = (id:ChamberId,t:Translate):Spec[] => {
  switch(id) {
    case "moves": return [
      // Open sand to run on (the floor's ruler marks the metres), then a step for a jump and one for the air jump.
      shelfAt(620,562,120,"step-low"),
      {tag:"div",at:[800,470],style:{width:"150px",height:"170px",backgroundColor:STONE,border:"0",padding:"0",borderRadius:"6px"},name:"step-high"},
      // A low stone to crouch under: lower than he stands, higher than he crouches.
      {tag:"div",at:[380,560],style:{width:"160px",height:"44px",backgroundColor:STONE,border:"0",padding:"0",borderRadius:"6px"},name:"low-stone"},
    ];
    case "walls": return [
      // A pillar to slide down and kick off, hung clear of the sand so the walk goes on under it,
      // and a high step beside a shelf whose edge he can catch. Everything on the walk can be passed:
      // walked under, jumped (a held jump and the air jump reach 236 px) or crouched under.
      {tag:"div",at:[300,200],style:{width:"40px",height:"330px",backgroundColor:STONE,border:"0",padding:"0",borderRadius:"6px"},name:"pillar"},
      {tag:"div",at:[560,470],style:{width:"120px",height:"170px",backgroundColor:STONE,border:"0",padding:"0",borderRadius:"6px"},name:"step-high"},
      shelfAt(780,380,180,"shelf"),
    ];
    case "words": return [
      p(t("labWordsAsh"),185,592,{fontSize:"36px",fontFamily:"Georgia, serif"},"lone-a"),
      p(t("labWordsLantern"),268,592,{fontSize:"36px",fontFamily:"Georgia, serif"},"lone-b"),
      p(t("labWordsConstellation"),398,592,{fontSize:"36px",fontFamily:"Georgia, serif"},"lone-c"),
      // The paragraph over its plinth: rounded stone, kept whole, with headroom for him between
      // them (his box is 44 px), so the walk goes on across the plinth.
      {tag:"div",at:[590,540],style:{width:"390px",height:"100px",backgroundColor:STONE,border:"0",padding:"0",borderRadius:"6px"},name:"plinth"},
      p(t("labWordsParagraph"),602,350,{width:"366px",fontSize:"22px",lineHeight:"1.5",fontFamily:"Georgia, serif"},"paragraph"),
    ];
    case "open": return [
      frame("PIXEL",290,265,168,126,4,true,"shell"),shelf(),
      label(t("labOpenMouth"),292,410),
      p(t("labTextThrow"),540,380,{fontSize:"19px"},"throw-target"),
    ];
    case "closed": return [
      frame("PIXEL",290,265,168,126,4,false,"shell"),shelf(),
      label(t("labClosedMouth"),292,410),p(t("labTextThrow"),540,380,{fontSize:"19px"},"throw-target"),
    ];
    case "text": return [
      p("MIXED WIDTHS",330,285,{fontSize:"16px",fontFamily:"Arial"},"small-text"),
      p("Web wizard letters",470,350,{fontSize:"28px",fontFamily:"Georgia"},"medium-text"),
      p("TYPOGRAPHY",200,475,{fontSize:"54px",fontWeight:"700"},"large-text"),
      p("العربية 日本語 café",700,570,{fontSize:"24px"},"shaped-text"),
      // One letter at a time, small to large, standing on the sand (owner, 2026-12-27: "kick
      // individual letters in different sizes ... when I kick a smaller letter, it flies").
      ...LETTER_SIZES.map((f, i) => p("a", LETTER_X[i]!, ROOM.floor - f, { fontSize: `${f}px`, lineHeight: "1", fontFamily: "Georgia, serif" }, `letter-${f}`)),
    ];
    case "hinges": return [
      shelfAt(290,390,600,"hinge-shelf"),
      p("Swing",560,354,{fontSize:"28px",fontFamily:"Georgia"},"swing-a"),
      p("pendulum",720,354,{fontSize:"28px",fontFamily:"Georgia"},"swing-b"),
    ];
    case "letgo": return [
      p("TYPES",190,604,{fontSize:"22px",fontWeight:"700",letterSpacing:"0.04em"},"types"),
      p("White bread, brown bread, rye, sourdough, brioche and bagels all toast differently.",360,480,{width:"420px",fontSize:"19px",lineHeight:"1.5"},"paragraph"),
      shelfAt(340,600,460,"paragraph-shelf"),
    ];
    case "rules": return [
      ...[1,2,4,8].flatMap((h,i)=>[
        label(`${h} px`,335+i*150,390),
        rule(330+i*150,420,120,h,`rule-${h}`),
      ]),
      rule(300,560,460,2,"long-rule"),
    ];
    case "panels": return [
      solid(330,275,130,95,RUST,"small-panel"),
      solid(515,300,210,150,PAINT,"large-panel"),
      solid(780,375,22,135,INK,"vertical-stroke"),
    ];
    case "frames": return [
      frame("A, B!",320,260,175,135,4,false,"four-sided-frame"),
      frame("C, D!",620,295,180,155,3,true,"three-sided-frame"),
      p(t("labTextThrow"),540,520),
    ];
    case "images": return [
      img(320,290,96,72,"light-image"),img(450,275,200,150,"medium-image"),
      img(660,295,270,200,"heavy-image"),
      label("96 × 72",320,370),label("200 × 150",450,433),label("270 × 200",660,503),
    ];
    case "impact": return [
      // Stone steps up to the high line, to his right (he starts on the sand): each a jump above the last.
      shelfAt(180,555,80,"step-1"),shelfAt(280,450,80,"step-2"),
      rule(380,345,140,4,"jump-off"),
      p("Break this landing",560,520,{fontSize:"24px"},"landing-text"),
      rule(540,600,250,2,"landing-rule"),
      solid(840,440,115,100,RUST,"wall"),
    ];
    case "heavy": return [
      // ROCK: 148 px Georgia heavy, about 75,000 px² of ink box, about 88 kg at heading density (1.2 kg per
      // 1,024 px²): just under his 96 kg limit. The pebble: 32 px, about 1,700 px², about 2 kg.
      {tag:"h2",text:"ROCK",at:[60,474],style:{fontSize:"148px",fontWeight:"800",lineHeight:"1.1",fontFamily:"Georgia, serif",letterSpacing:"0.02em",margin:"0",padding:"0",border:"0"},name:"rock"},
      {tag:"h2",text:"pip",at:[570,602],style:{fontSize:"32px",fontWeight:"700",lineHeight:"1.1",margin:"0",padding:"0",border:"0"},name:"pebble"},
      // The page words to throw at, and to put ROCK down on.
      p("Crumbs, crusts and the heel of the loaf, swept from the board.",690,476,{width:"260px",fontSize:"20px",lineHeight:"1.5"},"crumbs"),
      shelfAt(670,566,290,"crumbs-shelf"),
    ];
    case "strain": return [
      // Over his 96 kg limit at heading density: about 100,000 px².
      {tag:"h2",text:"STONE",at:[320,440],style:{fontSize:"150px",fontWeight:"800",lineHeight:"1.1",fontFamily:"Georgia, serif",letterSpacing:"0.02em",margin:"0",padding:"0",border:"0"},name:"monument"},
      // Words to knock loose and push along together: the more of them, the slower (ADR-029 decision 6, amended).
      p("push these heavy words along",820,600,{fontSize:"30px"},"push-words"),
    ];
    case "scripts": return [
      // Break into letters (the plan's script list): Greek, Cyrillic, Hebrew, Armenian, Georgian, Korean.
      p("ΒΙΒΛΙΟ",120,600,{fontSize:"30px"},"greek"),
      p("КНИГА",270,600,{fontSize:"30px"},"cyrillic"),
      p("ספר",410,600,{fontSize:"30px"},"hebrew"),
      p("ԳԻՐՔ",490,600,{fontSize:"30px"},"armenian"),
      p("წიგნი",610,600,{fontSize:"30px"},"georgian"),
      p("도서관",750,600,{fontSize:"30px"},"korean"),
      // Up on the shelf: Hindi breaks only between its joined clusters; Thai and Tamil stay whole.
      shelfAt(110,470,800,"scripts-shelf"),
      p("पुस्तक",130,430,{fontSize:"30px"},"hindi"),
      p("หนังสือ",300,430,{fontSize:"30px"},"thai"),
      p("நூலகம்",470,430,{fontSize:"30px"},"tamil"),
      // Words that stay whole whatever their script: a ligature, two directions, a turned word.
      p("office",640,430,{fontSize:"30px",fontFamily:"Georgia, serif"},"ligature"),
      p("ספרbook",760,430,{fontSize:"26px"},"bidi"),
      p("turned",380,300,{fontSize:"30px",transform:"rotate(-12deg)"},"turned"),
    ];
    case "dormant": return [
      // A pile to leave behind: words on a low shelf, kicked down onto the sand, then left two sections away.
      shelfAt(200,560,560,"pile-shelf"),
      ...Array.from({length:4},(_,i)=>p(["lantern","ember","quill","ink"][i]!,215+i*135,524,{fontSize:"28px",fontFamily:"Georgia, serif"},`pile-${i}`)),
      p("The library keeps every letter where it fell, asleep, until someone comes back for it.",230,400,{width:"500px",fontSize:"20px",lineHeight:"1.5"},"pile-paragraph"),
    ];
    case "stress": return [
      ...Array.from({length:7},(_,i)=>p("Pixels words letters fragments",300+(i%2)*85,260+i*55,{fontSize:`${18+(i%3)*3}px`},`stress-${i}`)),
      ...Array.from({length:5},(_,i)=>solid(700+i*45,270+i*65,36,36,RUST,`block-${i}`)),
    ];
  }
};

/** The floor is stone the game never breaks, as on real pages: rounded paint, under the whole walk. */
const floor = (n: number): Spec =>
  ({ tag: "div", at: [0, ROOM.floor], style: { width: `${walkWidth(n)}px`, height: `${ROOM.floorThickness}px`, backgroundColor: SAND, border: "0", padding: "0", borderRadius: "2px" }, name: "floor" });

const build = (doc: Document, s: Spec, t: Translate, room: string, dx: number): HTMLElement => {
  const el = doc.createElement(s.tag);
  el.className = s.name === "label" ? "spec-label" : "specimen";
  el.style.left = `${s.at[0] + dx}px`;
  el.style.top = `${s.at[1]}px`;
  if (s.style) Object.assign(el.style, s.style);
  if (s.name) el.dataset.specimen = s.name;
  el.dataset.room = room;
  if (s.text) el.textContent = s.text;
  if (s.image && el instanceof HTMLImageElement) {
    el.referrerPolicy = "no-referrer";
    el.alt = t("labImageAlt");
    el.src = s.image;
  }
  return el;
};

/** Where Jay starts in each section: on the sand, near its beacon, clear of the specimens. */
export const JAY_START = { x: 70, w: 24 } as const;
/** Authors the whole walk into `arena`, the part of the page the game reads: each section's
 *  specimens at its place along the walk, and one floor under all of them. */
export const renderWalk = (arena: HTMLElement, sections: readonly { id: ChamberId }[], t: Translate) => {
  const doc = arena.ownerDocument;
  for (const [i, c] of sections.entries()) for (const s of specimens(c.id, t)) arena.append(build(doc, s, t, c.id, sectionX(i)));
  arena.append(build(doc, floor(sections.length), t, "room", 0));
};
