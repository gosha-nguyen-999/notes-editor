import { describe, expect, it } from "vitest";
import {
  listBackspace,
  listEnter,
  listIndent,
  listOutdent,
  parseListItem,
  type TextState,
} from "../src/editor/lists";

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
const U = "  ";
const enter = (s: string) => show(listEnter(parse(s), U));
const tab = (s: string) => show(listIndent(parse(s), U));
const shiftTab = (s: string) => show(listOutdent(parse(s), U));
const backspace = (s: string) => show(listBackspace(parse(s), U));

describe("parseListItem", () => {
  it("reads bullets, numbers and checkboxes", () => {
    expect(parseListItem("- a")).toEqual({ indent: 0, marker: "-", checkbox: null, contentStart: 2, number: null, delim: null });
    expect(parseListItem("    * a")).toMatchObject({ indent: 4, marker: "*", contentStart: 6 });
    expect(parseListItem("12) a")).toMatchObject({ marker: "12)", number: 12, delim: ")", contentStart: 4 });
    expect(parseListItem("- [x] done")).toMatchObject({ marker: "-", checkbox: "[x]", contentStart: 6 });
    expect(parseListItem("- [ ] ")).toMatchObject({ checkbox: "[ ]", contentStart: 6 });
    expect(parseListItem("-")).toMatchObject({ marker: "-", contentStart: 1 });
  });

  it("is null for other lines", () => {
    expect(parseListItem("text")).toBe(null);
    expect(parseListItem("-text")).toBe(null);
    expect(parseListItem("1.5 apples")).toBe(null);
    expect(parseListItem("# heading")).toBe(null);
    expect(parseListItem("")).toBe(null);
  });
});

describe("listEnter", () => {
  it("continues a bullet list, splitting the text at the cursor", () => {
    expect(enter("- abc|")).toBe("- abc\n- |");
    expect(enter("- ab|c")).toBe("- ab\n- |c");
    expect(enter("  * x|")).toBe("  * x\n  * |");
  });

  it("continues a checklist with an empty box", () => {
    expect(enter("- [x] done|")).toBe("- [x] done\n- [ ] |");
  });

  it("continues a numbered list and renumbers the items after it", () => {
    expect(enter("1. a|\n2. b")).toBe("1. a\n2. |\n3. b");
    expect(enter("3) a|")).toBe("3) a\n4) |");
    expect(enter("1. a|\n  1. x\n2. b")).toBe("1. a\n2. |\n  1. x\n3. b");
  });

  it("on an empty item: outdents a nested one, ends the list at the top level", () => {
    expect(enter("- a\n  - |")).toBe("- a\n- |");
    expect(enter("- a\n- |")).toBe("- a\n|");
    expect(enter("- [ ] |")).toBe("|");
  });

  it("is not handled on other lines, inside the marker, or with a selection", () => {
    expect(enter("abc|")).toBe(null);
    expect(enter("-| a")).toBe(null);
    expect(enter("- {a}b")).toBe(null);
  });
});

describe("listIndent (Tab)", () => {
  it("indents an item under the one above, keeping the cursor on the same text", () => {
    expect(tab("- a\n- b|")).toBe("- a\n  - b|");
    expect(tab("- a\n- [ ] b|")).toBe("- a\n  - [ ] b|");
  });

  it("moves the item's children with it", () => {
    expect(tab("- a\n- b|\n  - c\n- d")).toBe("- a\n  - b|\n    - c\n- d");
  });

  it("indents every selected item", () => {
    expect(tab("- a\n- {b\n- c}")).toBe("- a\n  - {b\n  - c}");
  });

  it("does nothing for the first item, an item already deeper than the one above, or plain text", () => {
    expect(tab("- a|")).toBe(null);
    expect(tab("- a\n  - b\n    - c|")).toBe(null);
    expect(tab("text|")).toBe(null);
    expect(tab("text\n- a|")).toBe(null);
  });

  it("starts a new numbered sub-list at 1 and renumbers the list it left", () => {
    expect(tab("1. a\n2. b|\n3. c")).toBe("1. a\n  1. b|\n2. c");
  });
});

describe("listOutdent (Shift+Tab)", () => {
  it("outdents an item, keeping the cursor on the same text", () => {
    expect(shiftTab("- a\n  - b|")).toBe("- a\n- b|");
  });

  it("moves the item's children with it", () => {
    expect(shiftTab("- a\n  - b|\n    - c\n- d")).toBe("- a\n- b|\n  - c\n- d");
  });

  it("does nothing at the top level or on plain text", () => {
    expect(shiftTab("- a|")).toBe(null);
    expect(shiftTab("text|")).toBe(null);
  });

  it("renumbers the list the item joins", () => {
    expect(shiftTab("1. a\n  1. b|\n2. c")).toBe("1. a\n2. b|\n3. c");
  });
});

describe("listBackspace", () => {
  it("right after the marker: outdents a nested item", () => {
    expect(backspace("- a\n  - |b")).toBe("- a\n- |b");
  });

  it("right after the marker at the top level: removes the marker (and checkbox)", () => {
    expect(backspace("- |a")).toBe("|a");
    expect(backspace("- [ ] |a")).toBe("|a");
    expect(backspace("1. |a")).toBe("|a");
  });

  it("is not handled elsewhere", () => {
    expect(backspace("- a|")).toBe(null);
    expect(backspace("-| a")).toBe(null);
    expect(backspace("text|")).toBe(null);
    expect(backspace("- {a}")).toBe(null);
  });
});
