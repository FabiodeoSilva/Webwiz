"""Run on a built HTML page with Playwright and Chromium installed."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description="Inspect every Jay SVG frame in the local motion library.")
parser.add_argument("page", type=Path)
parser.add_argument("--chromium", type=Path)
args = parser.parse_args()
errors = []
count = 0
locked = 0

# Use browser path bounds, independent of the rig's analytic sole sampler.
# getBBox excludes stroke width. This measures the fill, including curved toes.
sample = """i => {
  document.querySelectorAll('#clips button')[i].click();
  const $ = id => document.getElementById(id);
  const track = $('track'), view = $('target').viewBox.baseVal;
  const shoes = {near: $('shoe-base-near'), far: $('shoe-base-far')};
  const result = {frames: 0, contacts: 0, issues: []};
  for (let j=0; j<=Number(track.max); j++){
    track.value = j;
    track.dispatchEvent(new Event('input'));
    const b = $('jay').getBBox();
    const pad = Math.min(b.x-view.x, b.y-view.y,
        view.x+view.width-b.x-b.width, view.y+view.height-b.y-b.height);
    const check = (condition, message) => {
      if (!condition) result.issues.push([$('title').textContent, j+1, message]);
    };
    check(b.width>0 && b.height>0 && pad>=0, 'empty or cropped');
    check(b.y+b.height <= 1167, 'below floor');
    for (const [side,shoe] of Object.entries(shoes)){
      if (!$('mode').textContent.includes(side)) continue;
      const bounds = shoe.getBBox();
      check(Math.abs(bounds.y+bounds.height-1166)<=1, side+' lock above floor');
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
    page.goto(args.page.resolve().as_uri())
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
