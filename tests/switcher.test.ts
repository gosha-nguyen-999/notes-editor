import { describe, expect, it } from "vitest";
import type { TreeNode } from "../src/core/pages";
import { switcherResults } from "../src/core/switcher";

const node = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile: true,
  children,
});

// Tree order, as listTree gives it.
const tree: TreeNode[] = [
  node("Archive", [node("Archive/Old"), node("Archive/Week 1")]),
  node("Hòa Bình"),
  node("home"),
  node("Work", [node("Work/Meetings"), node("Work/Week 2", [node("Work/Week 2/Mon")]), node("Work/Week 10")]),
];

const paths = (recent: string[], query: string, current: string | null = null, limit?: number) =>
  switcherResults(tree, recent, query, current, limit).map((r) => r.path);

describe("switcherResults without a query", () => {
  it("lists recent pages, most recent first, skipping the open page and pages that no longer exist", () => {
    expect(paths(["Work/Week 2", "Gone", "home", "Archive/Old"], "", "Work/Week 2")).toEqual(["home", "Archive/Old"]);
  });

  it("is empty when nothing is recent", () => {
    expect(paths([], "")).toEqual([]);
    expect(paths([], "   ")).toEqual([]);
  });

  it("gives the name and the parent's label", () => {
    expect(switcherResults(tree, ["Work/Week 2/Mon", "home"], "", null)).toEqual([
      { path: "Work/Week 2/Mon", name: "Mon", parentLabel: "Work › Week 2" },
      { path: "home", name: "home", parentLabel: "" },
    ]);
  });
});

describe("switcherResults with a query", () => {
  it("finds pages by name or parent names, ignoring accents and capitals", () => {
    expect(paths([], "hoa")).toEqual(["Hòa Bình"]);
    expect(paths([], "work mon")).toEqual(["Work/Week 2/Mon"]);
  });

  it("puts names that start with the query first, then names that contain it, then matches in the parents", () => {
    // "me": Meetings starts with it; "home" contains it; nothing matches only by parent.
    expect(paths([], "me")).toEqual(["Work/Meetings", "home"]);
    // "week": names starting with it first (tree order), then "Mon" which matches only through "Week 2".
    expect(paths([], "week")).toEqual(["Archive/Week 1", "Work/Week 2", "Work/Week 10", "Work/Week 2/Mon"]);
  });

  it("puts recent pages first within the same group", () => {
    expect(paths(["Work/Week 10", "Archive/Week 1"], "week")).toEqual([
      "Work/Week 10",
      "Archive/Week 1",
      "Work/Week 2",
      "Work/Week 2/Mon",
    ]);
  });

  it("needs every word, in any order, and leaves out the open page", () => {
    expect(paths([], "10 week")).toEqual(["Work/Week 10"]);
    expect(paths([], "week", "Work/Week 2")).toEqual(["Archive/Week 1", "Work/Week 10", "Work/Week 2/Mon"]);
    expect(paths([], "zzz")).toEqual([]);
  });

  it("returns at most `limit` results (50 by default)", () => {
    expect(paths([], "w", null, 2)).toHaveLength(2);
    const many: TreeNode[] = Array.from({ length: 80 }, (_, i) => node(`Page ${i}`));
    expect(switcherResults(many, [], "page", null)).toHaveLength(50);
  });
});
