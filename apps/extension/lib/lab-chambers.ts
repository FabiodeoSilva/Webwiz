// The physics lab's hall (every playtest build; p1 shows only its own rooms): rooms side by side on one floor,
// split by low rounded walls that keep each room's debris in and that Jay hops over, so
// the hall is one continuous walk. Everything here is authored DOM that the normal
// adapter reads like an article's paint and glyphs; nothing runs physics, creates
// bespoke colliders or scripts a fracture. What a room tests is drawn in saturated
// colour and can break; its furniture is pale stone, rounded paint the game keeps whole.
/** Every room; `preview` marks those whose matter is still preview-only (docs/plans/physics.md). */
export const ALL_CHAMBERS = [
  { id:"open", title:"labOpenTitle", tryKey:"labOpenTry", expectKey:"labOpenExpect", preview: true },
  { id:"closed", title:"labClosedTitle", tryKey:"labClosedTry", expectKey:"labClosedExpect", preview: true },
  { id:"text", title:"labTextTitle", tryKey:"labTextTry", expectKey:"labTextExpect" },
  { id:"hinges", title:"labHingesTitle", tryKey:"labHingesTry", expectKey:"labHingesExpect" },
  { id:"letgo", title:"labLetGoTitle", tryKey:"labLetGoTry", expectKey:"labLetGoExpect" },
  { id:"rules", title:"labRulesTitle", tryKey:"labRulesTry", expectKey:"labRulesExpect", preview: true },
  { id:"panels", title:"labPanelsTitle", tryKey:"labPanelsTry", expectKey:"labPanelsExpect", preview: true },
  { id:"frames", title:"labFramesTitle", tryKey:"labFramesTry", expectKey:"labFramesExpect", preview: true },
  { id:"images", title:"labImagesTitle", tryKey:"labImagesTry", expectKey:"labImagesExpect", preview: true },
  { id:"impact", title:"labImpactTitle", tryKey:"labImpactTry", expectKey:"labImpactExpect" },
  { id:"stress", title:"labStressTitle", tryKey:"labStressTry", expectKey:"labStressExpect" },
  { id:"strain", title:"labStrainTitle", tryKey:"labStrainTry", expectKey:"labStrainExpect" },
] as const;
export type ChamberId = typeof ALL_CHAMBERS[number]["id"];
type Chamber = typeof ALL_CHAMBERS[number];
/** The rooms a build has: all of them in preview, only the player build's matter in p1. */
export const chambersFor = (preview: boolean): readonly Chamber[] => ALL_CHAMBERS.filter((c) => preview || !("preview" in c));
export const CHAMBERS = chambersFor(__PHYSICS_PREVIEW__);
type Translate = (key: string) => string;
type Spec = { tag:"p"|"div"|"hr"|"img"|"span"|"h2"; at:[number,number]; style?:Partial<CSSStyleDeclaration>; text?:string; name?:string; image?:string };

/** The hall's geometry, document px within the arena. */
export const HALL = {
  /** Where the first room starts (clear of the lab's rail). */
  x: 296,
  roomWidth: 960,
  floor: 640, floorThickness: 24,
  /** The low wall between rooms: keeps rolling debris in, and Jay hops it. */
  wall: 18, wallHeight: 52,
  /** The hall's two ends are full height, so nothing leaves it. */
  endHeight: 640,
} as const;
export const hallWidth = () => HALL.x + CHAMBERS.length * HALL.roomWidth + 64;
export const hallHeight = () => HALL.floor + HALL.floorThickness + 16;
export const roomX = (i: number) => HALL.x + i * HALL.roomWidth;
/** The room that holds this document x, or the nearest one. */
export const roomAt = (x: number): ChamberId => CHAMBERS[Math.max(0, Math.min(CHAMBERS.length - 1, Math.floor((x - HALL.x) / HALL.roomWidth)))]!.id;

// Under test: ink, sage and terracotta. Furniture: stone.
const STONE = "rgb(214, 207, 192)";
const STRUCTURE = "rgb(201, 192, 175)";
const INK = "rgb(42, 47, 69)";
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

/** The hall's own structure: ceiling, floor, the walls between rooms with their doorways and sills. */
/** The hall's structure is stone the game never breaks, as on real pages: rounded paint. */
const stone = (x: number, y: number, w: number, h: number, name: string, radius: string): Spec =>
  ({ tag: "div", at: [x, y], style: { width: `${w}px`, height: `${h}px`, backgroundColor: STRUCTURE, border: "0", padding: "0", borderRadius: radius }, name });
const structure = (): Spec[] => {
  const { x, roomWidth, floor, floorThickness, wall, wallHeight, endHeight } = HALL;
  const n = CHAMBERS.length, end = x + n * roomWidth;
  const out: Spec[] = [
    stone(x - wall, floor, end - x + 2 * wall, floorThickness, "floor", "6px"),
    stone(x - wall, floor - endHeight, wall, endHeight, "wall-0", "9px 9px 0 0"),
    stone(end, floor - endHeight, wall, endHeight, `wall-${n}`, "9px 9px 0 0"),
  ];
  for (let i = 1; i < n; i++) out.push(stone(x + i * roomWidth - wall / 2, floor - wallHeight, wall, wallHeight, `wall-${i}`, "9px 9px 0 0"));
  return out;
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

/**
 * Authors the hall into `arena` (read by the game) and the rooms' backdrops and names
 * into `decor` (outside the game's content root: drawn, never played). Jay starts in
 * `start`: its sign is the first paragraph, where the game places him.
 */
export const renderHall = (arena: HTMLElement, decor: HTMLElement | null, start: ChamberId, t: Translate) => {
  const doc = arena.ownerDocument;
  const first = CHAMBERS.findIndex((c) => c.id === start);
  arena.append(build(doc, p(t("labSpawn"), 70, 326, {}, "spawn"), t, start, roomX(first)));
  for (const [i, c] of CHAMBERS.entries())
    for (const s of specimens(c.id, t)) arena.append(build(doc, s, t, c.id, roomX(i)));
  for (const s of structure()) arena.append(build(doc, s, t, "hall", 0));
  if (!decor) return;
  for (const [i, c] of CHAMBERS.entries()) {
    const bay = doc.createElement("section");
    bay.className = `bay${c.id === start ? " start" : ""}`;
    bay.dataset.room = c.id;
    bay.style.left = `${roomX(i) + 10}px`;
    bay.style.top = "16px";
    bay.style.width = `${HALL.roomWidth - 20}px`;
    bay.style.height = `${HALL.floor - 16}px`;
    const num = doc.createElement("span");
    num.className = "bay-num";
    num.textContent = String(i + 1).padStart(2, "0");
    const name = doc.createElement("span");
    name.className = "bay-name";
    name.textContent = t(c.title);
    bay.append(num, name);
    decor.append(bay);
  }
};
