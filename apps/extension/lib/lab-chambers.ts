// The physics lab (every playtest build; p1 shows only its own rooms): one room per page, reached
// from the rail (owner, 2026-12-27: "separate rooms, not a long walk"). Everything here is authored
// DOM that the normal adapter reads like an article's paint and glyphs; nothing runs physics,
// creates bespoke colliders or scripts a fracture. What a room tests is drawn in bone ink and
// can break; its furniture is rounded stone paint, which the game keeps whole.
/** A room: its title, and the checks the owner judges in it (2 or 3, each with a hint). */
type Room = { id: string; title: string; checks: number; preview?: true };
/** Every room, in the rail's order; `preview` marks those whose matter is still preview-only (docs/plans/physics.md). */
export const ALL_CHAMBERS = [
  { id:"words", title:"labWordsTitle", checks:3 },
  { id:"text", title:"labTextTitle", checks:2 },
  { id:"hinges", title:"labHingesTitle", checks:3 },
  { id:"letgo", title:"labLetGoTitle", checks:2 },
  { id:"impact", title:"labImpactTitle", checks:2 },
  { id:"strain", title:"labStrainTitle", checks:3 },
  { id:"stress", title:"labStressTitle", checks:2 },
  { id:"images", title:"labImagesTitle", checks:2, preview: true },
  { id:"open", title:"labOpenTitle", checks:2, preview: true },
  { id:"closed", title:"labClosedTitle", checks:2, preview: true },
  { id:"rules", title:"labRulesTitle", checks:2, preview: true },
  { id:"panels", title:"labPanelsTitle", checks:2, preview: true },
  { id:"frames", title:"labFramesTitle", checks:2, preview: true },
] as const satisfies readonly Room[];
export type ChamberId = typeof ALL_CHAMBERS[number]["id"];
type Chamber = typeof ALL_CHAMBERS[number];
/** The rooms a build has: all of them in preview, only the player build's matter in p1. */
export const chambersFor = (preview: boolean): readonly Chamber[] => ALL_CHAMBERS.filter((c) => preview || !("preview" in c));
export const CHAMBERS = chambersFor(__PHYSICS_PREVIEW__);
/** A room's checks, as locale keys: the check, and its hint. */
export const checksOf = (c: Chamber) => Array.from({ length: c.checks }, (_, i) => ({ key: `labCheck_${c.id}_${i + 1}`, hint: `labCheck_${c.id}_${i + 1}_hint` }));
/** The room's number in the list: 01, 02, … */
export const roomNumber = (i: number) => String(i + 1).padStart(2, "0");
type Translate = (key: string) => string;
type Spec = { tag:"p"|"div"|"hr"|"img"|"span"|"h2"; at:[number,number]; style?:Partial<CSSStyleDeclaration>; text?:string; name?:string; image?:string };

/** A room's geometry, document px: one room per page, with full-height walls so nothing leaves it. */
export const ROOM = {
  /** Where the room starts (clear of the room list). */
  x: 240,
  width: 1000,
  floor: 640, floorThickness: 24,
  wall: 18, height: 640,
} as const;
/** The page's size: the room, its walls and a margin. */
export const roomWidth = () => ROOM.x + ROOM.width + ROOM.wall + 16;
export const roomHeight = () => ROOM.floor + ROOM.floorThickness + 16;

// Under test: bone ink, sage and terracotta, bright on the night. Furniture: dark stone.
const STONE = "rgb(44, 54, 68)";
/** The walls barely show against the night; the floor is the sand's own colour (draft 1: mostly sky). */
const WALL = "rgb(28, 36, 49)";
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
/** Where Jay starts each room: not under test, so it stays whole. */
const approach = () => shelfAt(60,345,215,"approach");

/** A room's specimens, relative to its left edge. */
const specimens = (id:ChamberId,t:Translate):Spec[] => {
  switch(id) {
    case "words": return [
      approach(),
      p(t("labWordsAsh"),130,592,{fontSize:"36px",fontFamily:"Georgia, serif"},"lone-a"),
      p(t("labWordsLantern"),220,592,{fontSize:"36px",fontFamily:"Georgia, serif"},"lone-b"),
      p(t("labWordsConstellation"),360,592,{fontSize:"36px",fontFamily:"Georgia, serif"},"lone-c"),
      // The paragraph on its plinth: rounded stone, kept whole.
      {tag:"div",at:[590,540],style:{width:"390px",height:"100px",backgroundColor:STONE,border:"0",padding:"0",borderRadius:"6px"},name:"plinth"},
      p(t("labWordsParagraph"),602,404,{width:"366px",fontSize:"22px",lineHeight:"1.5",fontFamily:"Georgia, serif"},"paragraph"),
    ];
    case "open": return [
      approach(),frame("PIXEL",290,265,168,126,4,true,"shell"),shelf(),
      label(t("labOpenMouth"),292,410),
      p(t("labTextThrow"),540,380,{fontSize:"19px"},"throw-target"),
    ];
    case "closed": return [
      approach(),frame("PIXEL",290,265,168,126,4,false,"shell"),shelf(),
      label(t("labClosedMouth"),292,410),p(t("labTextThrow"),540,380,{fontSize:"19px"},"throw-target"),
    ];
    case "text": return [
      approach(),
      p("MIXED WIDTHS",330,285,{fontSize:"16px",fontFamily:"Arial"},"small-text"),
      p("Web wizard letters",470,350,{fontSize:"28px",fontFamily:"Georgia"},"medium-text"),
      p("TYPOGRAPHY",200,475,{fontSize:"54px",fontWeight:"700"},"large-text"),
      p("العربية 日本語 café",560,570,{fontSize:"24px"},"shaped-text"),
    ];
    case "hinges": return [
      approach(),
      shelfAt(290,390,600,"hinge-shelf"),
      p("Swing",560,354,{fontSize:"28px",fontFamily:"Georgia"},"swing-a"),
      p("pendulum",720,354,{fontSize:"28px",fontFamily:"Georgia"},"swing-b"),
    ];
    case "letgo": return [
      approach(),
      p("TYPES",80,315,{fontSize:"22px",fontWeight:"700",letterSpacing:"0.04em"},"types"),
      p("White bread, brown bread, rye, sourdough, brioche and bagels all toast differently.",360,480,{width:"420px",fontSize:"19px",lineHeight:"1.5"},"paragraph"),
      shelfAt(340,600,460,"paragraph-shelf"),
    ];
    case "rules": return [
      approach(),
      ...[1,2,4,8].flatMap((h,i)=>[
        label(`${h} px`,335+i*150,390),
        rule(330+i*150,420,120,h,`rule-${h}`),
      ]),
      rule(300,560,460,2,"long-rule"),
    ];
    case "panels": return [
      approach(),solid(330,275,130,95,RUST,"small-panel"),
      solid(515,300,210,150,PAINT,"large-panel"),
      solid(780,375,22,135,INK,"vertical-stroke"),
    ];
    case "frames": return [
      approach(),frame("A, B!",320,260,175,135,4,false,"four-sided-frame"),
      frame("C, D!",620,295,180,155,3,true,"three-sided-frame"),
      p(t("labTextThrow"),540,520),
    ];
    case "images": return [
      approach(),img(320,290,96,72,"light-image"),img(450,275,200,150,"medium-image"),
      img(660,295,270,200,"heavy-image"),
      label("96 × 72",320,370),label("200 × 150",450,433),label("270 × 200",660,503),
    ];
    case "impact": return [
      rule(60,345,195,4,"jump-off"),
      p("Break this landing",325,520,{fontSize:"24px"},"landing-text"),
      rule(300,600,250,2,"landing-rule"),
      solid(615,440,115,100,RUST,"wall"),
    ];
    case "strain": return [
      approach(),
      // Over his 96 kg limit at heading density: about 100,000 px².
      {tag:"h2",text:"STONE",at:[320,440],style:{fontSize:"150px",fontWeight:"800",lineHeight:"1.1",fontFamily:"Georgia, serif",letterSpacing:"0.02em",margin:"0",padding:"0",border:"0"},name:"monument"},
    ];
    case "stress": return [
      approach(),
      ...Array.from({length:7},(_,i)=>p("Pixels words letters fragments",300+(i%2)*85,260+i*55,{fontSize:`${18+(i%3)*3}px`},`stress-${i}`)),
      ...Array.from({length:5},(_,i)=>solid(700+i*45,270+i*65,36,36,RUST,`block-${i}`)),
    ];
  }
};

/** The room's structure is stone the game never breaks, as on real pages: rounded paint. */
const stone = (x: number, y: number, w: number, h: number, name: string, radius: string, colour: string): Spec =>
  ({ tag: "div", at: [x, y], style: { width: `${w}px`, height: `${h}px`, backgroundColor: colour, border: "0", padding: "0", borderRadius: radius }, name });
const structure = (): Spec[] => {
  const { x, width, floor, floorThickness, wall, height } = ROOM;
  return [
    stone(x - wall, floor, width + 2 * wall, floorThickness, "floor", "2px", SAND),
    stone(x - wall, floor - height, wall, height, "wall-left", "9px 9px 0 0", WALL),
    stone(x + width, floor - height, wall, height, "wall-right", "9px 9px 0 0", WALL),
  ];
};

const build = (doc: Document, s: Spec, t: Translate, room: string, dx: number): HTMLElement => {
  const el = doc.createElement(s.tag);
  el.className = s.name === "label" ? "spec-label" : `specimen${s.name === "spawn" ? " spawn" : ""}`;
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

/** Authors one room into `arena`, the part of the page the game reads. Jay starts on its sign, the first paragraph. */
export const renderRoom = (arena: HTMLElement, id: ChamberId, t: Translate) => {
  const doc = arena.ownerDocument;
  arena.append(build(doc, p(t("labSpawn"), 70, 326, {}, "spawn"), t, id, ROOM.x));
  for (const s of specimens(id, t)) arena.append(build(doc, s, t, id, ROOM.x));
  for (const s of structure()) arena.append(build(doc, s, t, "room", 0));
};
