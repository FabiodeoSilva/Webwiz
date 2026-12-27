// Admission (P2 A1): what a grab or an arrival may take, its source claimed (L1) and its
// snapshot (ADR-008), then the room's grant (ADR-011) and the grant's publication.
import { anchorAt, elementOf, liftableAt, liftableAtAnchor, wikiPath, textStyleOf, type GrabTarget, type Reading, type TextStyle } from "@webwiz/adapters";
import { ABILITIES, EDITION_NAMESPACES, type GrabGranularity } from "@webwiz/content";
import { isImageSrc, savedSource, type GrabGranted, type Item, type ObjectId, type PropSnapshot, type SavedSource } from "@webwiz/protocol";
import { createPropView, isImageUrl, setPageLook, type PageBox } from "@webwiz/render";
import { claimGrab, matterKey } from "../ledger";
import { publishMatter } from "../matter-publication";
import { captureGrabSource } from "../source";
import { imageLiftable, imageMassKg, liftable } from "../image-weight";
import { LOCAL_OBJECT_PREFIX, grainOf, itemLook, type Prop, type PropsOptions, fileNameOf, clip, itemId, sameThing, TOO_HEAVY, type Host } from "./host";
import { pendingOf, sourcesOf } from "./transactions";

export const installAdmission = (host: Host, o: PropsOptions): void => {
  host.sourceOf = (target: GrabTarget): SavedSource | null => {
    const r = host.read();
    const found = r.table.resolve(target.anchor.block);
    const block = found.index === null ? undefined : r.blocks[found.index];
    return block && o.page ? savedSource(o.page, target.anchor, block, r.table) : null;
  };

  host.lookOfPage = () => {
    const p = o.root.querySelector("p") ?? o.root;
    const a = o.root.querySelector("p a[href]") ?? p;
    const cs = o.win.getComputedStyle(p);
    host.pageLookNow = { font: cs.fontFamily, text: cs.color, link: o.win.getComputedStyle(a).color, emPx: parseFloat(cs.fontSize) || 16 };
    setPageLook(o.layer, host.pageLookNow);
  };

  /** The snapshot of a grab target (ADR-008): its kind, text and size, never its HTML. */
  host.snapshotOf = (t: GrabTarget, r: Reading = host.read()): PropSnapshot | null => {
    const w = t.box.w / host.emPx;
    const h = t.box.h / host.emPx;
    if (!(w > 0 && h > 0)) return null;
    switch (t.kind) {
      case "image": {
        const src = (t.el as HTMLImageElement).currentSrc || (t.el as HTMLImageElement).src;
        const file = isImageUrl(src) ? fileNameOf(src) : undefined;
        if (!file) return null;
        // Its picture goes along (ADR-024, decision 5): another page draws the image, not its name.
        const el = t.el as HTMLImageElement;
        const img = isImageSrc(src) && el.naturalWidth >= 1 && el.naturalHeight >= 1 && el.naturalWidth <= 100_000 && el.naturalHeight <= 100_000
          ? { img: { src, w: el.naturalWidth, h: el.naturalHeight } }
          : {};
        return { kind: "image", imageFile: file, role: "body", ...img, w, h };
      }
      case "heading":
        return { kind: "heading", text: clip(t.text ?? ""), role: t.el.localName === "h2" ? "h2" : "h3", ...host.styleOf(t.el), w, h };
      case "link": {
        const href = wikiPath(t.el, new URL(o.win.location.href), EDITION_NAMESPACES);
        return { kind: "link", text: clip(t.text ?? ""), role: "link", ...(href !== null ? { href } : {}), ...host.styleOf(t.el), w, h };
      }
      case "word": {
        const at = elementOf(r, t.anchor); // the element the word's text is in (a bold run, say)
        return { kind: "word", text: clip(t.text ?? ""), role: "body", ...(at ? host.styleOf(at) : {}), w, h };
      }
    }
  };

  /** A text prop's look, sampled from its source (ADR-023, decision 6); none when it can't be kept safely. */
  host.styleOf = (el: Element): { style?: TextStyle } => {
    const style = textStyleOf(o.win.getComputedStyle(el));
    return style ? { style } : {};
  };


  /** A resting prop of ours under a point, to grab again. */
  host.restingAt = (x: number, y: number): Prop | undefined => {
    if (!host.physics) return undefined;
    // Candidates from the broadphase (P2 A3), 2 px around the point, in body order; then the exact test.
    const near = new Set(host.geometry.bodiesIn({ x: x - 2, y: y - 2, w: 4, h: 4 }));
    for (const p of host.props.values()) {
      if (p.body === null || !near.has(p.body) || p.gloved) continue; // in the lab's glove: not his to take
      if (p.phase !== "resting" && !(p.phase === "flying" && host.physics.fixtureBody(p.body))) continue;
      const s = host.physics.prop(p.body);
      if (p.phase === "flying" && Math.hypot(s.vx,s.vy) > 180) continue;
      const fixture = host.physics.fixtureAt(p.body,x,y,2);
      if (fixture ?? (Math.abs(x - s.x) <= s.w / 2 + 2 && Math.abs(y - s.y) <= s.h / 2 + 2)) return p;
    }
    return undefined;
  };

  // A deliberate but refused heavy-image target consumes the action rather
  // than falling through to an unrelated word under E's fallback probes.

  host.heavy = (box: { w: number; h: number }) => __PHYSICS_PREVIEW__ && o.physicalImages === true && !imageLiftable(imageMassKg(box, o.physics.density.image));
  host.heavyText = (target) => {
    // P2 B3: words and headings too heavy to lift strain, in release too (owner, 2026-12-24).
    if (target.kind === "image") return false;
    const d = o.physics.density, density = target.kind === "heading" ? d.heading : target.kind === "link" ? d.link : d.word;
    return !liftable(imageMassKg(target.box, density));
  };
  host.lastHeavy = null;
  host.refuseHeavy = (strain, say = true): typeof TOO_HEAVY => {
    if (strain) host.lastHeavy = strain;
    if (say) (o.tooHeavy ?? o.refused)();
    return TOO_HEAVY;
  };

  // Whole images share the same span space as fractured image tiles.
  // Article text uses normalized offsets; other whole elements remain legacy.

  host.claimTarget = (obj: ObjectId, target: GrabTarget | null, outside: boolean): boolean => {
    const span=host.targetSpan(target,outside);
    if (!span) return true;
    const ok=claimGrab(host.ledger,host.pieces?.live()??new Map(),host.gated(host.physics),obj,span);
    if (ok) host.holesChanged();
    return ok;
  };

  /** Grab what's at a document point: a resting prop of ours, else the page. */
  host.grabAt = (x: number, y: number, grain: GrabGranularity = "word"): ObjectId | null | typeof TOO_HEAVY => {
    if (host.disposed || host.carried() || host.arriving) return null;
    const again = host.restingAt(x, y);
    if (again) {
      if (again.piece) {
        const shell = host.physics!.fixtureBody(again.body!);
        if (__PHYSICS_PREVIEW__ && (again.snapshot.kind === "image" || shell) && !imageLiftable(host.physics!.mass(again.body!))) {
          const s = host.physics!.prop(again.body!);
          return host.refuseHeavy({ box: { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h }, at: { x, y } });
        }
        if (shell) again.carryAngle = host.physics!.prop(again.body!).angle;
        again.phase = "carried"; // a piece is ours alone: no room, in hand at once
        return again.obj;
      }
      again.phase = "reaching";
      host.request(again, false);
      return again.obj;
    }
    const p = host.ensurePhysics();
    if (!p) return null;
    if (!ABILITIES.wizard.grabs.includes(grain)) return null;
    // E takes a word, a click a character (ADR-024, decision 3); the article first, then the rest of the page (decision 6).
    let outside = false;
    let target = liftableAt(host.read(), host.classifier, o.root, { x, y }, grain);
    if (!target && o.doc.body) {
      target = liftableAt(host.readRest(), host.classifier, o.doc.body, { x, y }, grain);
      outside = target !== null;
    }
    if (!target || host.taken(target.box)) return null;
    if (target.kind === "image" && host.heavy(target.box)) return host.refuseHeavy({ box: target.box, at: { x, y } });
    // Too heavy for him (B3): it strains, with no label, and doesn't move.
    if (host.heavyText(target)) return host.refuseHeavy({ box: target.box, at: { x, y } }, false);
    const r = outside ? host.readRest() : host.read();
    // Every displaced element leaves a hole; one that can't be matched exactly isn't lifted.
    const why = host.holes.refusal(target, r);
    if (why) {
      // No hole, no grab, and the usual toast: whatever the reason (no exact match, the
      // 64-element limit, or the site dropped our sheet), nothing visible is copied.
      o.refused();
      return null;
    }
    if (!host.looked) {
      host.lookOfPage();
      host.looked = true;
    }
    const snapshot = host.snapshotOf(target, r);
    if (!snapshot) return null;
    // Existing local debris can still be picked up at the cap; creating a
    // new ordinary prop may not bypass the same accounting as fractures.
    const room = host.capacity(1);
    if (room.atoms < 0 || room.bodies < 0) { host.capacityRefusals++; o.refused(); return null; }
    const obj: ObjectId = `${LOCAL_OBJECT_PREFIX}p${host.nextObj++}`;
    // Its source, claimed now (L1): refused if a broken word already holds it; a live word under it leaves its compound.
    if (!host.claimTarget(obj,target,outside)) return null;
    const prop: Prop = {
      obj,
      phase: "reaching",
      ownership: 0,
      snapshot,
      size: { w: target.box.w, h: target.box.h },
      target,
      anchor: target.anchor,
      from: "page",
      outside,
      piece: false,
      item: { id: itemId(o.win), acquiredAt: Date.now(), source: null },
      body: null,
      view: null,
      hole: null,
      restSteps: 0,
      float: null,
    };
    host.props.set(prop.obj, prop);
    host.request(prop, true);
    return prop.obj;
  };

  /**
   * An item carried in through a link (M1 PR H; Section 7.3): taken in hand through
   * the room like any grab. On the page it came from, it finds its spot again and
   * leaves its hole there, so it isn't on the page twice, and heals home as usual.
   * Anywhere else it has no home: thrown, it rests where it lands until grabbed again
   * or the wizard leaves without it.
   */
  host.arrive = (item: Item) => {
    const p = host.ensurePhysics();
    if (!p) return;
    let target: GrabTarget | null = null;
    const src = item.source;
    if (src && o.page && src.lang === o.page.lang && src.pageId === o.page.pageId) {
      const t = liftableAtAnchor(host.read(), host.classifier, o.root, src.anchor, grainOf(item.snapshot));
      if (t && !host.taken(t.box) && !host.holes.refusal(t, host.read()) && sameThing(host.snapshotOf(t), item.snapshot)) target = t;
    }
    const w = host.wizardAt;
    const anchor = target?.anchor ?? (w ? anchorAt(host.read(), { x: w.x + w.w / 2, y: w.y + w.h + 2 }) : null) ?? host.firstAnchor();
    if (!anchor) return; // an article with no text at all: nothing to stand the item on
    if (!host.looked) {
      host.lookOfPage();
      host.looked = true;
    }
    const obj: ObjectId = `${LOCAL_OBJECT_PREFIX}p${host.nextObj++}`;
    // A returning item may only reclaim a home that is still free. Otherwise
    // preserve the item as a source-less arrival, not a duplicate of the page.
    if (!host.claimTarget(obj,target,false)) target=null;
    const prop: Prop = {
      obj,
      phase: "reaching",
      ownership: 0,
      snapshot: item.snapshot,
      size: { w: item.snapshot.w * host.emPx, h: item.snapshot.h * host.emPx },
      target,
      anchor,
      from: "link",
      outside: false,
      piece: false,
      item: { id: item.id, acquiredAt: item.acquiredAt, source: item.source ?? null },
      body: null,
      view: null,
      hole: null,
      restSteps: 0,
      float: null,
    };
    host.props.set(prop.obj, prop);
    host.request(prop, true);
  };

  /**
   * What the wizard holds, as an item, to carry through a link (Section 7.3): only
   * a prop in hand, granted and not being thrown; null with empty hands, or when the
   * thing held has no saved anchor (its block isn't in the reading).
   */
  host.heldItem = (): Item | null => {
    const p = host.carried();
    // Lifted around the article: no saved anchor, so it never travels (ADR-024, decision 6). Lifted on a
    // special page: no page to anchor to, and it travels all the same, with no source (amendment 1).
    // An item carried in travels on, source or not.
    if (!p || p.phase !== "carried" || p.outside || p.piece || (p.from === "page" && !p.item.source && o.page !== null)) return null;
    const source = p.item.source ? { source: p.item.source } : {};
    return { id: p.item.id, snapshot: p.snapshot, ...source, held: true, acquiredAt: p.item.acquiredAt, origin: "local", season: "s0" };
  };

  // A grant can outlive its local view. Never retire a newer grant for the same ID.

  host.releaseGrant = async ({ obj, ownership }: Pick<GrabGranted, "obj" | "ownership">) => {
    if (!ownership) return; // Pending request. Its reply owns compensation.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await o.room.release({ obj, ownership });
        if (res.ok || res.error === "stale") {
          host.tx({ tx: "release", obj, ownership, outcome: res.ok ? "ok" : "stale" });
          return;
        }
        break;
      } catch {
        // One safe retry if the acknowledgment was lost.
      }
    }
    host.releaseFailures++;
    host.tx({ tx: "release", obj, ownership, outcome: "failed" });
  };

  /** grab.request → grab.granted: only then is anything lifted. */
  host.request = (prop: Prop, first: boolean) => {
    const record = host.grabHistory.begin(prop.obj, prop.snapshot.kind, o.now());
    const originalReading=first && prop.target ? host.readingOf(prop) : null;
    const sourceCurrent=originalReading && prop.target
      ? captureGrabSource(prop.target,originalReading,prop.outside?o.doc.body:o.root) : null;
    // The witness (#206): the layout epoch and the source span when the source was captured.
    const witnessEpoch=host.levels;
    const witnessSpan=host.targetSpan(prop.target,prop.outside);
    void o.room.grab({ obj: prop.obj, t: Math.max(0, o.now()) }).then((res) => {
      record.answeredAt = o.now();
      record.granted = res.ok;
      if (!host.live(prop)) {
        // A reconciliation may have removed the request before its grant.
        // Retire a late successful room object, never republish it locally.
        if (res.ok) {
          host.tx({ tx: "grant", obj: prop.obj, outcome: "late", ownership: res.data.ownership, pending: pendingOf(host) });
          void host.releaseGrant(res.data);
        }
        return;
      }
      if (!res.ok) {
        if (first) host.forget(prop);
        else prop.phase = "resting";
        host.tx({ tx: "grant", obj: prop.obj, outcome: "refused", ownership: null, pending: pendingOf(host) });
        return;
      }
      prop.ownership = res.data.ownership;
      delete prop.room; // his again: it settles through the game's own room
      host.tx({ tx: "grant", obj: prop.obj, outcome: "granted", ownership: res.data.ownership, pending: pendingOf(host) });
      if (first) {
        const p = host.ensurePhysics();
        let reason: "stale-witness" | "mask" | "ledger" | "capacity" = "capacity";
        const published = p && publishMatter(tx=>{
          let target = prop.target;
          if (target && (!sourceCurrent?.() ||
              (target.kind === "link" && wikiPath(target.el, new URL(o.win.location.href), EDITION_NAMESPACES) !== (prop.snapshot.href ?? null)) ||
              (target.kind!=="image" && host.readingOf(prop)!==originalReading))) {
            reason="stale-witness";
            if (prop.from!=="link") return null;
            // The transported item is real; its proposed home is not.
            prop.target=target=null;
            host.ledger.release(prop.obj);
            host.holesChanged();
          }
          let hole: number | null = null;
          if (target) {
            // Recheck the actual source rectangle before allocation. Preserve
            // the existing saved-arrival sizing and heavy-image policy.
            const recheck = (box: PageBox) => {
              if (o.physicalImages && prop.from==="page" && target?.kind==="image") {
                if (host.heavy(box)) { host.refuseHeavy(); return false; }
                prop.size={w:box.w,h:box.h};
                prop.snapshot={...prop.snapshot,w:box.w/host.emPx,h:box.h/host.emPx};
              }
              // Even if sizing policy is unchanged, extraction begins at
              // the newly measured source, not the request's stale position.
              if (target) prop.target={...target,box};
              return true;
            };
            hole = host.holes.open(target, host.readingOf(prop), recheck);
            if (hole === null) {
              reason="mask";
              if (prop.from !== "link") return null;
              prop.target = null;
              host.ledger.release(prop.obj);
              host.holesChanged();
            } else {
              const id=hole;
              tx.undo(()=>{host.holes.close(id);host.holesChanged();});
            }
          }
          const span=host.targetSpan(prop.target,prop.outside);
          if (span && host.ledger.ownerOf(span)!==prop.obj) { reason="ledger"; return null; }
          reason="capacity";
          const w=host.wizardAt;
          const at=prop.from==="page" && prop.target
            ? {x:prop.target.box.x+prop.target.box.w/2,y:prop.target.box.y+prop.target.box.h/2}
            : w?host.carryAt(w,prop):{x:0,y:0};
          const body=p.addProp({kind:prop.snapshot.kind,x:at.x,y:at.y,w:prop.size.w,h:prop.size.h,
            matter:{key:matterKey(prop.obj,span),...(span?{sourceSpan:span}:{})}});
          if (body===null) return null;
          tx.undo(()=>p.removeProp(body));
          const view=createPropView(o.layer,host.lookOf(prop));
          tx.undo(()=>view.destroy());
          const source=prop.from==="page" && prop.target && !prop.outside && !prop.piece ? host.sourceOf(prop.target) : prop.item.source;
          return {hole,body,view,source};
        });
        if (!published) {
          // Includes late solver-capacity refusal, not just a refused mask.
          // Never publish a carried object with no body or leave its claim.
          host.forget(prop);
          host.holesChanged();
          host.tx({ tx: "publish", via: "grant", outcome: "refuse", reason, objs: [prop.obj],
            epoch: { witness: witnessEpoch, commit: host.levels }, sources: sourcesOf(host, [prop], new Map([[prop, witnessSpan]])) });
          void host.releaseGrant(res.data);
          return;
        }
        prop.hole=published.hole;
        prop.body=published.body;
        prop.view=published.view;
        prop.item.source=published.source;
        if (prop.hole!==null) host.holesChanged();
        host.tx({ tx: "publish", via: "grant", outcome: "commit", objs: [prop.obj],
          epoch: { witness: witnessEpoch, commit: host.levels }, sources: sourcesOf(host, [prop]) });
      }
      prop.phase = "carried";
      if (!prop.piece) o.observe?.grabbed(o.now(), res.data, prop.snapshot);
      // Kept through any navigation from now on (ADR-024, decision 4): a mouse click on a link, Back, a reload.
      const item = host.heldItem();
      if (item) o.held(item);
    });
  };

  /**
   * How a prop draws: from its snapshot (ADR-008). An image lifted here shows the
   * page's own image; one from another page shows the picture its snapshot carries
   * (ADR-024, decision 5), and only one saved without it shows its file name, framed.
   */
  host.lookOf = (prop: Prop) => {
    const s = prop.snapshot;
    if (s.kind === "image" && prop.from === "page" && prop.target) {
      const img = prop.target.el as HTMLImageElement;
      return { role: s.role, imageSrc: img.currentSrc || img.src, ...prop.size };
    }
    return { ...itemLook(s, host.emPx), ...prop.size };
  };
};
