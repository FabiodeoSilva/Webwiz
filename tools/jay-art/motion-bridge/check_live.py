"""Measure the rendered shoe ink against the stage's painted ground line."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("page", type=Path)
parser.add_argument("--chromium", type=Path)
args = parser.parse_args()

# Drive exactly one simulation step per sample. Compare the actual SVG screen
# transform against pixels in the separate floor canvas, without the IK solver.
test = """() => {
 const $=id=>document.getElementById(id);
 const advance=n=>{ for(let i=0;i<n;i++) $('single').click() };
 const result={};
 const panes=Array.from(document.querySelectorAll('#stage .live'));
 const outline=new Map();
 const strikes=[];
 let ahead=false;
 function clearance(host){
  const c=host.parentElement.querySelector('canvas'),box=c.getBoundingClientRect();
  const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  const floor=x=>{
   const i=Math.round((x-box.x)*2);
   let y=Math.round(c.height*.85)-96;
   while(y<c.height&&pixels[4*(c.width*y+i)+1]<140)y++;
   return box.y+(y+1.5)/2;
  };
  return Math.max(...['right','left'].map(side=>{
   const shoe=host.shadowRoot.querySelector('#'+side+'Foot').querySelectorAll('path')[1];
   const d=shoe.getAttribute('d');
   if(!outline.has(d)){
    const len=shoe.getTotalLength();
    outline.set(d,Array.from({length:81},(_,k)=>shoe.getPointAtLength(len*k/80)));
   }
   const m=shoe.getScreenCTM(),r=Number(shoe.getAttribute('stroke-width'))/2*Math.hypot(m.b,m.d);
   return Math.max(...outline.get(d).map(p=>{
    const {x,y}=p.matrixTransform(m);
    return y+r-floor(x);
   }));
  }));
 }
 for(const terrain of ['flat','rolling']){
  $('grade').value=terrain;
  advance(35);
  for(let j=0;j<(terrain==="flat"?130:90);j++){
   advance(1);
   if(terrain==='flat'){
    const root=panes[0].shadowRoot;
    const lead=root.getElementById('rightFoot').getScreenCTM().e>
     root.getElementById('leftFoot').getScreenCTM().e;
    if(j&&lead&&!ahead)strikes.push(j);
    ahead=lead;
   }
   for(const host of panes){
    const name=terrain+' '+host.parentElement.id;
    result[name]=Math.max(result[name]??0,Math.abs(clearance(host)));
   }
  }
 }
 // Reproduce fast rotations on both sides with the fully transformed
 // drawings. Read angles from the screen matrix, including the parent arm.
 const pairs=panes.flatMap(host=>{
  const get=id=>host.shadowRoot.querySelector('#'+id);
  if(!get('rightSockToe').querySelector('[data-sole]'))throw Error('missing rolled toe');
  if(!get('rightHand').querySelector('[data-surface=back]'))throw Error('missing back of hand');
  for(const id of ['lining','coat','rightPanel','leftPanel']){
   for(const leg of ['leftHip','rightHip']){
    if(get(id)&&!(get(id).compareDocumentPosition(get(leg))&Node.DOCUMENT_POSITION_FOLLOWING))
     throw Error(id+' draws over '+leg);
   }
  }
  for(const pivot of ['head','clasp','upperCoat']){
   if(get(pivot)&&!(get(pivot).compareDocumentPosition(get('rightArm'))&Node.DOCUMENT_POSITION_FOLLOWING))
    throw Error('Near sleeve is behind '+pivot);
  }
  const chest=get('upperCoat').querySelector('use');
  if(chest.getAttribute('clip-path')!=='url(#jacketCut)'||!get('jacketCut'))
   throw Error('unclipped upper coat');
  return ['right','left'].map(side=>[get(side+'Foot'),get(side+'Hand').firstElementChild]);
 });
 function angles(){
  return pairs.map(pair=>pair.map(el=>{
   const m=el.getScreenCTM();
   return Math.atan2(m.b,m.a)*180/Math.PI;
  }));
 }
 const turns={};
 function peak(name,count){
  let prev=angles();
  const max=[0,0];
  for(let i=0;i<count;i++){
   advance(1);
   const current=angles();
   current.forEach((pair,k)=>pair.forEach((a,j)=>{
    max[j]=Math.max(max[j],Math.abs((a-prev[k][j]+540)%360-180));
   }));
   prev=current;
  }
  turns[name]=max;
 }
 $('grade').value='flat';
 // A standing profile has a continuous outer side down to the hem.
 // Check the real painted stack at the thigh in still air and a tailwind.
 const windChecks=[];
 const profile=panes[0].shadowRoot;
 for(const force of [0,480]){
  $('wind').value=String(force);
  for(const speed of [0,80,248,420]){
   $('pace').value=String(speed);advance(42);
   const tips=panes.map(host=>host.shadowRoot.getElementById('hatTip'));
   const flutter=tips.map(()=>[]);
   const angles=[];
   let cover=0;
   for(let j=0;j<60;j++){
    advance(1);
    tips.forEach((tip,index)=>{
     const outline=tip.firstElementChild.getAttribute('d');
     const pts=outline.match(/-?[0-9.]+/g).map(Number);
     const [x,y]=index?[208,89]:[207,92];
     if(tip.transform.baseVal.length||pts[0]!==+tip.dataset.x||pts[1]!==+tip.dataset.y||
        pts.at(-4)!==x||pts.at(-3)!==y||tip.lastElementChild.getAttribute('d')!==outline)
      throw Error('Tip disconnected from crown or ink');
     flutter[index].push(pts[11]);
    });
    const m=profile.getElementById('head').getScreenCTM();
    angles.push(Math.atan2(m.b,m.a)*180/Math.PI);
    const p=new DOMPoint(0,16).matrixTransform(profile.getElementById('rightThigh').getScreenCTM());
    const stack=profile.elementsFromPoint(p.x,p.y);
    const a=stack.findIndex(el=>el.closest('#upperCoat'));
    const b=stack.findIndex(el=>el.closest('#rightThigh'));
    if(a>=0&&b>a)cover++;
    for(const host of panes){
     const box=host.shadowRoot.getElementById('rightPanel').getBoundingClientRect();
     if(!(box.width>5&&box.height>5))throw Error('Lost front panel');
    }
   }
   const pitch=Math.max(...angles)-Math.min(...angles);
   if(!speed&&cover<55)throw Error('Exposed standing hip '+force+' '+cover);
   if(speed===80&&pitch>4)throw Error('Walk nod '+pitch);
   const ranges=flutter.map(values=>Math.max(...values)-Math.min(...values));
   if(!force&&speed&&ranges.some(range=>!(range>5)))throw Error('Frozen hat '+speed+' '+ranges);
   windChecks.push({force,speed,cover,pitch,ranges});
  }
 }
 $('pace').value='0';$('wind').value='0';advance(80);
 $('gust').click();advance(54);
 for(const host of panes){
  const root=host.shadowRoot;
  if(root.getElementById('tousle').getAttribute('display')!=='inline'||
     root.getElementById('hat').transform.baseVal.getItem(0).matrix.f>-120)throw Error('Hat did not lift');
 }
 advance(80);
 for(const host of panes){
  const root=host.shadowRoot;
  if(root.getElementById('tousle').getAttribute('display')!=='none'||
    Math.abs(root.getElementById('hat').transform.baseVal.getItem(0).matrix.f)>1)throw Error('Hat did not return');
 }
 $('pace').value='420';
 // Sample the real hit stack wherever a leg and moving hem overlap.
 // Include both directions so mirroring cannot hide a reversed layer.
 const overlaps={},wraps={};
 for(const key of ['ArrowRight','ArrowLeft']){
  const send=type=>$('stage').dispatchEvent(new KeyboardEvent(type,{key}));
  send('keydown');
  $('stage').dispatchEvent(new KeyboardEvent('keydown',{key:'Shift'}));
  $('wind').value=key==='ArrowRight'?'480':'-480';
  advance(22);
  $('gust').click();
  for(let i=0;i<60;i++){
   advance(1);
   for(const host of panes){
    const root=host.shadowRoot;
    for(const side of ['left','right']){
     for(const [part,x,y] of [['Thigh',-19,4],['Thigh',-16,29],['Thigh',0,75],['Shin',0,0],['Shin',0,35]]){
      const segment=root.getElementById(side+part);
      const p=new DOMPoint(x,y).matrixTransform(segment.getScreenCTM());
      const stack=root.elementsFromPoint(p.x,p.y);
      const leg=stack.findIndex(el=>segment.contains(el));
      const layer=stack.findIndex(el=>el.closest('#lining,#coat'));
      const front=stack.findIndex(el=>el.closest('#upperCoat'));
      if(leg>=0&&front>=0&&front<leg){
       if(part==='Shin')throw Error('Waist overlaps shin '+host.parentElement.id+' '+side+' '+i);
       if(y===4){
        const view=host.parentElement.id;
        wraps[view]=(wraps[view]||0)+1;
       }
      }
      if(leg<0||layer<0)continue;
      const sample=key+' '+host.parentElement.id+' '+side;
      if(layer<leg)throw Error('Hem covers '+part+' at '+sample+' step '+i);
      overlaps[sample]=(overlaps[sample]||0)+1;
     }
    }
   }
  }
  send('keyup');
  $('stage').dispatchEvent(new KeyboardEvent('keyup',{key:'Shift'}));
 }
 $('wind').value='-70';
 $('pace').value='80';advance(30);
 for(const speed of [80,248,420]){
  $('pace').value=String(speed);advance(35);peak(speed,60);
 }
 $('pace').value='0';advance(60);
 if(!$('jumpSource').hidden){
  $('hop').click();advance(1);
  if(!$('readout').textContent.startsWith('RECORDED'))throw Error('Expected recorded jump');
  peak('recorded',148);
  $('jumpSource').value='game';
 }
 $('hop').click();peak('jump',55);
 $('hit').click();peak('kick',22);
 $('duck').click();peak('crouch',18);
 $('pace').value='80';peak('low walk',60);
 if(strikes.length<2||strikes.slice(1).some((j,i)=>Math.abs(j-strikes[i]-55)>2))
  throw Error('Unexpected 60 Hz walking cycle '+strikes);
 return {result,turns,overlaps,wraps,strikes,windChecks};
}"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=str(args.chromium.resolve()) if args.chromium else None)
    page = browser.new_page(viewport={"width": 1440, "height": 920})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(args.page.resolve().as_uri() + "#clips")
    page.evaluate("() => { document.querySelector('#stageButton').click(); document.querySelector('#freeze').click() }")
    measured = page.evaluate(test)
    print("Wind tests",measured["windChecks"],flush=True)
    print("Walking stride crossings",measured["strikes"])
    print("Hem overlap samples",measured["overlaps"],flush=True)
    print("Waist overlap",measured["wraps"],flush=True)
    assert len(measured["wraps"])==2
    assert len(measured["overlaps"]) == 8, measured["overlaps"]
    bounds = measured["result"]
    turns = measured["turns"]
    page.select_option("#wardrobe", "Game")
    page.click("#single")
    assert page.locator("#actor canvas").is_visible()
    if page.locator("#jumpClips").is_visible():
        page.click("#jumpClips")
        page.wait_for_selector("#stage", state="hidden")
        assert page.input_value("#search") == "jump"
        assert "jump" in page.inner_text("#title").lower()
        assert page.get_attribute("#compare", "aria-pressed") == "false"
        if page.locator("#styleOption").is_visible():
            assert not page.is_checked("#stylizeJump")
            page.check("#stylizeJump")
            page.uncheck("#stylizeJump")
        page.click("#stageButton")
        page.locator("#stage form button[value=clips]").click()
        assert page.locator("#stage").is_hidden()
    browser.close()
print("Peak absolute walking support error (CSS px)", bounds)
assert len(bounds) == 4 and all(v is not None and v <= 1 for v in bounds.values()), bounds
print("Peak foot and hand changes (degrees per 60 Hz step)", turns)
for action, (foot, hand) in turns.items():
    assert hand < 16 and foot < (16 if action.isdigit() else 28), (action, foot, hand)
assert not errors, errors
