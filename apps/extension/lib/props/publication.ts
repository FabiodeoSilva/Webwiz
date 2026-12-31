// Publication (P2 A1): broken words become drawn pieces with their holes, in one
// transaction per stroke, and the pieces draw where their bodies are.
import { bakeIsland, planDebrisSurface, createPieceView, createPropView, pieceRuns, type PageBox, type DebrisAtom, type DebrisViewport, type PieceAtom } from "@webwiz/render";
import { publishBody, publishCohorts } from "../fracture";
import { commitDebrisPaint, rasterDebris } from "../debris-routing";
import { inkOffset, type LiveWord } from "../pieces";
import { pieceObj } from "../ledger";
import { isImageSource, isPaintSource, isRuleSource, isSurfaceSource } from "../source";
import { itemLook, type Prop, type PropsOptions, type Host } from "./host";
import { sourcesOf, wordSources as wordSourcesOf } from "./transactions";

export const installPublication = (host: Host, o: PropsOptions): void => {
  const wordSources = (words: readonly LiveWord[]) => wordSourcesOf(host, words);
  /** A piece's record for a loose body: its words, each drawn on its own, with the holes they left. */
  host.pieceProp = (body: number, atoms: NonNullable<Prop["atoms"]>): Prop => {
    const first = atoms[0]!.word;
    const s = host.physics!.prop(body);
    return {
      obj: pieceObj(body),
      phase: "flying",
      ownership: 0,
      snapshot: first.snapshot,
      size: { w: s.w, h: s.h },
      target: null,
      anchor: first.anchor,
      from: "page",
      outside: false,
      piece: true,
      atoms,
      looseSince: host.stepCount,
      item: { id: `piece-${body}`, acquiredAt: 0, source: null },
      body,
      view: null,
      hole: null,
      restSteps: 0,
      float: null,
    };
  };

  /**
   * What the strikes did this step (inside the frame, L2): words that came off open their
   * holes now, from what the zone measured, and are drawn where their body is; a loose
   * body that split takes its words with it. No layout read, no room.
   */
  host.atomView = (word: LiveWord) => {
    const source = word.source;
    const look = isImageSource(source)
      ? { role: "body" as const, imageSrc: source.src, imageCrop: { u: source.u, v: source.v, du: source.du, dv: source.dv } }
      : itemLook(word.snapshot, host.emPx);
    const view = createPropView(o.layer, { ...look, w: word.box.w, h: word.box.h });
    if (isRuleSource(word.source) || isPaintSource(word.source)) {
      view.el.classList.remove("text");
      view.el.style.backgroundColor = word.source.color;
    }
    return view;
  };
  host.absorb = () => {
    if (!host.physics || !host.pieces) return;
    const events = host.physics.takeEvents();
    if (events.length === 0) return;
    const { loosened, splits, refused } = host.pieces.take(events);
    // Never a body with no hole and no owner: welded back home (finding 1's abort path).
    const refusedSet = new Set(refused);
    const badBatches = new Set(events.flatMap((e) => e.kind === "loose" && e.batch !== undefined && refusedSet.has(e.id) ? [e.batch] : []));
    for (const body of refused) host.abortBody(body, false);
    const epoch = { witness: host.levels, commit: host.levels };
    if (refused.length) host.tx({ tx: "publish", via: "fracture", outcome: "refuse", reason: "ledger", objs: [], epoch, sources: [] });
    const groups = new Map<string, typeof loosened>();
    for (const l of loosened) {
      if (l.batch !== undefined && badBatches.has(l.batch)) {
        host.abortBody(l.body, true);
        host.tx({ tx: "publish", via: "fracture", outcome: "refuse", reason: "ledger", objs: [], epoch, sources: wordSources(l.words) });
        continue;
      }
      const key = l.batch === undefined ? `body:${l.body}` : `batch:${l.batch}`;
      const group = groups.get(key) ?? [];
      group.push(l);
      groups.set(key, group);
    }
    // Treat the three pieces of a stroke as one publication transaction. An
    // unexpected mask refusal closes ALL its holes and reattaches ALL bodies.
    for (const group of groups.values()) {
      const words = group.flatMap((l) => l.words);
      const atoms = host.holes.batchPooled(() => {
        if (!words.some((w) => isSurfaceSource(w.source))) return publishBody(words, {
          // A border's segment (P3 B3) opens its own hole, as a rule's segment does.
          open: (w) => isRuleSource(w.source) ? host.holes.openRule(w.source, w.rects) : isPaintSource(w.source) ? host.holes.openPaint(w.source, w.rects) : host.holes.openText(w.ranges, w.rects, w.textSource),
          close: (hole) => host.holes.close(hole),
          view: host.atomView,
          destroy: view=>view.destroy(),
        });
        return publishCohorts(words, {
          key: (w) => isSurfaceSource(w.source) ? `surface:${w.source.group}` : `atom:${w.key}`,
          valid: (cohort) => {
            const s = cohort[0]?.source;
            if (!s) return false;
            if (!isSurfaceSource(s)) return cohort.length === 1;
            return cohort.length === s.count &&
              new Set(cohort.map((w) => w.key)).size === cohort.length &&
              cohort.every((w) => isSurfaceSource(w.source) && w.source.kind === s.kind && w.source.group === s.group && w.source.count === s.count);
          },
          open: (cohort) => {
            const w = cohort[0]!, s = w.source;
            return isImageSource(s) ? host.holes.openImage(s) : isPaintSource(s) ? host.holes.openPaint(s) :
              isRuleSource(s) ? host.holes.openRule(s, w.rects) : host.holes.openText(w.ranges, w.rects, w.textSource);
          },
          close: (hole) => host.holes.close(hole),
          view: host.atomView,
          destroy: view=>view.destroy(),
        });
      });
      if (!atoms) {
        for (const l of group) host.abortBody(l.body, true);
        host.tx({ tx: "publish", via: "fracture", outcome: "refuse", reason: "mask", objs: [], epoch, sources: wordSources(words) });
        continue;
      }
      let i = 0;
      const published: Prop[] = [];
      for (const l of group) {
        const prop = host.pieceProp(l.body, atoms.slice(i, i + l.words.length));
        i += l.words.length;
        host.props.set(prop.obj, prop);
        published.push(prop);
      }
      host.tx({ tx: "publish", via: "fracture", outcome: "commit", objs: published.map((p) => p.obj), epoch, sources: sourcesOf(host, published) });
    }
    for (const s of splits) {
      const parent = [...host.props.values()].find((p) => p.piece && p.body === s.from);
      if (!parent || !parent.atoms) {
        host.abortBody(s.body, true); // its parent was never published: no orphan
        continue;
      }
      const keys = new Set(host.pieces.wordsOf(s.body).map((w) => w.key));
      const moving = parent.atoms.filter((a) => keys.has(a.word.key));
      parent.atoms = parent.atoms.filter((a) => !keys.has(a.word.key));
      const ps = host.physics.prop(s.from);
      parent.size = { w: ps.w, h: ps.h };
      const child = host.pieceProp(s.body, moving);
      if (parent.phase === "carried") child.phase = "flying";
      host.props.set(child.obj, child);
    }
    if (loosened.length > 0) host.holesChanged();
  };

  /**
   * A loose body that can't be published is welded back where it came from, and its
   * claim released if it had one (finding 1, step 3). Never a normal outcome: the gate
   * prevents it; this is the guard, and what failure injection exercises.
   */
  host.abortBody = (body: number, claimed: boolean) => {
    if (claimed) host.pieces?.unloose(body);
    if (!host.physics?.reattach(body)) host.physics?.removeProp(body);
  };


  /** Text atoms only draw as runs of a body; images, rules and paint keep their own views. */
  const isTextAtom = (w: LiveWord) => !isImageSource(w.source) && !isRuleSource(w.source) && !isPaintSource(w.source) && typeof w.snapshot.text === "string" && w.snapshot.text.length > 0;
  /** Builds a body's one view from where its atoms sit in it now (rigid: they stay there). */
  const bodyViewOf = (p: Prop, s: { x: number; y: number; angle: number }) => {
    p.bodyView?.view.destroy();
    for (const a of p.atoms ?? []) { a.view?.destroy(); a.view = null; }
    const poses = new Map(host.physics!.atoms(p.body!).map((a) => [a.key, a]));
    const c = Math.cos(-s.angle), sn = Math.sin(-s.angle);
    const looks = (p.atoms ?? []).map((a) => itemLook(a.word.snapshot, host.emPx));
    const atoms: PieceAtom[] = (p.atoms ?? []).map((a, i) => {
      const pose = poses.get(a.word.key) ?? { x: s.x, y: s.y };
      const dx = pose.x - s.x, dy = pose.y - s.y;
      const look = looks[i]!;
      return {
        text: look.text ?? "", ...(look.style ? { style: look.style } : {}),
        x: dx * c - dy * sn, y: dx * sn + dy * c, w: a.word.box.w, h: a.word.box.h,
        ...(a.word.group !== undefined ? { join: `${a.word.group}|${a.word.line}|${look.role}` } : {}),
      };
    });
    p.bodyView = { keys: (p.atoms ?? []).map((a) => a.word.key).join("|"), view: createPieceView(o.layer, pieceRuns(atoms), looks[0]?.role ?? "body") };
  };

  /**
   * B4 preview-bake: every dormant island (ADR-030) painted once into canvas tiles, and
   * painted again only when its bodies or atoms change; an island that woke or went home
   * loses its tiles, and its atoms get their views back in the same frame. An island that
   * can't be painted (an image or rule in it, a piece in hand, no canvas) keeps its views.
   * Returns the bodies painted now.
   */
  const syncBaked = (dpr: number): Set<number> => {
    const physics = host.physics!;
    const byBody = new Map<number, Prop>();
    for (const p of host.props.values()) if (p.piece && p.body !== null) byBody.set(p.body, p);
    const islands = physics.dormant();
    const live = new Set(islands.map((i) => i.id));
    for (const [id, b] of host.baked) if (!live.has(id)) { b.island.destroy(); host.baked.delete(id); }
    for (const isl of islands) {
      const sig = `${[...isl.compounds].sort((a, b) => a - b).join(",")}|${isl.atoms}`;
      const had = host.baked.get(isl.id);
      if (had?.sig === sig) continue;
      if (had) { had.island.destroy(); host.baked.delete(isl.id); }
      const props = isl.compounds.map((id) => byBody.get(id));
      if (props.some((p) => !p?.atoms || p.phase === "carried" || p.phase === "throwing" || !p.atoms.every((a) => isTextAtom(a.word)))) continue;
      const atoms: DebrisAtom[] = [];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of props as Prop[]) {
        if (physics.prop(p.body!).plane !== "play") { atoms.length = 0; break; }
        const poses = new Map(physics.atoms(p.body!).map((a) => [a.key, a]));
        for (const a of p.atoms!) {
          const pose = poses.get(a.word.key);
          const look = itemLook(a.word.snapshot, host.emPx);
          if (!pose || !look.style || !look.text) { atoms.length = 0; break; }
          atoms.push({ id: a.word.key, x: pose.x, y: pose.y, angle: pose.angle, w: a.word.box.w, h: a.word.box.h, text: look.text, style: look.style });
          const r = Math.hypot(a.word.box.w, a.word.box.h) / 2;
          x0 = Math.min(x0, pose.x - r); y0 = Math.min(y0, pose.y - r); x1 = Math.max(x1, pose.x + r); y1 = Math.max(y1, pose.y + r);
        }
      }
      if (!atoms.length) continue;
      let island;
      try {
        island = bakeIsland(o.layer, host.planes.back.nextSibling, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, atoms, dpr);
      } catch {
        continue; // keeps its DOM views
      }
      host.viewBuilds++;
      host.baked.set(isl.id, { sig, island, bodies: new Set(isl.compounds), texts: atoms.map((a) => a.text) });
      // Painted: its views go in the same frame.
      for (const p of props as Prop[]) {
        for (const a of p.atoms!) { a.view?.destroy(); a.view = null; }
        p.bodyView?.view.destroy();
        p.bodyView = null;
        p.drawnAs = undefined;
      }
    }
    const bodies = new Set<number>();
    for (const b of host.baked.values()) for (const id of b.bodies) bodies.add(id);
    return bodies;
  };
  host.dropBaked = (bodies) => {
    const gone = new Set(bodies);
    for (const [id, b] of host.baked) if ([...b.bodies].some((x) => gone.has(x))) { b.island.destroy(); host.baked.delete(id); }
  };

  /** One paint owner per atom. All positions come from the same physics record.
   * Keep DOM views until the painter has successfully drawn. A failure goes to the
   * existing game guard; never drop an atom to make a frame fit. */
  host.drawPieces = (drawn: PageBox | null, view?: DebrisViewport) => {
    // Avoid a surface plan/allocation in ordinary play or when no debris exists.
    let hasPieces = false;
    for (const p of host.props.values()) if (p.piece) { hasPieces = true; break; }
    if (!hasPieces) {
      if (host.debris && host.debrisStats.backingPixels > 0) host.debrisStats = host.debris.clear();
      return;
    }
    const surface = __PHYSICS_PREVIEW__ && host.debrisCanvas && view && view.width > 0 && view.height > 0 ? planDebrisSurface(view) : null;
    const baked = __PHYSICS_PREVIEW__ && host.pieceRenderer === "bake" ? syncBaked(view?.dpr ?? 1) : null;
    // B4: no work for matter that's away, and no DOM writes for matter that's still. "Away"
    // is outside the view grown by one view on each side, so a view a frame out of date
    // can't leave a visible piece where it was; a piece is drawn once as it goes away.
    const awayOf = (s: { x: number; y: number; w: number; h: number }) => {
      if (!view || !(view.width > 0) || !(view.height > 0)) return false;
      const r = Math.hypot(s.w, s.h) / 2;
      return s.x + r < view.x - view.width || s.x - r > view.x + 2 * view.width || s.y + r < view.y - view.height || s.y - r > view.y + 2 * view.height;
    };
    const paint: DebrisAtom[] = [];
    const retire: NonNullable<Prop["atoms"]> = [];
    const seen = new Set<string>();
    for (const p of host.props.values()) {
      if (!p.piece) continue;
      if (!p.atoms || p.body === null || !host.physics) {
        if (host.debrisCanvas) throw new Error("debris body missing from paint");
        continue;
      }
      // B4 preview-bake: painted into its island's tiles; nothing to do until the island wakes or changes.
      if (baked?.has(p.body)) continue;
      const s = host.physics.prop(p.body);
      const held = p.phase === "carried" || p.phase === "throwing";
      const still = !held && (s.sleeping || s.dormant === true), away = !held && awayOf(s);
      // P3 A3 ruling 2: dormant out of view, its elements go; it takes no drawn slot until it's back in view.
      if (s.dormant === true && away && !surface) {
        if (!p.released) {
          for (const a of p.atoms) if (a.view) { a.view.destroy(); a.view = null; }
          if (p.bodyView) { p.bodyView.view.destroy(); p.bodyView = null; }
          p.released = true;
          p.drawnAs = undefined;
          host.releases++;
        }
        continue;
      }
      p.released = false;
      const last = p.drawnAs;
      // Unchanged since it was drawn so: its views stand where they are. The debris canvas
      // repaints every frame, so its pieces still go to the painter (it culls by itself).
      const asBody = __PHYSICS_PREVIEW__ && host.pieceRenderer === "body" && p.atoms.every((a) => isTextAtom(a.word));
      const keys = asBody ? p.atoms.map((a) => a.word.key).join("|") : "";
      const drawnAll = asBody ? p.bodyView?.keys === keys : p.atoms.every((a) => a.view !== null);
      const idle = last !== undefined && last.plane === s.plane && ((still && last.still) || (away && last.away)) && drawnAll;
      p.drawnAs = { still, away, plane: s.plane };
      // Counted apart from the skip above: a write to a body asleep in this frame and the last.
      const stillAgain = still && last?.still === true && last.plane === s.plane;
      if (idle && !surface) continue;
      const at = p.phase === "carried" && drawn && !host.physics.fixtureBody(p.body) ? host.carryAt(drawn, p) : { x: s.x, y: s.y };
      if (asBody) {
        // B4 preview-body: one element for the body, drawn anew only when its atoms change (a split).
        if (!drawnAll) { bodyViewOf(p, s); host.viewBuilds++; }
        const v = p.bodyView!.view;
        host.planes.place(v.el, s.plane);
        v.moveTo(at.x, at.y, s.angle);
        host.pieceWrites++;
        if (stillAgain) host.stillWrites++;
        continue;
      }
      if (p.bodyView) { p.bodyView.view.destroy(); p.bodyView = null; }
      const bodyAtoms = host.physics.atoms(p.body);
      const poses = new Map(bodyAtoms.map((a) => [a.key, a]));
      if (host.debrisCanvas && (poses.size !== p.atoms.length || poses.size !== bodyAtoms.length)) throw new Error("debris body/paint cardinality mismatch");
      for (const a of p.atoms) {
        const pose = poses.get(a.word.key);
        if (!pose || seen.has(a.word.key)) {
          if (host.debrisCanvas) throw new Error("unmatched or duplicate debris pose");
          if (!pose) continue; // unchanged legacy DOM path
        }
        seen.add(a.word.key);
        // A word trimmed to its ink (Section 5.5, amended) is drawn whole: its box hangs off its body by the trim.
        const off = inkOffset(a.word);
        const x = pose.x + at.x - s.x - off * Math.sin(pose.angle), y = pose.y + at.y - s.y + off * Math.cos(pose.angle);
        const snapshot = a.word.snapshot;
        const command: DebrisAtom | null = surface && snapshot.style && snapshot.text ? {
          id: a.word.key, x, y, angle: pose.angle, w: a.word.box.w, h: a.word.box.h,
          text: snapshot.text, style: snapshot.style,
        } : null;
        // The debris canvas (preview) paints Play only: other planes keep their DOM views and cues (ADR-031).
        if (__PHYSICS_PREVIEW__ && s.plane === "play" && rasterDebris(command, p.phase, surface)) {
          paint.push(command);
          if (a.view) retire.push(a);
        } else if (!idle || !a.view) {
          a.view ??= host.atomView(a.word);
          host.planes.place(a.view.el, s.plane);
          a.view.moveTo(x, y, pose.angle);
          host.pieceWrites++;
          if (stillAgain) host.stillWrites++;
        }
      }
    }
    // An uncovered fragment always has a real DOM view. No spatial culling of
    // physics or masks, even when the cached viewport is a frame out of date.
    if (__PHYSICS_PREVIEW__ && host.debris && paint.length && view) {
      host.debrisStats = commitDebrisPaint(paint.length, () => host.debris!.draw(view, paint), retire);
      host.maxCanvasAtoms = Math.max(host.maxCanvasAtoms, host.debrisStats.drawn);
      host.maxBackingPixels = Math.max(host.maxBackingPixels, host.debrisStats.backingPixels);
    } else if (host.debris && host.debrisStats.backingPixels > 0) {
      host.debrisStats = host.debris.clear();
    }
  };
  /** Paused/parked/hidden pages can scroll arbitrarily with no loop. Freeze their
   * debris into native text and release the canvas; resume routes it anew. */
  host.freezeDebris = () => {
    if (host.debrisStats.backingPixels > 0) host.drawPieces(host.lastDrawn ?? host.wizardAt);
  };
};
