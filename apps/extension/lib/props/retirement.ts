// Retirement (P2 A1): matter leaving the page (heal, reclaim at the cap, the dropped
// sheet), in one synchronous boundary (restoreMatter).
import { groundOf, type Wizard } from "@webwiz/sim";
import { near, pickAtCap, TOUCH_SLACK_PX } from "../piece-heal";
import { isSurfaceSource } from "../source";
import { HEAL_FLOAT_S, STEP_S, type Prop, type PropsOptions, type Host } from "./host";
import { occupancyOf, sourcesOf, type RestoreCause } from "./transactions";

export const installRetirement = (host: Host, o: PropsOptions): void => {
  /** Props home but blocked, already reported as waiting (#206). */
  const waiting = new WeakSet<Prop>();
  /** A prop leaves the page and the hands: retire local matter, then the room. */
  host.removeProp = (p: Prop, via: RestoreCause = "heal") => {
    host.restoreMatter([p], via);
    if (!p.piece) void host.releaseGrant(p);
  };

  /**
   * A piece goes home (L8), in one step: its words show again (holes closed), its claim
   * is released and its body leaves the simulation. Never through the room: it was
   * never an object there.
   */
  // One body may own several paint masks, and a later split may share
  // any subset of them. Healing follows actual shared hole ownership,
  // transitively, not whichever source happens to be first in the body.
  host.surfaceHoles = (p: Prop) => (p.atoms ?? []).flatMap((a) =>
    a.hole !== null && isSurfaceSource(a.word.source) ? [a.hole] : []);
  host.cohortOf = (p: Prop): Prop[] => {
    const group = [p];
    const holes = new Set(host.surfaceHoles(p));
    if (!holes.size) return group;
    const remaining = [...host.props.values()].filter((q) => q !== p && q.piece);
    for (let changed = true; changed;) {
      changed = false;
      for (let i = remaining.length - 1; i >= 0; i--) {
        const q = remaining[i]!;
        const owned = host.surfaceHoles(q);
        if (!owned.some((h) => holes.has(h))) continue;
        for (const h of owned) holes.add(h);
        group.push(q);
        remaining.splice(i, 1);
        changed = true;
      }
    }
    return group;
  };
  /** One synchronous retirement boundary for ordinary and fractured matter.
   * Plan the masks before changing anything. A shared source is revealed only
   * after its last displaced owner leaves. No frame or room await in this call.
   * Retirement is irreversible; unexpected cleanup exceptions go to the guard. */
  host.restoreMatter = (requested: readonly Prop[], via: RestoreCause = "heal") => {
    const group=[...new Set(requested)].filter(p=>host.props.get(p.obj)===p);
    if (!group.length) return;
    const spans=new Map(group.map(p=>[p,host.targetSpan(p.target,p.outside)] as const));
    const retiring=new Set(group);
    if (group.some(p=>p.atoms?.some(a=>a.view===null))) host.freezeDebris();
    const maskIds=(p:Prop)=>[...(p.hole===null?[]:[p.hole]),
      ...(p.atoms??[]).flatMap(a=>a.hole===null?[]:[a.hole])];
    const retained=new Set([...host.props.values()].filter(p=>!retiring.has(p)).flatMap(maskIds));
    const closing=new Set(group.flatMap(maskIds).filter(id=>!retained.has(id)));
    const occupancy=occupancyOf(host,[...closing].flatMap(id=>{const b=host.holes.box(id);return b?[b]:[];}));
    const retiredPieces: number[]=[];
    // B4 preview-bake: no tile shows a piece whose hole is closing.
    if (host.baked.size) host.dropBaked(group.flatMap(p=>p.body===null?[]:[p.body]));
    for (const p of group) {
      p.view?.destroy();
      p.bodyView?.view.destroy();
      p.bodyView=null;
      for (const a of p.atoms??[]) a.view?.destroy();
      if (p.body!==null) {
        host.physics?.removeProp(p.body);
        if (p.piece) retiredPieces.push(p.body);
      }
      p.body=null;
      p.view=null;
      p.atoms=[];
      p.hole=null;
    }
    host.holes.batchPooled(()=>{for(const id of closing) host.holes.close(id);});
    for(const body of retiredPieces) host.pieces?.healed(body);
    for(const p of group) host.forget(p);
    host.holesChanged();
    host.tx({tx:"restore",via,outcome:"commit",objs:group.map(p=>p.obj),occupancy,sources:sourcesOf(host,group,spans)});
  };
  host.healPiece = (p: Prop, via: RestoreCause = "heal") => host.restoreMatter([p], via);

  /** Reclaim only on real denied fracture demand, never merely because the cap is full.
   * Plan complete cohorts against all three scarce resources before restoring anything.
   * The blocked strike is not replayed: the next strike uses the new geometry. */
  /**
   * ADR-030. Before the step: the live zone (the pieces' zone around him) is where islands stay
   * awake, unless bodies are under pressure (four fifths of the body room in use).
   */
  host.dormancyBefore = (wizard: Wizard) => {
    const p = host.physics, t = o.pieces;
    if (!__PHYSICS_PREVIEW__ || !p || !t) return;
    const room = Math.min(host.drawnCap, o.physics.maxDynamicProps);
    p.setActiveRegion({ x: wizard.x + wizard.w / 2 - t.zoneHalfW, y: wizard.y + wizard.h / 2 - t.zoneHalfH, w: 2 * t.zoneHalfW, h: 2 * t.zoneHalfH }, p.propCount() >= room * 0.8);
  };
  /** After it: past the dormant-atom cap, dormant islands go home, oldest then farthest (decision 5). */
  host.dormancyAfter = (wizard: Wizard) => {
    const p = host.physics;
    if (!__PHYSICS_PREVIEW__ || !p) return;
    void wizard;
    for (let guard = 0; p.dormantAtoms() > host.dormantCap && guard < 64; guard++) {
      const island = p.dormantReclaimOrder()[0];
      if (island === undefined) return;
      const ids = new Set(p.dormant().find((i) => i.id === island)?.compounds ?? []);
      const members = [...host.props.values()].filter((q) => q.body !== null && ids.has(q.body));
      if (members.length === 0) { p.dropDormant(island); continue; } // nothing of ours: only the record goes
      host.restoreMatter([...new Set(members.flatMap((q) => host.cohortOf(q)))], "cap"); // whole cohorts, as reclaimFor restores
      if (p.dormantReclaimOrder()[0] === island) return; // it couldn't go (a cohort member is held): try again next step
    }
  };
  host.reclaimFor = (wizard: Wizard, demand: { bodies: number; atoms: number; rects: number }) => {
    if (!host.physics) return;
    const all = [...host.props.values()].filter((q) => q.body !== null);
    const loose = all.filter((p) => p.piece);
    const ground = groundOf(wizard);
    const him = { x: wizard.x, y: wizard.y, w: wizard.w, h: wizard.h };
    const supporting = new Set(host.physics.supports().map(([lower]) => lower));
    let candidates = loose.map((p) => {
      const cohort = host.cohortOf(p);
      const cohortBodies = new Set(cohort.flatMap((q) => (q.body === null ? [] : [q.body])));
      return {
        key: p,
        looseSince: Math.min(...cohort.map((q) => q.looseSince ?? 0)),
        box: host.boxOf(p),
        held: cohort.some((q) => q.body === null || q.phase !== "resting" || host.physics!.prop(q.body).mode !== "resting" || !host.physics!.prop(q.body).sleeping),
        stoodOn: ground?.kind === "prop" && cohort.some((q) => ground.id === q.body),
        supporting: cohort.some((q) => supporting.has(q.body!)),
        touchingWizard: cohort.some((q) => near(host.boxOf(q), him, TOUCH_SLACK_PX)),
        destinationBlocked: cohort.some((q) => (q.atoms ?? []).some((a) => a.hole !== null && host.geometry.holeBlocked(a.hole, { except: cohortBodies, also: [him] }))),
        sourceCurrent: cohort.every((q) => (q.atoms ?? []).every((a) => a.word.unchanged?.() !== false)),
        dormant: cohort.every((q) => q.body !== null && host.physics!.prop(q.body).dormant === true),
      };
    });
    const selected = new Set<Prop>();
    const remaining = { ...demand };
    while (remaining.bodies > 0 || remaining.atoms > 0 || remaining.rects > 0) {
      const pick = pickAtCap(candidates, him);
      if (!pick) return; // no partial reclamation for a request that still cannot fit
      const cohort = host.cohortOf(pick);
      const ids = new Set(cohort.flatMap((q) => (q.atoms ?? []).flatMap((a) => a.hole === null ? [] : [a.hole])));
      // A dormant piece (ADR-030) has no body: restoring it frees drawn atoms and rects, not bodies.
      const freed = { bodies: cohort.filter((q) => q.body !== null && host.physics!.prop(q.body).dormant !== true).length, atoms: cohort.reduce((n, q) => n + (q.atoms?.length ?? 0), 0), rects: [...ids].reduce((n, id) => n + host.holes.pooledCost(id), 0) };
      candidates = candidates.filter((c) => !cohort.includes(c.key));
      if (!(remaining.bodies > 0 && freed.bodies || remaining.atoms > 0 && freed.atoms || remaining.rects > 0 && freed.rects)) continue;
      for (const p of cohort) selected.add(p);
      remaining.bodies -= freed.bodies;
      remaining.atoms -= freed.atoms;
      remaining.rects -= freed.rects;
    }
    host.restoreMatter([...selected], "cap");
  };

  /**
   * The site dropped our sheet (finding 1, step 4): every hidden word shows again, so the
   * visible page wins. Every piece not held or stood on goes home now; a held one is let
   * go and a stood-on one waits, each going home once it's neither. Nothing new breaks
   * off until the next game (the gate admits nothing while the sheet is gone).
   */

  host.failClosed = (wizard: Wizard) => {
    host.failedClosed = true;
    const ground = groundOf(wizard);
    for (const p of [...host.props.values()]) {
      if (!p.piece || p.body === null) continue;
      if (p.phase === "carried") {
        host.physics?.throwProp(p.body, 0, 0);
        p.phase = "flying";
      }
      p.homeBound = true;
      if (!(ground?.kind === "prop" && ground.id === p.body)) host.healPiece(p, "dropped");
    }
  };
  /** Pieces sent home by a dropped sheet that were stood on: home as soon as he's off them. */
  host.sendHome = (wizard: Wizard) => {
    const ground = groundOf(wizard);
    for (const p of [...host.props.values()]) {
      if (!p.piece || !p.homeBound || p.body === null || p.phase === "carried") continue;
      if (!(ground?.kind === "prop" && ground.id === p.body)) host.healPiece(p, "dropped");
    }
  };

  host.heal = (prop: Prop) => {
    prop.phase = "healing";
    void o.room.heal({ obj: prop.obj }).then((res) => {
      if (!host.live(prop) || prop.phase !== "healing") return;
      if (!res.ok) {
        prop.phase = "resting";
        prop.restSteps = 0;
        return;
      }
      if (!prop.piece) o.observe?.healed(o.now(), { obj: prop.obj });
      prop.ownership = res.data.ownership;
      // The grant may arrive after Jay has stepped onto the prop, or after
      // another body has landed on it. Keep it physical until safe to retire.
      prop.healGranted=true;
    });
  };

  /** The step's retirement before the solver: the dropped sheet fails closed, and stale surface masks heal. */
  host.retireBefore = (wizard: Wizard): void => {
    if (!host.physics) return;
    if (host.pieces && host.holes.dropped()) {
      if (!host.failedClosed) host.failClosed(wizard);
      else host.sendHome(wizard);
    }
    // The source was removed or changed by the site. Don't keep a stale
    // image mask or let it consume the fracture budget indefinitely.
    const surfaceFracture = __PHYSICS_PREVIEW__ && (o.imageFracture || o.paintFracture);
    const imageGround = surfaceFracture ? groundOf(wizard) : null;
    for (const p of surfaceFracture ? [...host.props.values()] : []) {
      if (!host.surfaceHoles(p).length || p.body === null || p.phase === "carried" ||
          (imageGround?.kind === "prop" && imageGround.id === p.body)) continue;
      if (p.atoms?.some((a) => a.hole !== null && host.holes.box(a.hole) === null)) host.healPiece(p, "invalidated");
    }
  };

  /** The step's retirement after the solver: settle, heal home after the tuning's wait, float, restore. */
  host.retireAfter = (wizard: Wizard): void => {
    if (!host.physics) return;
    /** Healing waits until nothing else is in the hole: the wizard, or another prop (ADR-023). */
    const clear = (p: Prop): boolean => {
      if (p.hole === null) return true;
      return !host.geometry.holeBlocked(p.hole, { except: new Set(p.body === null ? [] : [p.body]), also: [{ x: wizard.x, y: wizard.y, w: wizard.w, h: wizard.h }] });
    };
    const safeToFloat = (p:Prop):boolean => {
      if (p.body===null || host.physics!.prop(p.body).mode!=="resting") return false;
      const ground=groundOf(wizard);
      if (ground?.kind==="prop" && ground.id===p.body) return false;
      return !host.physics!.supports().some(([lower])=>lower===p.body) && clear(p);
    };
    for (const p of [...host.props.values()]) {
      if (p.piece) {
        if (p.phase === "flying" && p.body !== null && host.physics.prop(p.body).mode === "resting") host.settle(p);
        continue;
      }
      if (p.phase === "flying") host.watchFlight(p);
      if (p.phase === "flying" && p.body !== null && host.physics.prop(p.body).mode === "resting") host.settle(p);
      else if (p.phase === "resting" && p.target) {
        p.restSteps = Math.min(p.restSteps + 1, Math.ceil(o.healAfterS() / STEP_S));
        if (p.restSteps * STEP_S >= o.healAfterS() && safeToFloat(p)) host.heal(p);
      } else if (p.healGranted && p.body!==null && p.target && safeToFloat(p)) {
        const pose=host.physics.prop(p.body);
        const home=host.homeBox(p,p.target);
        host.physics.removeProp(p.body);
        p.body=null;
        p.float={from:{x:pose.x,y:pose.y},to:{x:home.x+home.w/2,y:home.y+home.h/2},t:0};
      } else if (p.float) {
        p.float.t = Math.min(1, p.float.t + STEP_S / HEAL_FLOAT_S);
        // Home, and the hole closes, but never around the wizard or a prop.
        if (p.float.t >= 1) {
          if (clear(p)) host.restoreMatter([p]);
          else if (!waiting.has(p)) {
            // Home, but something is in the spot: reported once per prop until it goes.
            waiting.add(p);
            const spot=p.hole===null?null:host.holes.box(p.hole);
            host.tx({tx:"restore",via:"heal",outcome:"wait",objs:[p.obj],occupancy:occupancyOf(host,spot?[spot]:[]),sources:sourcesOf(host,[p])});
          }
        }
      }
    }
  };
};
