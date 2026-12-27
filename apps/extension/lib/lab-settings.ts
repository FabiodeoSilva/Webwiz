// The lab's settings and their defaults (owner, 2026-12-27): every setting has the value that
// ships, the value in use, and the default the owner proposes. Nothing is saved (rule 6): the URL
// carries what differs from what ships (`set=cue:fireflies`, `defaults=quiet:off`) through a room
// change, and the report lists the proposed defaults for the builder to make real.

/** Jay's height, m (owner, 2026-12-27): his drawing is this tall, and every lab measure follows. */
export const JAY_HEIGHT_M = 1.75;
/** Px per metre when a figure drawn `heightPx` tall is `heightM` tall. */
export const pxPerMetreFor = (heightPx: number, heightM: number) => heightPx / heightM;

export type SettingDef =
  | { readonly id: string; readonly options: readonly string[]; readonly shipped: string }
  | { readonly id: string; readonly range: { readonly min: number; readonly max: number; readonly step: number }; readonly shipped: string };

/** A range setting's one written form: as many decimals as its step has ("0.4" and "0.40" are one value). */
const canon = (d: SettingDef, v: string): string => {
  if ("options" in d) return v;
  const decimals = (String(d.range.step).split(".")[1] ?? "").length;
  return Number(v).toFixed(decimals);
};
const valid = (d: SettingDef, v: string | undefined): v is string => {
  if (v === undefined) return false;
  if ("options" in d) return d.options.includes(v);
  const n = Number(v);
  return v.trim() !== "" && Number.isFinite(n) && n >= d.range.min && n <= d.range.max;
};
const parse = (defs: readonly SettingDef[], raw: string | null) => {
  const out = new Map<string, string>();
  for (const pair of (raw ?? "").split(",")) {
    const [id, v] = pair.split(":");
    const d = defs.find((x) => x.id === id);
    if (d && valid(d, v)) out.set(d.id, canon(d, v));
  }
  return out;
};

export const createLabSettings = (defs: readonly SettingDef[], params: URLSearchParams) => {
  const current = parse(defs, params.get("set"));
  const proposed = parse(defs, params.get("defaults"));
  const def = (id: string) => { const d = defs.find((x) => x.id === id); if (!d) throw new Error(`no lab setting ${id}`); return d; };
  const shipped = (d: SettingDef) => canon(d, d.shipped);
  const serialize = (m: Map<string, string>) => defs.flatMap((d) => m.has(d.id) && m.get(d.id) !== shipped(d) ? [`${d.id}:${m.get(d.id)}`] : []).join(",");
  return {
    defs,
    shipped: (id: string) => shipped(def(id)),
    value: (id: string) => current.get(id) ?? shipped(def(id)),
    proposed: (id: string) => proposed.get(id) ?? shipped(def(id)),
    set: (id: string, v: string) => { const d = def(id); if (valid(d, v)) current.set(id, canon(d, v)); },
    propose: (id: string, v: string) => { const d = def(id); if (valid(d, v)) proposed.set(id, canon(d, v)); },
    /** The URL's two parameters: only what differs from what ships. */
    params: () => ({ set: serialize(current), defaults: serialize(proposed) }),
    /** The proposed defaults that differ from what ships, for the report. */
    changes: () => defs.flatMap((d) => { const to = proposed.get(d.id); return to !== undefined && to !== shipped(d) ? [{ id: d.id, from: shipped(d), to }] : []; }),
  };
};
