import { describe, expect, it } from "vitest";
import { TOOLBAR_ITEMS, keyboardInset, toolbarState } from "../src/editor/toolbar";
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
const state = (s: string) => toolbarState(parse(s));

describe("TOOLBAR_ITEMS", () => {
  it("lists the buttons in order", () => {
    expect(TOOLBAR_ITEMS).toEqual(["outdent", "indent", "checkbox", "bold", "link", "toggle", "undo"]);
  });
});

describe("toolbarState", () => {
  it("knows when the cursor is on a list item, and whether it can go out a level", () => {
    expect(state("plain| text")).toMatchObject({ inList: false, canOutdent: false, isCheck: false });
    expect(state("- it|em")).toMatchObject({ inList: true, canOutdent: false, isCheck: false });
    expect(state("- a\n  1. ne|sted")).toMatchObject({ inList: true, canOutdent: true });
  });

  it("knows a checkbox item, checked or not", () => {
    expect(state("- [ ] to|do").isCheck).toBe(true);
    expect(state("x\n  - [x] do|ne").isCheck).toBe(true);
  });

  it("knows when the cursor or selection is inside bold text on the line", () => {
    expect(state("a **bo|ld** b").inBold).toBe(true);
    expect(state("a **{bold}** b").inBold).toBe(true);
    expect(state("a **bold** |b").inBold).toBe(false);
    expect(state("a |**bold** b").inBold).toBe(false);
    expect(state("**one** and **t|wo**").inBold).toBe(true);
    expect(state("**one** a|nd **two**").inBold).toBe(false);
    expect(state("**a\nb|**").inBold).toBe(false);
  });

  it("knows a toggle title line", () => {
    expect(state("<details>\n<summary>Ide|as</summary>\n\nx\n\n</details>").inToggleTitle).toBe(true);
    expect(state("<details>\n<summary>Ideas</summary>\n\nx|\n\n</details>").inToggleTitle).toBe(false);
  });

  it("uses the line of the selection start", () => {
    expect(state("- {a\nb}").inList).toBe(true);
    expect(state("{b\n- a}").inList).toBe(false);
  });
});

describe("keyboardInset", () => {
  it("is the part of the window the keyboard covers", () => {
    expect(keyboardInset(800, 800, 0)).toBe(0);
    expect(keyboardInset(800, 480, 0)).toBe(320);
    expect(keyboardInset(800, 480, 20.4)).toBe(300);
    expect(keyboardInset(800, 820, 0)).toBe(0);
  });
});
