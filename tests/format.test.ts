import { describe, expect, it } from "vitest";
import {
  formatDate,
  insertDate,
  moveItem,
  setHeading,
  setListType,
  toggleInline,
} from "../src/editor/format";
import type { TextState } from "../src/editor/lists";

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

describe("toggleInline", () => {
  const bold = (s: string) => show(toggleInline(parse(s), "**"));
  const italic = (s: string) => show(toggleInline(parse(s), "*"));
  const strike = (s: string) => show(toggleInline(parse(s), "~~"));

  it("wraps the selection and keeps it on the same text", () => {
    expect(bold("a {word} b")).toBe("a **{word}** b");
    expect(italic("a {word} b")).toBe("a *{word}* b");
    expect(strike("a {word} b")).toBe("a ~~{word}~~ b");
  });

  it("leaves spaces at the edges of the selection outside the marks", () => {
    expect(bold("a{ word }b")).toBe("a **{word}** b");
  });

  it("removes the marks when the selection is already wrapped (marks outside or inside it)", () => {
    expect(bold("a **{word}** b")).toBe("a {word} b");
    expect(bold("a {**word**} b")).toBe("a {word} b");
    expect(strike("~~{x}~~")).toBe("{x}");
  });

  it("tells bold and italic apart", () => {
    expect(italic("**{word}**")).toBe("***{word}***");
    expect(bold("*{word}*")).toBe("***{word}***");
    expect(italic("***{word}***")).toBe("**{word}**");
    expect(bold("***{word}***")).toBe("*{word}*");
  });

  it("with no selection, inserts a pair of marks with the cursor between them", () => {
    expect(bold("a |b")).toBe("a **|**b");
    expect(strike("|")).toBe("~~|~~");
  });

  it("does nothing for a selection over several lines", () => {
    expect(bold("{a\nb}")).toBe(null);
  });
});

describe("setHeading", () => {
  const h = (s: string, level: 0 | 1 | 2 | 3) => show(setHeading(parse(s), level));

  it("makes the cursor's line a heading, or normal text with 0, keeping the cursor on the same text", () => {
    expect(h("Ti|tle", 1)).toBe("# Ti|tle");
    expect(h("# Ti|tle", 2)).toBe("## Ti|tle");
    expect(h("#### Ti|tle", 3)).toBe("### Ti|tle");
    expect(h("## Ti|tle", 0)).toBe("Ti|tle");
    expect(h("Ti|tle", 0)).toBe("Ti|tle");
  });

  it("changes every selected line but leaves list items alone", () => {
    expect(h("{a\n- b\nc}", 2)).toBe("{## a\n- b\n## c}");
  });
});

describe("setListType", () => {
  const lt = (s: string, t: "bullet" | "number" | "check") => show(setListType(parse(s), t));

  it("turns text into a list item", () => {
    expect(lt("bu|y milk", "bullet")).toBe("- bu|y milk");
    expect(lt("bu|y milk", "check")).toBe("- [ ] bu|y milk");
    expect(lt("bu|y milk", "number")).toBe("1. bu|y milk");
    expect(lt("## Hea|d", "bullet")).toBe("- Hea|d");
  });

  it("changes the kind of an item, keeping its indent", () => {
    expect(lt("- a\n  - b|", "check")).toBe("- a\n  - [ ] b|");
    expect(lt("  1. b|", "bullet")).toBe("  - b|");
    expect(lt("- [x] do|ne", "bullet")).toBe("- do|ne");
  });

  it("numbers selected lines from 1, per indent level, and skips blank lines", () => {
    expect(lt("{a\nb\n\nc}", "number")).toBe("{1. a\n2. b\n\n3. c}");
    expect(lt("{- a\n  - b\n  - c\n- d}", "number")).toBe("{1. a\n  1. b\n  2. c\n2. d}");
  });

  it("turns items back into plain text when every selected line already is that kind", () => {
    expect(lt("- {a\n- b}", "bullet")).toBe("{a\nb}");
    expect(lt("  - [ ] b|", "check")).toBe("b|");
  });
});

describe("dates", () => {
  it("formats the local date as YYYY-MM-DD", () => {
    expect(formatDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(formatDate(new Date(2026, 11, 31, 0, 1))).toBe("2026-12-31");
  });

  it("replaces the selection with the date and puts the cursor after it", () => {
    expect(show(insertDate(parse("Due: |"), new Date(2026, 11, 6)))).toBe("Due: 2026-12-06|");
    expect(show(insertDate(parse("Due: {today}."), new Date(2026, 11, 6)))).toBe("Due: 2026-12-06|.");
  });
});

describe("moveItem (Alt+↑ / Alt+↓)", () => {
  const up = (s: string) => show(moveItem(parse(s), -1));
  const down = (s: string) => show(moveItem(parse(s), 1));

  it("swaps an item with its sibling, children included, keeping the cursor on the same text", () => {
    expect(up("- a\n- b|")).toBe("- b|\n- a");
    expect(down("- a|\n  - a1\n- b\n  - b1")).toBe("- b\n  - b1\n- a|\n  - a1");
    expect(up("- a\n  - a1\n- b|\n  - b1")).toBe("- b|\n  - b1\n- a\n  - a1");
  });

  it("moves a nested item only among its siblings", () => {
    expect(down("- p\n  - x|\n  - y\n- q")).toBe("- p\n  - y\n  - x|\n- q");
    expect(down("- p\n  - x\n  - y|\n- q")).toBe("- p\n  - x\n  - y|\n- q");
    expect(up("- p\n  - x|\n  - y")).toBe("- p\n  - x|\n  - y");
  });

  it("stays put at the start or end of a list", () => {
    expect(up("- a|\n- b")).toBe("- a|\n- b");
    expect(down("- a\n- b|")).toBe("- a\n- b|");
    expect(down("- a|\n\n- b")).toBe("- a|\n\n- b");
  });

  it("keeps a numbered list in order", () => {
    expect(up("1. a\n2. b|")).toBe("1. b|\n2. a");
  });

  it("is not handled on lines that aren't list items", () => {
    expect(up("text\nmore|")).toBe(null);
  });
});
