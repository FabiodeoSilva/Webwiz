// The anchor probe (anchor-probe.ts), bundled once per run with rolldown (dev only,
// never shipped) and added to a captured page as a script.
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

let code: string | undefined;
export const probeScript = async (): Promise<string> => {
  if (code) return code;
  const bundle = await rolldown({ input: fileURLToPath(new URL("./anchor-probe.ts", import.meta.url)), platform: "browser", logLevel: "silent" });
  const { output } = await bundle.generate({ format: "iife" });
  await bundle.close();
  code = output[0].code;
  return code;
};
