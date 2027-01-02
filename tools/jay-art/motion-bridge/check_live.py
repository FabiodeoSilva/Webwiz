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
  for(let j=0;j<90;j++){
   advance(1);
   for(const host of panes){
    const name=terrain+' '+host.parentElement.id;
    result[name]=Math.max(result[name]??0,Math.abs(clearance(host)));
   }
  }
 }
 return result;
}"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=str(args.chromium.resolve()) if args.chromium else None)
    page = browser.new_page(viewport={"width": 1440, "height": 920})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(args.page.resolve().as_uri() + "#clips")
    page.evaluate("() => { document.querySelector('#stageButton').click(); document.querySelector('#freeze').click() }")
    bounds = page.evaluate(test)
    page.select_option("#wardrobe", "Game")
    page.click("#single")
    assert page.locator("#actor canvas").is_visible()
    browser.close()
print("Peak absolute walking support error (CSS px)", bounds)
assert len(bounds) == 4 and all(v is not None and v <= 1 for v in bounds.values()), bounds
assert not errors, errors
