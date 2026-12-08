// The probes (anchor-probe.ts, grab-probe.ts), each bundled once per run with rolldown (dev only,
// never shipped) and added to a captured page as a script.
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const code = new Map<string, string>();
/** A probe from this folder, bundled as one script: the anchor probe by default. */
export const probeScript = async (file = "anchor-probe.ts"): Promise<string> => {
  const cached = code.get(file);
  if (cached) return cached;
  const bundle = await rolldown({ input: fileURLToPath(new URL(`./${file}`, import.meta.url)), platform: "browser", logLevel: "silent" });
  const { output } = await bundle.generate({ format: "iife" });
  await bundle.close();
  code.set(file, output[0].code);
  return output[0].code;
};
