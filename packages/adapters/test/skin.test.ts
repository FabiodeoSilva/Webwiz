import { findPage, pageHtml } from "@webwiz/test-fixtures";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { skinOf } from "../src/index.js";

const parse = (html: string) => new new Window().DOMParser().parseFromString(html, "text/html") as unknown as Document;

describe("skinOf", () => {
  it("reads Vector 2022 on a captured page, whose body also says skin-vector", () => {
    expect(skinOf(parse(pageHtml(findPage("Toaster")!)))).toBe("vector-2022");
  });

  it.each([
    ["skin-vector", "vector"],
    ["skin-minerva skin--responsive", "minerva"],
    ["skin-monobook", "monobook"],
    ["skin-timeless", "timeless"],
    ["skin-cologneblue", "other"],
    ["", "other"],
  ])("reads %j as %s", (classes, skin) => {
    expect(skinOf(parse(`<body class="${classes}"><p>x</p></body>`))).toBe(skin);
  });
});
