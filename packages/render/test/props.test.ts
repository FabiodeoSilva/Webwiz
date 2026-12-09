// Prop images load only from Wikimedia's own media hosts (CLAUDE.md Rule 12): exact
// hosts, over https.
import { describe, expect, it } from "vitest";
import { isImageUrl } from "../src/index.js";

describe("isImageUrl", () => {
  it("accepts upload. and thumb.wikimedia.org over https", () => {
    expect(isImageUrl("https://upload.wikimedia.org/wikipedia/commons/a/a1/Cafe.png")).toBe(true);
    expect(isImageUrl("https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1e/T.JPG/250px-T.JPG?utm_source=x")).toBe(true);
  });
  it("refuses other hosts, look-alikes, http and junk", () => {
    expect(isImageUrl("http://thumb.wikimedia.org/a.png")).toBe(false);
    expect(isImageUrl("https://thumb.wikimedia.org.evil.example/a.png")).toBe(false);
    expect(isImageUrl("https://evil.example/thumb.wikimedia.org/a.png")).toBe(false);
    expect(isImageUrl("https://commons.wikimedia.org/a.png")).toBe(false);
    expect(isImageUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isImageUrl("not a url")).toBe(false);
  });
});
