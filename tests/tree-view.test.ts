import { describe, expect, it } from "vitest";
import type { TreeNode } from "../src/core/pages";
import { breadcrumb, expandTo, navigateTree, visibleRows } from "../src/core/tree-view";

const node = (path: string, children: TreeNode[] = [], hasFile = true): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile,
  children,
});

// Archive* > Old ; home ; Work > (Week 2 > Deep ; Week 10)
const tree: TreeNode[] = [
  node("Archive", [node("Archive/Old")], false),
  node("home"),
  node("Work", [node("Work/Week 2", [node("Work/Week 2/Deep")]), node("Work/Week 10")]),
];

const paths = (rows: { path: string }[]) => rows.map((r) => r.path);

describe("visibleRows", () => {
  it("shows only the top level when nothing is expanded", () => {
    expect(visibleRows(tree, new Set())).toEqual([
      { path: "Archive", name: "Archive", depth: 0, hasChildren: true, expanded: false },
      { path: "home", name: "home", depth: 0, hasChildren: false, expanded: false },
      { path: "Work", name: "Work", depth: 0, hasChildren: true, expanded: false },
    ]);
  });

  it("shows the children of expanded pages, in order, with their depth", () => {
    const rows = visibleRows(tree, new Set(["Work", "Work/Week 2"]));
    expect(paths(rows)).toEqual(["Archive", "home", "Work", "Work/Week 2", "Work/Week 2/Deep", "Work/Week 10"]);
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 0, 1, 2, 1]);
    expect(rows[2].expanded).toBe(true);
    expect(rows[3]).toEqual({ path: "Work/Week 2", name: "Week 2", depth: 1, hasChildren: true, expanded: true });
  });

  it("hides children when a parent is collapsed, even if they are expanded themselves", () => {
    expect(paths(visibleRows(tree, new Set(["Work/Week 2"])))).toEqual(["Archive", "home", "Work"]);
  });

  it("never marks a page without children as expanded", () => {
    const rows = visibleRows(tree, new Set(["home"]));
    expect(rows[1].expanded).toBe(false);
  });

  it("is empty for an empty tree", () => {
    expect(visibleRows([], new Set())).toEqual([]);
  });
});

describe("breadcrumb", () => {
  it("lists each level of the path", () => {
    expect(breadcrumb("Work/Week 2/Deep")).toEqual([
      { name: "Work", path: "Work" },
      { name: "Week 2", path: "Work/Week 2" },
      { name: "Deep", path: "Work/Week 2/Deep" },
    ]);
  });

  it("has one part for a top-level page and none for the top", () => {
    expect(breadcrumb("home")).toEqual([{ name: "home", path: "home" }]);
    expect(breadcrumb("")).toEqual([]);
  });
});

describe("expandTo", () => {
  it("expands every parent of a page, but not the page itself", () => {
    const result = expandTo("Work/Week 2/Deep", new Set(["Archive"]));
    expect([...result].sort()).toEqual(["Archive", "Work", "Work/Week 2"]);
  });

  it("does not change the set it was given", () => {
    const before = new Set<string>();
    expandTo("Work/Week 2", before);
    expect(before.size).toBe(0);
  });
});

describe("navigateTree", () => {
  const open = new Set(["Work"]); // rows: Archive, home, Work, Work/Week 2, Work/Week 10
  const nav = (selected: string | null, key: Parameters<typeof navigateTree>[3], expanded = open) =>
    navigateTree(tree, expanded, selected, key);

  it("moves down and up through visible rows", () => {
    expect(nav("home", "ArrowDown").selected).toBe("Work");
    expect(nav("Work", "ArrowDown").selected).toBe("Work/Week 2");
    expect(nav("Work/Week 2", "ArrowUp").selected).toBe("Work");
  });

  it("stays put at the ends", () => {
    expect(nav("Work/Week 10", "ArrowDown").selected).toBe("Work/Week 10");
    expect(nav("Archive", "ArrowUp").selected).toBe("Archive");
  });

  it("starts at the first or last row when nothing is selected", () => {
    expect(nav(null, "ArrowDown").selected).toBe("Archive");
    expect(nav(null, "ArrowUp").selected).toBe("Work/Week 10");
  });

  it("treats a selection that is not visible as nothing selected", () => {
    expect(nav("Archive/Old", "ArrowDown").selected).toBe("Archive");
    expect(nav("Gone", "ArrowUp").selected).toBe("Work/Week 10");
  });

  it("jumps to the first and last row with Home and End", () => {
    expect(nav("Work", "Home").selected).toBe("Archive");
    expect(nav("home", "End").selected).toBe("Work/Week 10");
  });

  it("ArrowRight expands a collapsed page and keeps it selected", () => {
    const r = nav("Archive", "ArrowRight");
    expect(r.selected).toBe("Archive");
    expect([...r.expanded].sort()).toEqual(["Archive", "Work"]);
  });

  it("ArrowRight on an expanded page moves to its first child", () => {
    const r = nav("Work", "ArrowRight");
    expect(r.selected).toBe("Work/Week 2");
    expect([...r.expanded]).toEqual(["Work"]);
  });

  it("ArrowRight on a page without children does nothing", () => {
    const r = nav("home", "ArrowRight");
    expect(r.selected).toBe("home");
    expect([...r.expanded]).toEqual(["Work"]);
  });

  it("ArrowLeft collapses an expanded page and keeps it selected", () => {
    const r = nav("Work", "ArrowLeft");
    expect(r.selected).toBe("Work");
    expect(r.expanded.size).toBe(0);
  });

  it("ArrowLeft on a collapsed or childless page moves to its parent", () => {
    expect(nav("Work/Week 10", "ArrowLeft").selected).toBe("Work");
    expect(nav("Work/Week 2", "ArrowLeft").selected).toBe("Work");
  });

  it("ArrowLeft on a collapsed top-level page does nothing", () => {
    const r = nav("Archive", "ArrowLeft");
    expect(r.selected).toBe("Archive");
    expect([...r.expanded]).toEqual(["Work"]);
  });

  it("returns a new set and leaves the given one alone", () => {
    const given = new Set(["Work"]);
    const r = navigateTree(tree, given, "Archive", "ArrowRight");
    expect(r.expanded).not.toBe(given);
    expect([...given]).toEqual(["Work"]);
  });

  it("selects nothing in an empty tree", () => {
    expect(navigateTree([], new Set(), null, "ArrowDown").selected).toBeNull();
  });
});
