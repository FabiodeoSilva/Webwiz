// Playtest-only, data-authored HTML specimens. Nothing here runs physics,
// creates bespoke colliders or scripts a fracture; the normal adapter reads
// these elements just as it reads the paint and glyphs on an article.
export const CHAMBERS = [
  { id:"open", title:"labOpenTitle", instruction:"labOpenInstruction" },
  { id:"closed", title:"labClosedTitle", instruction:"labClosedInstruction" },
  { id:"text", title:"labTextTitle", instruction:"labTextInstruction" },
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
  ({tag:"hr",at:[x,y],style:{width:`${w}px`,height:`${h}px`,backgroundColor:INK,border:"0",padding:"0"},...(name?{name}:{})});
const frame = (text:string,x:number,y:number,w:number,h:number,thickness:number,open:boolean,name?:string):Spec =>
  p(text,x,y,{width:`${w}px`,height:`${h}px`,padding:"16px",border:`${thickness}px solid ${INK}`,...(open?{borderTop:"0"}:{}),backgroundColor:"transparent",fontSize:"18px",textAlign:"center"},name);
const label = (text:string,x:number,y:number):Spec => ({tag:"span",text,at:[x,y],name:"label"});
const img = (x:number,y:number,w:number,h:number,name:string):Spec =>
  ({tag:"img",at:[x,y],style:{width:`${w}px`,height:`${h}px`,objectFit:"fill",border:"0",padding:"0"},image:LAB_IMAGE_SRC,name});
const approach = () => solid(60,325,215,12,PAINT,"approach");
const floor = () => solid(45,570,850,14,PAINT,"floor");

const specimens = (id:ChamberId,t:Translate):Spec[] => {
  switch(id) {
    case "open": return [
      approach(),frame("PIXEL",290,245,168,126,4,true,"shell"),floor(),
      label(t("labOpenMouth"),292,390),
      p(t("labTextThrow"),520,360,{fontSize:"19px"},"throw-target"),
    ];
    case "closed": return [
      approach(),frame("PIXEL",290,245,168,126,4,false,"shell"),floor(),
      label(t("labClosedMouth"),292,390),p(t("labTextThrow"),520,360,{fontSize:"19px"},"throw-target"),
    ];
    case "text": return [
      p("MIXED WIDTHS",195,255,{fontSize:"16px",fontFamily:"Arial"},"small-text"),
      p("Web wizard letters",340,320,{fontSize:"28px",fontFamily:"Georgia"},"medium-text"),
      p("TYPOGRAPHY",180,445,{fontSize:"54px",fontWeight:"700"},"large-text"),
      p("العربية 日本語 café",505,540,{fontSize:"24px"},"shaped-text"),
      floor(),
    ];
    case "rules": return [
      ...[1,2,4,8].flatMap((h,i)=>[
        label(`${h} px`,155+i*165,270),
        rule(150+i*165,300,140,h,`rule-${h}`),
      ]),
      rule(260,425,420,2,"long-rule"),floor(),
    ];
    case "panels": return [
      approach(),solid(290,255,130,95,RUST,"small-panel"),
      solid(475,280,210,150,PAINT,"large-panel"),
      solid(730,355,22,135,INK,"vertical-stroke"),floor(),
    ];
    case "frames": return [
      approach(),frame("A, B!",290,240,175,135,4,false,"four-sided-frame"),
      frame("C, D!",600,275,180,155,3,true,"three-sided-frame"),
      p(t("labTextThrow"),515,480),floor(),
    ];
    case "images": return [
      img(205,270,96,72,"light-image"),img(360,255,220,165,"medium-image"),
      img(635,275,350,260,"heavy-image"),
      label("96 × 72",205,345),label("220 × 165",360,425),label("350 × 260",635,540),floor(),
    ];
    case "impact": return [
      rule(60,325,195,4,"jump-off"),
      p("Break this landing",325,520,{fontSize:"24px"},"landing-text"),
      rule(300,650,250,2,"landing-rule"),
      solid(595,410,115,100,RUST,"wall"),solid(45,730,850,10,PAINT,"floor"),
    ];
    case "stress": return [
      ...Array.from({length:8},(_,i)=>p("Pixels words letters fragments",205+(i%2)*85,255+i*55,{fontSize:`${18+(i%3)*3}px`},`stress-${i}`)),
      ...Array.from({length:5},(_,i)=>solid(650+i*45,255+i*65,36,36,RUST,`block-${i}`)),
      solid(45,760,850,12,PAINT,"floor"),
    ];
  }
};

export const renderChamber = (arena:HTMLElement,id:ChamberId,t:Translate) => {
  const doc=arena.ownerDocument;
  // No game is running yet. The fixture is authored DOM, not modified page
  // material: after this the same closed-shadow layers do all game draws.
  const all = [p(t("labSpawn"),65,228,{},"spawn"),...specimens(id,t)];
  for(const s of all) {
    const el=doc.createElement(s.tag);
    el.className=s.name==="label"?"spec-label":`specimen${s.name==="spawn"?" spawn":""}`;
    el.style.left=`${s.at[0]}px`;
    el.style.top=`${s.at[1]}px`;
    if(s.style) Object.assign(el.style,s.style);
    if(s.name) el.dataset.specimen=s.name;
    if(s.text) el.textContent=s.text;
    if(s.image && el instanceof HTMLImageElement) {
      el.referrerPolicy="no-referrer";
      el.alt=t("labImageAlt");
      el.src=s.image;
    }
    arena.append(el);
  }
};
