import { describe, expect, it } from "vitest";
import {
  FoldStateStore,
  MAX_FOLD_PAGES,
  emptyFoldState,
  foldsOf,
  forgetFolds,
  parseFoldState,
  pruneFolds,
  remapFolds,
  serializeFoldState,
  setPageFolds,
} from "../src/core/fold-state";
import { MemoryFileSystem } from "../src/core/memory-fs";
import type { TreeNode } from "../src/core/pages";
import {
  NEAR,
  foldRangeAt,
  headingFoldRange,
  listFoldRange,
  makeFoldKeys,
  resolveFoldKeys,
} from "../src/editor/folding";

// The folded text, for readable expectations.
const folded = (doc: string, r: { from: number; to: number } | null) => (r ? doc.slice(r.from, r.to) : null);

describe("headingFoldRange", () => {
  const doc = "# A\nintro\n## B\nb text\n\n## C\nc text\n# D\nd";

  it("folds from the end of the heading line to the end of its section, without trailing blank lines", () => {
    expect(folded(doc, headingFoldRange(doc, 3))).toBe("\nb text");
    expect(folded(doc, headingFoldRange(doc, 6))).toBe("\nc text");
    expect(folded(doc, headingFoldRange(doc, 1))).toBe("\nintro\n## B\nb text\n\n## C\nc text");
    expect(folded(doc, headingFoldRange(doc, 8))).toBe("\nd");
  });

  it("is null for a heading with nothing under it, and for other lines", () => {
    expect(headingFoldRange("# A\n\n# B", 1)).toBe(null);
    expect(headingFoldRange(doc, 2)).toBe(null);
    expect(headingFoldRange(doc, 99)).toBe(null);
  });

  it("ignores # lines inside fenced code", () => {
    const d = "# A\n```\n# not a heading\n```\nafter\n# B";
    expect(folded(d, headingFoldRange(d, 1))).toBe("\n```\n# not a heading\n```\nafter");
    expect(headingFoldRange(d, 3)).toBe(null);
  });
});

describe("listFoldRange", () => {
  const doc = "- a\n  - a1\n    - a2\n  - a3\n- b\n- c\n  text under c\n\n  - after blank";

  it("folds an item's children", () => {
    expect(folded(doc, listFoldRange(doc, 1))).toBe("\n  - a1\n    - a2\n  - a3");
    expect(folded(doc, listFoldRange(doc, 2))).toBe("\n    - a2");
    expect(folded(doc, listFoldRange(doc, 6))).toBe("\n  text under c");
  });

  it("is null for an item without children, and for other lines", () => {
    expect(listFoldRange(doc, 5)).toBe(null);
    expect(listFoldRange(doc, 7)).toBe(null);
    expect(listFoldRange("text\n  more", 1)).toBe(null);
  });
});

describe("foldRangeAt", () => {
  it("uses the heading section on a heading and the children on a list item", () => {
    const doc = "# H\n- a\n  - b";
    expect(folded(doc, foldRangeAt(doc, 1))).toBe("\n- a\n  - b");
    expect(folded(doc, foldRangeAt(doc, 2))).toBe("\n  - b");
    expect(foldRangeAt(doc, 3)).toBe(null);
  });
});

describe("fold keys", () => {
  it("remember each folded line by number and text", () => {
    expect(makeFoldKeys("# A\nx\n# B", [3, 1, 3, 9])).toEqual([
      { line: 1, text: "# A" },
      { line: 3, text: "# B" },
    ]);
  });

  it("find the same lines again, also after lines were added or removed above", () => {
    const keys = [
      { line: 1, text: "# A" },
      { line: 3, text: "# B" },
    ];
    expect(resolveFoldKeys("# A\nx\n# B", keys)).toEqual([1, 3]);
    expect(resolveFoldKeys("new\nnew\n# A\nx\n# B", keys)).toEqual([3, 5]);
    expect(resolveFoldKeys("# B", keys)).toEqual([1]);
  });

  it("pick the nearest matching line, earlier on a tie, within NEAR lines", () => {
    expect(NEAR).toBe(50);
    expect(resolveFoldKeys("- x\n- x\n- y\n- x", [{ line: 3, text: "- x" }])).toEqual([2]);
    const far = Array(60).fill("filler").join("\n") + "\n# A";
    expect(resolveFoldKeys(far, [{ line: 1, text: "# A" }])).toEqual([]);
  });
});

describe("fold state", () => {
  const k = (line: number, text: string) => ({ line, text });

  it("starts empty and round-trips", () => {
    expect(emptyFoldState()).toEqual({ version: 1, pages: [] });
    const s = setPageFolds(emptyFoldState(), "Work", [k(1, "# A")]);
    expect(parseFoldState(serializeFoldState(s))).toEqual(s);
  });

  it("parses broken files as empty and drops bad entries", () => {
    expect(parseFoldState(null)).toEqual(emptyFoldState());
    expect(parseFoldState("nope")).toEqual(emptyFoldState());
    const text = JSON.stringify({
      version: 1,
      pages: [
        { path: "A", keys: [{ line: 1, text: "# A" }, { line: 0, text: "x" }, { line: 2 }] },
        { path: "A", keys: [{ line: 5, text: "dup" }] },
        { path: "", keys: [{ line: 1, text: "x" }] },
        { path: "B", keys: [] },
        { path: "C", keys: "no" },
      ],
    });
    expect(parseFoldState(text)).toEqual({ version: 1, pages: [{ path: "A", keys: [{ line: 1, text: "# A" }] }] });
  });

  it("setPageFolds puts the page first, and removes it when there are no folds", () => {
    let s = setPageFolds(emptyFoldState(), "A", [k(1, "a")]);
    s = setPageFolds(s, "B", [k(2, "b")]);
    s = setPageFolds(s, "A", [k(3, "a3")]);
    expect(s.pages.map((p) => p.path)).toEqual(["A", "B"]);
    expect(foldsOf(s, "A")).toEqual([k(3, "a3")]);
    s = setPageFolds(s, "A", []);
    expect(s.pages.map((p) => p.path)).toEqual(["B"]);
    expect(foldsOf(s, "A")).toEqual([]);
  });

  it(`keeps at most ${MAX_FOLD_PAGES} pages`, () => {
    expect(MAX_FOLD_PAGES).toBe(200);
    let s = emptyFoldState();
    for (let i = 0; i < 205; i++) s = setPageFolds(s, `P${i}`, [k(1, "x")]);
    expect(s.pages).toHaveLength(200);
    expect(s.pages[0].path).toBe("P204");
  });

  it("follows renames, forgets trashed pages and prunes missing ones", () => {
    let s = setPageFolds(emptyFoldState(), "Work/Week 2", [k(1, "a")]);
    s = setPageFolds(s, "Workshop", [k(1, "b")]);
    expect(remapFolds(s, "Work", "Job").pages.map((p) => p.path)).toEqual(["Workshop", "Job/Week 2"]);
    expect(forgetFolds(s, "Work").pages.map((p) => p.path)).toEqual(["Workshop"]);
    const tree: TreeNode[] = [{ name: "Workshop", path: "Workshop", hasFile: true, children: [] }];
    expect(pruneFolds(s, tree).pages.map((p) => p.path)).toEqual(["Workshop"]);
  });

  it("is stored in folds.json", async () => {
    const fs = new MemoryFileSystem();
    const store = new FoldStateStore(fs);
    expect(await store.load()).toEqual(emptyFoldState());
    const s = setPageFolds(emptyFoldState(), "A", [k(1, "# A")]);
    await store.save(s);
    expect(Object.keys(fs.snapshot())).toEqual(["folds.json"]);
    expect(await new FoldStateStore(fs).load()).toEqual(s);
  });
});
