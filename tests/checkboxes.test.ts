import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { findCheckboxes, toggleCheckboxes } from "../src/editor/checkboxes";
import { markdownExtension } from "../src/editor/md-style";

const boxes = (doc: string) => findCheckboxes(EditorState.create({ doc, extensions: [markdownExtension()] }));

describe("findCheckboxes", () => {
  it("finds ticked and unticked boxes with the range of their text", () => {
    const doc = "- [ ] a\n  - [x] bb\n* [X] c\n1. [ ] num";
    expect(boxes(doc)).toEqual([
      { from: 2, to: 5, checked: false, textFrom: 6, textTo: 7 },
      { from: 12, to: 15, checked: true, textFrom: 16, textTo: 18 },
      { from: 21, to: 24, checked: true, textFrom: 25, textTo: 26 },
      { from: 30, to: 33, checked: false, textFrom: 34, textTo: 37 },
    ]);
  });

  it("includes an item with no text yet, as Enter leaves it", () => {
    expect(boxes("- [ ] ")).toEqual([{ from: 2, to: 5, checked: false, textFrom: 6, textTo: 6 }]);
  });

  it("skips plain items, text that only looks like a box, and fenced code", () => {
    const doc = "- plain\n\n[ ] not a list\n\n```\n- [ ] in code\n```\n- [ ] real";
    const found = boxes(doc);
    expect(found).toHaveLength(1);
    expect(doc.slice(found[0].textFrom, found[0].textTo)).toBe("real");
  });
});

describe("toggleCheckboxes", () => {
  const toggle = (doc: string, from: number, to = from) => toggleCheckboxes({ doc, from, to });

  it("ticks and unticks the box on the cursor's line, keeping the cursor", () => {
    expect(toggle("- [ ] a\n- [ ] b", 9)).toEqual({ doc: "- [ ] a\n- [x] b", from: 9, to: 9 });
    expect(toggle("- [x] a", 7)).toEqual({ doc: "- [ ] a", from: 7, to: 7 });
    expect(toggle("- [X] a", 0)).toEqual({ doc: "- [ ] a", from: 0, to: 0 });
  });

  it("with a selection: ticks all if any is unticked, otherwise unticks all", () => {
    expect(toggle("- [x] a\n- [ ] b\n- c\n- [x] d", 0, 25)?.doc).toBe("- [x] a\n- [x] b\n- c\n- [x] d");
    expect(toggle("- [x] a\n- [X] b", 0, 13)?.doc).toBe("- [ ] a\n- [ ] b");
  });

  it("only touches lines in the selection", () => {
    expect(toggle("- [ ] a\n- [ ] b\n- [ ] c", 8, 9)?.doc).toBe("- [ ] a\n- [x] b\n- [ ] c");
  });

  it("is null when no line in the selection has a box", () => {
    expect(toggle("- a\ntext", 2, 6)).toBe(null);
    expect(toggle("", 0)).toBe(null);
  });
});
