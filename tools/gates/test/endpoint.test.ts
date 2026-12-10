import { describe, expect, it } from "vitest";
import { endpointProblems } from "../endpoint.ts";

describe("telemetry endpoint gate", () => {
  it("passes a worker whose endpoint is empty", () => {
    expect(endpointProblems([["background.js", 'const a="ww-endpoint:",b="ww-endpoint:".slice(a.length);']])).toEqual([]);
  });
  it("fails a worker that carries an endpoint", () => {
    expect(endpointProblems([["background.js", "const a='ww-endpoint:https://stats.example/v1';"]])).toHaveLength(1);
  });
  it("fails a build without the marker", () => {
    expect(endpointProblems([["background.js", "fetch(x)"]])).toHaveLength(1);
  });
});
