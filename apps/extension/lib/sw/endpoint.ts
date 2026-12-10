// The telemetry endpoint (M1 PR I; ADR-021, decision 7): a build-time constant.
// Production and playtest builds ship it empty, so nothing is sent until the tester
// package sets it, after the privacy policy (ADR-014). The end-to-end build points
// it at the suite's local sink (WXT_TELEMETRY_ENDPOINT).
//
// The production value is written after a marker in one string literal, so the
// endpoint gate (tools/gates/endpoint.ts) can read it in the built worker.
export const ENDPOINT_MARK = "ww-endpoint:";
const PRODUCTION_ENDPOINT = "ww-endpoint:";

export const telemetryEndpoint = (): string =>
  import.meta.env.MODE === "e2e"
    ? ((import.meta.env as Record<string, string | undefined>)["WXT_TELEMETRY_ENDPOINT"] ?? "")
    : PRODUCTION_ENDPOINT.slice(ENDPOINT_MARK.length);
