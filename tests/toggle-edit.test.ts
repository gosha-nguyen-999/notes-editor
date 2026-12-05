import { describe, expect, it } from "vitest";
import type { TextState } from "../src/editor/lists";
import { encodeTitle, removeToggle, setToggleDefault, toggleAt, wrapInToggle } from "../src/editor/toggle-edit";
import { findToggles } from "../src/editor/toggles";

// "|" marks the cursor; "{" and "}" mark a selection.
const parse = (s: string): TextState => {
  if (s.includes("|")) {
    const pos = s.indexOf("|");
    return { doc: s.replace("|", ""), from: pos, to: pos };
  }
  const from = s.indexOf("{");
  const to = s.indexOf("}") - 1;
  return { doc: s.replace("{", "").replace("}", ""), from, to };
};
const show = (r: TextState | null): string | null => {
  if (r === null) return null;
  if (r.from === r.to) return r.doc.slice(0, r.from) + "|" + r.doc.slice(r.from);
  return r.doc.slice(0, r.from) + "{" + r.doc.slice(r.from, r.to) + "}" + r.doc.slice(r.to);
};

const TOGGLE = "<details>\n<summary>Ideas</summary>\n\n- one\n- two\n\n</details>";

describe("wrapInToggle (Ctrl+Shift+.)", () => {
  it("turns the cursor's line into the title of a new toggle, with the cursor inside it", () => {
    expect(show(wrapInToggle(parse("before\nIde|as\nafter")))).toBe(
      "before\n<details>\n<summary>Ideas</summary>\n\n|\n\n</details>\nafter",
    );
  });

  it("uses the first selected line as the title and the rest as the content, selected", () => {
    expect(show(wrapInToggle(parse("{Ideas\n- one\n- two}")))).toBe(TOGGLE.replace("- one\n- two", "{- one\n- two}"));
  });

  it("gives an empty title for an empty line, trims the title, and escapes HTML in it", () => {
    expect(wrapInToggle(parse("|")).doc).toBe("<details>\n<summary></summary>\n\n\n\n</details>");
    expect(wrapInToggle(parse("  A & <b> |")).doc).toContain("<summary>A &amp; &lt;b&gt;</summary>");
  });

  it("makes a toggle that findToggles reads back, also nested inside another one", () => {
    const once = wrapInToggle(parse("{Outer\nInner\nx}")).doc;
    const lines = once.split("\n");
    const innerFrom = once.indexOf("Inner");
    const twice = wrapInToggle({ doc: once, from: innerFrom, to: innerFrom + "Inner\nx".length }).doc;
    expect(findToggles(twice).map((t) => [t.title, t.depth])).toEqual([
      ["Outer", 0],
      ["Inner", 1],
    ]);
    expect(lines[0]).toBe("<details>");
  });
});

describe("toggleAt", () => {
  it("finds the innermost toggle around a line", () => {
    const doc = "<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\nx\n\n</details>\n\n</details>";
    expect(toggleAt(doc, 7)?.title).toBe("Inner");
    expect(toggleAt(doc, 2)?.title).toBe("Outer");
    expect(toggleAt(doc, 11)?.title).toBe("Outer");
    expect(toggleAt("plain", 1)).toBe(null);
  });
});

describe("removeToggle", () => {
  it("keeps the title as a normal line and the content, dropping the tags and their blank lines", () => {
    expect(show(removeToggle(parse(`a\n${TOGGLE.replace("- one", "- o|ne")}\nb`), 4))).toBe("a\nIdeas\n- o|ne\n- two\nb");
  });

  it("decodes the title and works on a toggle without blank lines", () => {
    const doc = "<details open>\n<summary>A &amp; B</summary>\nx\n</details>";
    expect(removeToggle({ doc, from: 0, to: 0 }, 2)?.doc).toBe("A & B\nx");
  });

  it("removes only the innermost toggle", () => {
    const doc = "<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\nx\n\n</details>\n\n</details>";
    const r = removeToggle({ doc, from: 0, to: 0 }, 7)!;
    expect(r.doc).toBe("<details>\n<summary>Outer</summary>\n\nInner\nx\n\n</details>");
    expect(findToggles(r.doc).map((t) => t.title)).toEqual(["Outer"]);
  });

  it("is null outside a toggle", () => {
    expect(removeToggle(parse("plain|"), 1)).toBe(null);
  });
});

describe("setToggleDefault", () => {
  it("switches between <details> and <details open>, and nothing else", () => {
    const opened = setToggleDefault(parse(TOGGLE.replace("- one", "- one|")), 4, true)!;
    expect(show(opened)).toBe(TOGGLE.replace("<details>", "<details open>").replace("- one", "- one|"));
    expect(findToggles(opened.doc)[0].defaultOpen).toBe(true);
    const closed = setToggleDefault(opened, 1, false)!;
    expect(show(closed)).toBe(TOGGLE.replace("- one", "- one|"));
  });

  it("is null outside a toggle", () => {
    expect(setToggleDefault(parse("x|"), 1, true)).toBe(null);
  });
});

describe("encodeTitle", () => {
  it("escapes &, < and >", () => {
    expect(encodeTitle("a & <b>")).toBe("a &amp; &lt;b&gt;");
  });
});
