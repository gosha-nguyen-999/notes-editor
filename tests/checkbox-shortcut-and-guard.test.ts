/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import {
  checkboxAtomicRange,
  checkboxSafeInputChange,
  checkboxShortcutChange,
} from "../src/editor/checkboxes";
import checkboxesSource from "../src/editor/checkboxes.ts?raw";

function applyEdit(
  line: string,
  edit: { from: number; to: number; insert: string; cursor: number } | null,
): { line: string; cursor: number } | null {
  if (!edit) return null;
  return {
    line: line.slice(0, edit.from) + edit.insert + line.slice(edit.to),
    cursor: edit.cursor,
  };
}

describe("checkboxShortcutChange (Notion [] + Space shortcut)", () => {
  it("converts [] + Space at start of line or after indentation into a checkbox", () => {
    expect(applyEdit("[]", checkboxShortcutChange(0, "[]", 2, 2, " "))).toEqual({
      line: "- [ ] ",
      cursor: 6,
    });

    expect(
      applyEdit("  []", checkboxShortcutChange(0, "  []", 4, 4, " ")),
    ).toEqual({
      line: "  - [ ] ",
      cursor: 8,
    });

    expect(
      applyEdit("\t[]", checkboxShortcutChange(0, "\t[]", 3, 3, " ")),
    ).toEqual({
      line: "\t- [ ] ",
      cursor: 7,
    });

    // Works when inserting [] + Space before existing text on the line
    expect(
      applyEdit(
        "[]Buy milk",
        checkboxShortcutChange(0, "[]Buy milk", 2, 2, " "),
      ),
    ).toEqual({
      line: "- [ ] Buy milk",
      cursor: 6,
    });
  });

  it("converts [ ] + Space, [x] + Space, - [] + Space, and 1. [] + Space", () => {
    expect(
      applyEdit("[ ]", checkboxShortcutChange(0, "[ ]", 3, 3, " ")),
    ).toEqual({
      line: "- [ ] ",
      cursor: 6,
    });

    expect(
      applyEdit("[x]", checkboxShortcutChange(0, "[x]", 3, 3, " ")),
    ).toEqual({
      line: "- [x] ",
      cursor: 6,
    });

    expect(
      applyEdit("[X]", checkboxShortcutChange(0, "[X]", 3, 3, " ")),
    ).toEqual({
      line: "- [x] ",
      cursor: 6,
    });

    expect(
      applyEdit("- []", checkboxShortcutChange(0, "- []", 4, 4, " ")),
    ).toEqual({
      line: "- [ ] ",
      cursor: 6,
    });

    expect(
      applyEdit("1. []", checkboxShortcutChange(0, "1. []", 5, 5, " ")),
    ).toEqual({
      line: "1. [ ] ",
      cursor: 7,
    });
  });

  it("respects non-zero lineFrom offsets and ignores mid-line or non-space input", () => {
    expect(checkboxShortcutChange(10, "[]", 12, 12, " ")).toEqual({
      from: 10,
      to: 12,
      insert: "- [ ] ",
      cursor: 16,
    });

    expect(checkboxShortcutChange(0, "hello []", 8, 8, " ")).toBeNull();
    expect(checkboxShortcutChange(0, "[]", 2, 2, "a")).toBeNull();
    expect(checkboxShortcutChange(0, "[]", 1, 2, " ")).toBeNull();
  });
});

describe("checkboxSafeInputChange (unbreakable checkbox prefix)", () => {
  it("redirects typing before or inside the checkbox prefix to contentStart", () => {
    // Cursor at col 0 (left of `- [ ] Buy milk`)
    expect(
      applyEdit(
        "- [ ] Buy milk",
        checkboxSafeInputChange(0, "- [ ] Buy milk", 0, 0, "a"),
      ),
    ).toEqual({
      line: "- [ ] aBuy milk",
      cursor: 7,
    });

    // Cursor at pos 5 (between `]` and ` `)
    expect(
      applyEdit(
        "- [ ] Buy milk",
        checkboxSafeInputChange(0, "- [ ] Buy milk", 5, 5, "a"),
      ),
    ).toEqual({
      line: "- [ ] aBuy milk",
      cursor: 7,
    });

    // Indented checkbox with cursor before `- [x]`
    expect(
      applyEdit(
        "  - [x] Done",
        checkboxSafeInputChange(0, "  - [x] Done", 2, 2, "x"),
      ),
    ).toEqual({
      line: "  - [x] xDone",
      cursor: 9,
    });
  });

  it("auto-inserts missing trailing space on a bare checkbox without breaking it", () => {
    expect(
      applyEdit("- [ ]", checkboxSafeInputChange(0, "- [ ]", 5, 5, "a")),
    ).toEqual({
      line: "- [ ] a",
      cursor: 7,
    });

    expect(
      applyEdit("- [ ]", checkboxSafeInputChange(0, "- [ ]", 5, 5, " ")),
    ).toEqual({
      line: "- [ ] ",
      cursor: 6,
    });
  });

  it("does not interfere with normal editing at or after contentStart, newlines, or non-checkbox lines", () => {
    expect(checkboxSafeInputChange(0, "- [ ] Buy milk", 6, 6, "a")).toBeNull();
    expect(checkboxSafeInputChange(0, "- [ ] Buy milk", 10, 10, "a")).toBeNull();
    expect(checkboxSafeInputChange(0, "- [ ] Buy milk", 0, 0, "\n")).toBeNull();
    expect(checkboxSafeInputChange(0, "- plain bullet", 0, 0, "a")).toBeNull();
    expect(checkboxSafeInputChange(0, "plain line", 0, 0, "a")).toBeNull();
  });
});

describe("checkboxAtomicRange & checkboxExtension wiring", () => {
  it("covers the checkbox widget plus its required trailing space", () => {
    expect(checkboxAtomicRange(0, "- [ ] Buy milk")).toEqual({
      from: 0,
      to: 6,
    });
    expect(checkboxAtomicRange(10, "  - [x] Nested")).toEqual({
      from: 12,
      to: 18,
    });
    expect(checkboxAtomicRange(0, "1. [ ] Numbered")).toEqual({
      from: 3,
      to: 7,
    });
    expect(checkboxAtomicRange(0, "- [ ]")).toEqual({
      from: 0,
      to: 5,
    });
    expect(checkboxAtomicRange(0, "- plain")).toBeNull();
  });

  it("checkboxExtension wires atomicRanges and inputHandler", () => {
    expect(checkboxesSource).toContain("atomicRanges");
    expect(checkboxesSource).toContain("inputHandler");
    expect(checkboxesSource).toContain("checkboxShortcutChange");
    expect(checkboxesSource).toContain("checkboxSafeInputChange");
  });
});
