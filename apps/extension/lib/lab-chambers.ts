// The physics lab's hall (playtest builds only): eleven rooms side by side in one long
// hall. Each room is contained (a floor, a ceiling, walls with a doorway and a sill),
// and the hall is continuous: Jay walks from one room into the next. Everything here is
// authored DOM that the normal adapter reads like an article's paint and glyphs; nothing
// runs physics, creates bespoke colliders or scripts a fracture.
export const CHAMBERS = [
  { id:"open", title:"labOpenTitle", instruction:"labOpenInstruction" },
  { id:"closed", title:"labClosedTitle", instruction:"labClosedInstruction" },
  { id:"text", title:"labTextTitle", instruction:"labTextInstruction" },
  { id:"hinges", title:"labHingesTitle", instruction:"labHingesInstruction" },
  { id:"letgo", title:"labLetGoTitle", instruction:"labLetGoInstruction" },
  { id:"rules", title:"labRulesTitle", instruction:"labRulesInstruction" },
  { id:"panels", title:"labPanelsTitle", instruction:"labPanelsInstruction" },
  { id:"frames", title:"labFramesTitle", instruction:"labFramesInstruction" },
  { id:"images", title:"labImagesTitle", instruction:"labImagesInstruction" },
  { id:"impact", title:"labImpactTitle", instruction:"labImpactInstruction" },
  { id:"stress", title:"labStressTitle", instruction:"labStressInstruction" },
] as const;
export type ChamberId = typeof CHAMBERS[number]["id"];
type Translate = (key: string) => string;
type Spec = { tag:"p"|"div"|"hr"|"img"|"span"; at:[number,number]; style?:Partial<CSSStyleDeclaration>; text?:string; name?:string; image?:string };

/** The hall's geometry, document px within the arena. */
export const HALL = {
  /** Where the first room starts (clear of the lab's rail). */
  x: 320,
  roomWidth: 1000,
  ceiling: 56, ceilingThickness: 20,
  floor: 800, floorThickness: 28,
  wall: 24,
  /** How tall a doorway is: room for Jay (220 px) and a hop. */
  door: 300,
  sill: 18,
} as const;
export const hallWidth = () => HALL.x + CHAMBERS.length * HALL.roomWidth + 64;
export const hallHeight = () => HALL.floor + HALL.floorThickness + 24;
export const roomX = (i: number) => HALL.x + i * HALL.roomWidth;
/** The room that holds this document x, or the nearest one. */
export const roomAt = (x: number): ChamberId => CHAMBERS[Math.max(0, Math.min(CHAMBERS.length - 1, Math.floor((x - HALL.x) / HALL.roomWidth)))]!.id;

const STRUCTURE = "rgb(51, 65, 58)";
const INK = "rgb(49, 82, 63)";
const PAINT = "rgb(104, 148, 113)";
const RUST = "rgb(186, 100, 61)";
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
const shelf = () => solid(45,670,850,14,PAINT,"shelf");
/** A shelf that isn't under test: rounded paint, which the game keeps whole. */
const shelfAt = (x:number,y:number,w:number,name:string):Spec =>
  ({tag:"div",at:[x,y],style:{width:`${w}px`,height:"14px",backgroundColor:PAINT,border:"0",padding:"0",borderRadius:"3px"},name});
/** Where Jay starts each room: not under test, so it stays whole. */
const approach = () => shelfAt(60,425,215,"approach");

/** A room's specimens, relative to its left edge. */
const specimens = (id:ChamberId,t:Translate):Spec[] => {
  switch(id) {
    case "open": return [
      approach(),frame("PIXEL",290,345,168,126,4,true,"shell"),shelf(),
      label(t("labOpenMouth"),292,490),
      p(t("labTextThrow"),540,460,{fontSize:"19px"},"throw-target"),
    ];
    case "closed": return [
      approach(),frame("PIXEL",290,345,168,126,4,false,"shell"),shelf(),
      label(t("labClosedMouth"),292,490),p(t("labTextThrow"),540,460,{fontSize:"19px"},"throw-target"),
    ];
    case "text": return [
      approach(),
      p("MIXED WIDTHS",330,365,{fontSize:"16px",fontFamily:"Arial"},"small-text"),
      p("Web wizard letters",470,430,{fontSize:"28px",fontFamily:"Georgia"},"medium-text"),
      p("TYPOGRAPHY",200,555,{fontSize:"54px",fontWeight:"700"},"large-text"),
      p("العربية 日本語 café",560,650,{fontSize:"24px"},"shaped-text"),
    ];
    case "hinges": return [
      approach(),
      shelfAt(290,470,600,"hinge-shelf"),
      p("Swing",560,434,{fontSize:"28px",fontFamily:"Georgia"},"swing-a"),
      p("pendulum",720,434,{fontSize:"28px",fontFamily:"Georgia"},"swing-b"),
    ];
    case "letgo": return [
      approach(),
      p("TYPES",80,395,{fontSize:"22px",fontWeight:"700",letterSpacing:"0.04em"},"types"),
      p("White bread, brown bread, rye, sourdough, brioche and bagels all toast differently.",360,560,{width:"420px",fontSize:"19px",lineHeight:"1.5"},"paragraph"),
      shelfAt(340,680,460,"paragraph-shelf"),
    ];
    case "rules": return [
      approach(),
      ...[1,2,4,8].flatMap((h,i)=>[
        label(`${h} px`,335+i*150,470),
        rule(330+i*150,500,120,h,`rule-${h}`),
      ]),
      rule(300,640,460,2,"long-rule"),
    ];
    case "panels": return [
      approach(),solid(330,355,130,95,RUST,"small-panel"),
      solid(515,380,210,150,PAINT,"large-panel"),
      solid(780,455,22,135,INK,"vertical-stroke"),
    ];
    case "frames": return [
      approach(),frame("A, B!",320,340,175,135,4,false,"four-sided-frame"),
      frame("C, D!",620,375,180,155,3,true,"three-sided-frame"),
      p(t("labTextThrow"),540,600),
    ];
    case "images": return [
      approach(),img(320,370,96,72,"light-image"),img(450,355,200,150,"medium-image"),
      img(690,375,270,200,"heavy-image"),
      label("96 × 72",320,450),label("200 × 150",450,513),label("270 × 200",690,583),
    ];
    case "impact": return [
      rule(60,425,195,4,"jump-off"),
      p("Break this landing",325,640,{fontSize:"24px"},"landing-text"),
      rule(300,740,250,2,"landing-rule"),
      solid(615,520,115,100,RUST,"wall"),
    ];
    case "stress": return [
      approach(),
      ...Array.from({length:7},(_,i)=>p("Pixels words letters fragments",300+(i%2)*85,340+i*55,{fontSize:`${18+(i%3)*3}px`},`stress-${i}`)),
      ...Array.from({length:5},(_,i)=>solid(700+i*45,350+i*65,36,36,RUST,`block-${i}`)),
    ];
  }
};

/** The hall's own structure: ceiling, floor, the walls between rooms with their doorways and sills. */
/** The hall's structure is paint the game never breaks, as on real pages: rounded corners. */
const wallPiece = (x: number, y: number, w: number, h: number, name: string): Spec =>
  ({ tag: "div", at: [x, y], style: { width: `${w}px`, height: `${h}px`, backgroundColor: STRUCTURE, border: "0", padding: "0", borderRadius: "3px" }, name });
const structure = (): Spec[] => {
  const { x, roomWidth, ceiling, ceilingThickness, floor, floorThickness, wall, door, sill } = HALL;
  const n = CHAMBERS.length, end = x + n * roomWidth;
  const out: Spec[] = [
    wallPiece(x - wall, ceiling, end - x + 2 * wall, ceilingThickness, "ceiling"),
    wallPiece(x - wall, floor, end - x + 2 * wall, floorThickness, "floor"),
    wallPiece(x - wall, ceiling, wall, floor - ceiling, "wall-0"),
    wallPiece(end, ceiling, wall, floor - ceiling, `wall-${n}`),
  ];
  for (let i = 1; i < n; i++) {
    const wx = x + i * roomWidth - wall / 2;
    out.push(wallPiece(wx, ceiling, wall, floor - door - ceiling, `wall-${i}`));
    out.push(wallPiece(wx - 6, floor - sill, wall + 12, sill, `sill-${i}`));
  }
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
  arena.append(build(doc, p(t("labSpawn"), 65, 328, {}, "spawn"), t, start, roomX(first)));
  for (const [i, c] of CHAMBERS.entries())
    for (const s of specimens(c.id, t)) arena.append(build(doc, s, t, c.id, roomX(i)));
  for (const s of structure()) arena.append(build(doc, s, t, "hall", 0));
  if (!decor) return;
  for (const [i, c] of CHAMBERS.entries()) {
    const bay = doc.createElement("section");
    bay.className = `bay${c.id === start ? " start" : ""}`;
    bay.dataset.room = c.id;
    bay.style.left = `${roomX(i)}px`;
    bay.style.top = `${HALL.ceiling + HALL.ceilingThickness}px`;
    bay.style.width = `${HALL.roomWidth}px`;
    bay.style.height = `${HALL.floor - HALL.ceiling - HALL.ceilingThickness}px`;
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
