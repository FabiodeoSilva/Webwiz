// Structure (P2 A1, preview kinds): support networks and containments of drawn frames,
// compiled only into preview builds (ADR-028).
import { validContainment, type MatterContainment } from "../containment.js";
import { planSupportLoss, validSupportNetwork, type SupportNetwork } from "../support.js";
import { type Host, PREVIEW, type PhysicsOptions, type Atom, type Compound } from "./host.js";

export const installStructure = (host: Host, _opts: PhysicsOptions): void => {
  host.setContainments = (relations: readonly MatterContainment[]): boolean => {
    if (!PREVIEW) return relations.length === 0;
    if (relations.length) host.note("ww-preview-sim-containment");
    if (relations.length > 64) return false;
    const next = new Map<number, MatterContainment>(), occupied = new Set<number>();
    for (const r of relations) {
      const shell = host.compounds.get(r.shell);
      if (!shell || shell.loose || shell.assembly.fracture.mode !== "release" || shell.assembly.geometry !== "fixtures" ||
          shell.atoms.length !== shell.assembly.fracture.count || !shell.explicit || !r.contents.length || r.contents.length > 64 ||
          occupied.has(r.shell)) return false;
      const contents: Atom[] = [];
      occupied.add(r.shell);
      for (const id of r.contents) {
        const c = host.compounds.get(id);
        if (occupied.has(id) || !c || c.loose || c.assembly.fracture.mode !== "release" ||
            c.atoms.length !== 1 || c.assembly.fracture.count !== 1) return false;
        occupied.add(id);
        contents.push(c.atoms[0]!);
      }
      const atHome = (a: Atom) => ({ x:a.hx,y:a.hy,w:a.w,h:a.h });
      if (!validContainment(r.cavity, shell.atoms.map(atHome), contents.map(atHome))) return false;
      next.set(r.shell, { shell:r.shell, contents:[...r.contents].sort((a,b)=>a-b), cavity:{...r.cavity} });
    }
    host.containmentOf.clear();
    for (const [id, r] of next) host.containmentOf.set(id,r);
    return true;
  };
  /** Intent only while attached. After release, Planck contacts are the only
   * relationship: no constraints, parent transforms or teleporting cargo. */
  host.attachedContents = (shell: Compound): Compound[] | null => {
    const relation = host.containmentOf.get(shell.id);
    if (!relation) return [];
    const result: Compound[] = [];
    for (const id of relation.contents) {
      const c = host.compounds.get(id);
      if (!c) return null; // unknown, not proof of a missing content body
      if (c.loose) continue;
      if (c.assembly.fracture.mode !== "release" || c.atoms.length !== 1 || c.assembly.fracture.count !== 1) return null;
      result.push(c);
    }
    return result;
  };
  host.setSupportNetworks = (networks: readonly SupportNetwork[]): boolean => {
    if (!PREVIEW) return networks.length === 0;
    if (networks.length) host.note("ww-preview-sim-support");
    if (networks.length > 64) return false;
    const next = new Map<number, SupportNetwork>();
    for (const input of networks) {
      if (!validSupportNetwork(input)) return false;
      const network: SupportNetwork = { nodes: input.nodes.map((n) => ({ ...n })), bonds: input.bonds.map((b) => ({ ...b })) };
      for (const n of network.nodes) if (n.compound !== null) {
        const c = host.compounds.get(n.compound);
        if (!c || c.loose || c.assembly.fracture.mode !== "shatter" ||
            c.atoms.length !== c.assembly.fracture.count || next.has(n.compound)) return false;
        next.set(n.compound, network);
      }
    }
    host.supportOf.clear();
    for (const [id, network] of next) host.supportOf.set(id, network);
    return true;
  };
  host.supportPlan = (c: Compound): { strength: number; collapse: Compound[] } | null => {
    const network = host.supportOf.get(c.id);
    if (!network) return { strength: 1, collapse: [] };
    const present = new Set<string>();
    const byKey = new Map<string, Compound>();
    for (const n of network.nodes) {
      if (n.compound === null) continue;
      const member = host.compounds.get(n.compound);
      // A body removed after its successful shatter is an unknown at this
      // point, not proof of a support collapse. The adapter rebuilds the graph.
      if (!member) return null;
      if (member.loose) continue;
      if (member.assembly.fracture.mode !== "shatter" || member.atoms.length !== member.assembly.fracture.count) return null;
      present.add(n.key); byKey.set(n.key, member);
    }
    const target = network.nodes.find((n) => n.compound === c.id)?.key;
    const plan = target === undefined ? null : planSupportLoss(network, present, target);
    return plan ? { strength: plan.strength, collapse: plan.collapse.map((k) => byKey.get(k)!) } : null;
  };
};
