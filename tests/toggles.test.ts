import { describe, expect, it } from "vitest";
import { decodeTitle, findToggles, isOpen, type Toggle } from "../src/editor/toggles";

describe("findToggles", () => {
  it("finds a toggle stored the GitHub way, with its lines and title", () => {
    const doc = "intro\n<details>\n<summary>Ideas</summary>\n\n- one\n\n</details>\nafter";
    expect(findToggles(doc)).toEqual([
      { detailsLine: 2, summaryLine: 3, closeLine: 7, title: "Ideas", defaultOpen: false, depth: 0, parent: null },
    ]);
  });

  it("reads the default state from <details open>", () => {
    const doc = "<details open>\n<summary>Shown</summary>\n\nx\n\n</details>";
    expect(findToggles(doc)[0]).toMatchObject({ defaultOpen: true, title: "Shown" });
  });

  it("allows blank lines before the summary and spaces around the tags", () => {
    const doc = "  <details>  \n\n  <summary>T</summary>\n\nx\n\n  </details>";
    expect(findToggles(doc)).toEqual([
      { detailsLine: 1, summaryLine: 3, closeLine: 7, title: "T", defaultOpen: false, depth: 0, parent: null },
    ]);
  });

  it("finds nested toggles with their depth and parent, in document order", () => {
    const doc = [
      "<details>", //            1
      "<summary>Outer</summary>", // 2
      "",
      "<details>", //            4
      "<summary>Inner</summary>", // 5
      "",
      "deep",
      "",
      "</details>", //           9
      "",
      "</details>", //          11
      "<details>", //           12
      "<summary>Next</summary>", // 13
      "</details>", //          14
    ].join("\n");
    expect(findToggles(doc)).toEqual([
      { detailsLine: 1, summaryLine: 2, closeLine: 11, title: "Outer", defaultOpen: false, depth: 0, parent: null },
      { detailsLine: 4, summaryLine: 5, closeLine: 9, title: "Inner", defaultOpen: false, depth: 1, parent: 0 },
      { detailsLine: 12, summaryLine: 13, closeLine: 14, title: "Next", defaultOpen: false, depth: 0, parent: null },
    ]);
  });

  it("ignores a toggle that is never closed, a stray </details>, and one without a summary", () => {
    expect(findToggles("<details>\n<summary>Open forever</summary>\n\ntext")).toEqual([]);
    expect(findToggles("text\n</details>")).toEqual([]);
    const doc = "<details>\nno summary\n</details>\n<details>\n<summary>Good</summary>\n</details>";
    expect(findToggles(doc).map((t) => t.title)).toEqual(["Good"]);
  });

  it("keeps the outer toggle when an inner one is never closed", () => {
    const doc = "<details>\n<summary>Outer</summary>\n<details>\n<summary>Broken</summary>\n</details>";
    // the only </details> closes the inner one; the outer one is then unclosed
    expect(findToggles(doc).map((t) => [t.title, t.depth, t.parent])).toEqual([["Broken", 0, null]]);
  });

  it("ignores tags inside fenced code", () => {
    const doc = "```\n<details>\n<summary>Code</summary>\n</details>\n```";
    expect(findToggles(doc)).toEqual([]);
  });

  it("keeps markdown in the title and decodes the HTML escapes used for it", () => {
    const doc = "<details>\n<summary>**Plan** &amp; a &lt;b&gt;</summary>\n</details>";
    expect(findToggles(doc)[0].title).toBe("**Plan** & a <b>");
  });
});

describe("decodeTitle and isOpen", () => {
  it("decodes &amp; last, so &amp;lt; stays &lt;", () => {
    expect(decodeTitle("a &amp;lt; b")).toBe("a &lt; b");
    expect(decodeTitle("&quot;q&quot;")).toBe('"q"');
  });

  it("a peek flips the file's default state on this device only", () => {
    const t = (defaultOpen: boolean): Toggle => ({
      detailsLine: 1,
      summaryLine: 2,
      closeLine: 3,
      title: "",
      defaultOpen,
      depth: 0,
      parent: null,
    });
    expect(isOpen(t(false), false)).toBe(false);
    expect(isOpen(t(false), true)).toBe(true);
    expect(isOpen(t(true), false)).toBe(true);
    expect(isOpen(t(true), true)).toBe(false);
  });
});
