"""Run on a built HTML page with Playwright and Chromium installed."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description="Inspect every Jay SVG frame in the local motion library.")
parser.add_argument("page", type=Path)
parser.add_argument("--chromium", type=Path)
parser.add_argument("--outfit", choices=["Coat", "Shirt", "legacy"], default="Coat")
parser.add_argument("--view", choices=["Profile", "Quarter", "Rear", "Front", "Back"], default="Profile")
args = parser.parse_args()
errors = []
count = 0
locked = 0

# Use browser path bounds, independent of the rig's analytic sole sampler.
# Legacy paths are in stage coordinates. Contours paths are foot-local.
sample = """i => {
  document.querySelectorAll('#clips button')[i].click();
  const $ = id => document.getElementById(id);
  const track = $('track'), view = $('target').viewBox.baseVal;
  const legacy = $('outfit').value==='legacy';
  const findShoe = id => $('costumes').querySelector('#'+id+'Foot').querySelectorAll('path')[1];
  const shoes = legacy ? {near: $('shoe-base-near'), far: $('shoe-base-far')} :
      {near: findShoe('right'), far: findShoe('left')};
  const cache = new Map();
  function outline(path){
    const d=path.getAttribute('d');
    if(!cache.has(d)){
      const len=path.getTotalLength();
      cache.set(d,Array.from({length:193},(_,i)=>path.getPointAtLength(i*len/192)));
    }
    return cache.get(d);
  }
  const checkSeam = ['Walking','Standard run','Jump'].includes($('title').textContent) &&
    $('meta').textContent.startsWith('Male Locomotion Pack');
  if(checkSeam && !$('travel').checked)$('travel').click();
  if(!checkSeam && $('travel').checked)$('travel').click();
  const previous = {};
  const result = {frames: 0, contacts: 0, issues: []};
  for (let j=0; j<=Number(track.max); j++){
    track.value = j;
    track.dispatchEvent(new Event('input'));
    const b = $(legacy?'jay':'costumes').getBBox();
    const pad = Math.min(b.x-view.x, b.y-view.y,
        view.x+view.width-b.x-b.width, view.y+view.height-b.y-b.height);
    const check = (condition, message) => {
      if (!condition) result.issues.push([$('title').textContent, j+1, message]);
    };
    check(b.width>0 && b.height>0 && pad>=0, 'empty or cropped');
    if(legacy)check(b.y+b.height <= 1167, 'below floor');
    for (const [side,shoe] of Object.entries(shoes)){
      const bounds=shoe.getBBox();
      let bottom=bounds.y+bounds.height;
      if(!legacy){
        const m=$('target').getScreenCTM().inverse().multiply(shoe.getScreenCTM());
        const pen=Number(shoe.getAttribute('stroke-width'))/2;
        bottom=Math.max(...outline(shoe).map(p=>m.b*p.x+m.d*p.y))+m.f+pen*Math.hypot(m.b,m.d);
        check(bottom<=1166.1,side+' shoe below floor');
      }
      if (!$('mode').textContent.includes(side)) { delete previous[side]; continue; }
      if(checkSeam){
        // Check consecutive displayed contacts even if the solver assigned
        // a new lock ID. That catches the old last-frame anchor jump.
        // Legacy paths include the sock shaft. Its bounding box changes
        // as the calf bends, so compare the actual flat sole controls.
        let x;
        if(legacy){
          const values=shoe.getAttribute('d').match(/-?[0-9.]+/g).map(Number);
          const flat=values.filter((_,j)=>j%2===0&&Math.abs(values[j+1]-bottom)<.02);
          x=Math.max(...flat);
        }else x=$('target').getScreenCTM().inverse().multiply(shoe.getScreenCTM()).e;
        check(Number.isFinite(x),side+' missing contact');
        if(side in previous)check(Math.abs(x-previous[side])<.1,side+' slipped');
        previous[side]=x;
      }
      check(Math.abs(bottom-1166)<=(legacy?1:.1), side+' lock off floor');
      result.contacts++;
    }
    result.frames++;
  }
  return result;
}"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=str(args.chromium.resolve()) if args.chromium else None)
    page = browser.new_page(viewport={"width": 1440, "height": 930})
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(args.page.resolve().as_uri()+'#clips')
    page.evaluate("()=>{if(document.querySelector('#play').textContent==='Pause') document.querySelector('#play').click()}")
    page.select_option("#angle", args.view)
    page.select_option("#outfit", args.outfit)
    page.click("#costume")
    clips = page.locator("#clips button").count()
    for i in range(clips):
        result = page.evaluate(sample, i)
        errors.extend(result["issues"])
        count += result["frames"]
        locked += result["contacts"]
    browser.close()
print({"clips": clips, "frames": count, "locked_feet": locked, "issues": len(errors)})
if errors or not count:
    raise SystemExit(str(errors[:10]) if errors else "No frames")
