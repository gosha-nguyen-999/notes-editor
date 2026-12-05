import { describe, expect, it } from "vitest";
import { foldText, matchesQuery } from "../src/core/fold";
import { moveTargets } from "../src/core/move-targets";
import type { TreeNode } from "../src/core/pages";

const node = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile: true,
  children,
});

// Already in tree order (natural sort), as listTree gives it.
const tree: TreeNode[] = [
  node("Archive", [node("Archive/Old")]),
  node("home"),
  node("Hòa Bình", [node("Hòa Bình/Đà Lạt")]),
  node("Work", [node("Work/Week 2", [node("Work/Week 2/Mon")]), node("Work/Week 10")]),
];

describe("foldText", () => {
  it("ignores capitals and Vietnamese accent marks", () => {
    expect(foldText("Hòa Bình")).toBe("hoa binh");
    expect(foldText("HÓA")).toBe("hoa");
    expect(foldText("Đà Lạt")).toBe("da lat");
    expect(foldText("đường")).toBe("duong");
  });

  it("treats composed and decomposed text the same", () => {
    expect(foldText("hòa")).toBe(foldText("hòa"));
  });

  it("keeps other characters", () => {
    expect(foldText("Week 2 — notes 🙂")).toBe("week 2 — notes 🙂");
  });
});

describe("matchesQuery", () => {
  it("needs every word of the query somewhere in the text, in any order", () => {
    expect(matchesQuery("Work › Week 2", "week work")).toBe(true);
    expect(matchesQuery("Work › Week 2", "wee")).toBe(true);
    expect(matchesQuery("Work › Week 2", "week 3")).toBe(false);
  });

  it("ignores accents and capitals on both sides", () => {
    expect(matchesQuery("Hòa Bình › Đà Lạt", "hoa da")).toBe(true);
    expect(matchesQuery("Hoa Binh", "HÒA")).toBe(true);
  });

  it("matches everything for an empty or blank query", () => {
    expect(matchesQuery("anything", "")).toBe(true);
    expect(matchesQuery("anything", "   ")).toBe(true);
  });
});

describe("moveTargets", () => {
  const paths = (moving: string, query = "") => moveTargets(tree, moving, query).map((t) => t.path);

  it("lists the top level first, then every page in tree order", () => {
    expect(paths("home")).toEqual([
      "",
      "Archive",
      "Archive/Old",
      "Hòa Bình",
      "Hòa Bình/Đà Lạt",
      "Work",
      "Work/Week 2",
      "Work/Week 2/Mon",
      "Work/Week 10",
    ]);
  });

  it("leaves out the page being moved and everything below it", () => {
    expect(paths("Work/Week 2")).toEqual([
      "",
      "Archive",
      "Archive/Old",
      "home",
      "Hòa Bình",
      "Hòa Bình/Đà Lạt",
      "Work",
      "Work/Week 10",
    ]);
  });

  it("does not treat a longer name as inside: moving Work keeps Workshop", () => {
    const t = [node("Work", [node("Work/A")]), node("Workshop")];
    expect(moveTargets(t, "Work", "").map((x) => x.path)).toEqual(["", "Workshop"]);
  });

  it("gives labels and depth, and marks the current parent", () => {
    expect(moveTargets(tree, "Work/Week 2/Mon", "").filter((t) => t.path === "" || t.path.startsWith("Work"))).toEqual([
      { path: "", label: "Top level", depth: 0, current: false },
      { path: "Work", label: "Work", depth: 0, current: false },
      { path: "Work/Week 2", label: "Work › Week 2", depth: 1, current: true },
      { path: "Work/Week 10", label: "Work › Week 10", depth: 1, current: false },
    ]);
  });

  it("marks the top level as current for a top-level page", () => {
    const top = moveTargets(tree, "home", "")[0];
    expect(top).toEqual({ path: "", label: "Top level", depth: 0, current: true });
  });

  it("filters by the whole label with matchesQuery, and keeps tree order", () => {
    expect(paths("home", "week")).toEqual(["Work/Week 2", "Work/Week 2/Mon", "Work/Week 10"]);
    expect(paths("home", "work 10")).toEqual(["Work/Week 10"]);
    expect(paths("home", "da lat")).toEqual(["Hòa Bình/Đà Lạt"]);
  });

  it("shows the top level for a query only if 'Top level' matches", () => {
    expect(paths("home", "top")).toEqual([""]);
    expect(paths("home", "zzz")).toEqual([]);
  });
});
