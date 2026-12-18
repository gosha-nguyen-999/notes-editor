import { describe, expect, it } from "vitest";
import {
  matchPastedPagePath,
  parsePastedPagePath,
} from "../src/core/page-paths";
import type { TreeNode } from "../src/core/pages";
import { searchPages, type PageText } from "../src/core/search";
import { switcherResults } from "../src/core/switcher";

const node = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile: true,
  children,
});

describe("parsePastedPagePath", () => {
  it("normalizes spaced slashes, compact slashes, breadcrumbs, and backslashes", () => {
    expect(
      parsePastedPagePath(
        "Projects / Client & Internal / Team A / Launch checklist",
      ),
    ).toBe("Projects/Client & Internal/Team A/Launch checklist");
    expect(parsePastedPagePath("Work/Week 2/Mon")).toBe("Work/Week 2/Mon");
    expect(parsePastedPagePath("Projects › Team A › Đề cương")).toBe(
      "Projects/Team A/Đề cương",
    );
    expect(parsePastedPagePath("Work > Week 2 > Mon")).toBe("Work/Week 2/Mon");
    expect(parsePastedPagePath("Work\\Week 2\\Mon")).toBe("Work/Week 2/Mon");
  });

  it("strips leading ellipsis segments, backticks, quotes, wikilinks, and .md extension", () => {
    expect(parsePastedPagePath("… › Team A › Launch checklist")).toBe(
      "Team A/Launch checklist",
    );
    expect(parsePastedPagePath("... > Team A > Checklist")).toBe(
      "Team A/Checklist",
    );
    expect(parsePastedPagePath("`Work / Week 2 / Mon`")).toBe(
      "Work/Week 2/Mon",
    );
    expect(parsePastedPagePath('"Work / Week 2"')).toBe("Work/Week 2");
    expect(parsePastedPagePath("[[Work/Week 2/Mon]]")).toBe("Work/Week 2/Mon");
    expect(parsePastedPagePath("[[Work/Week 2/Mon|Monday notes]]")).toBe(
      "Work/Week 2/Mon",
    );
    expect(parsePastedPagePath("[[Home]]")).toBe("Home");
    expect(parsePastedPagePath("Work/Week 2/Mon.md")).toBe("Work/Week 2/Mon");
    expect(parsePastedPagePath("Home.MD")).toBe("Home");
    expect(parsePastedPagePath("/Work/Week 2/")).toBe("Work/Week 2");
  });

  it("returns null for normal keyword queries and empty/separator-only input", () => {
    expect(parsePastedPagePath("")).toBeNull();
    expect(parsePastedPagePath("   ")).toBeNull();
    expect(parsePastedPagePath("work")).toBeNull();
    expect(parsePastedPagePath("week 2")).toBeNull();
    expect(parsePastedPagePath("Hòa Bình")).toBeNull();
    expect(parsePastedPagePath(" / ")).toBeNull();
    expect(parsePastedPagePath("… › ")).toBeNull();
  });
});

describe("matchPastedPagePath", () => {
  it("ranks exact full path (0), exact suffix on segment boundary (1), partial (2), and non-match (null)", () => {
    const target = "Projects/Team A/Đề cương/V2";
    expect(matchPastedPagePath(target, "projects/team a/de cuong/v2")).toBe(0);
    expect(matchPastedPagePath(target, "team a/de cuong/v2")).toBe(1);
    expect(matchPastedPagePath(target, "Team A/Đề cương")).toBe(2);
    expect(matchPastedPagePath(target, "a/de cuong/v2")).toBe(2);
    expect(matchPastedPagePath(target, "Other/V2")).toBeNull();
  });
});

describe("pasted paths in Quick Switcher and Search", () => {
  const tree: TreeNode[] = [
    node("Projects", [
      node("Projects/Client & Internal", [
        node("Projects/Client & Internal/Team A", [
          node("Projects/Client & Internal/Team A/Launch checklist"),
          node("Projects/Client & Internal/Team A/Đề cương", [
            node("Projects/Client & Internal/Team A/Đề cương/V2"),
          ]),
        ]),
      ]),
    ]),
    node("Archive", [node("Archive/V2")]),
    node("Work", [node("Work/Week 2", [node("Work/Week 2/Mon")])]),
  ];

  const pages: PageText[] = [
    {
      path: "Projects/Client & Internal/Team A/Launch checklist",
      text: "# Launch checklist\nStep 1",
    },
    {
      path: "Projects/Client & Internal/Team A/Đề cương/V2",
      text: "# V2\nStudy notes",
    },
    { path: "Archive/V2", text: "# V2\nOld draft" },
    { path: "Work/Week 2", text: "plain" },
    { path: "Work/Week 2/Mon", text: "Monday plan" },
  ];

  it("opens exact pasted spaced-slash paths first in switcherResults", () => {
    const pasted = "Projects / Client & Internal / Team A / Launch checklist";
    expect(switcherResults(tree, [], pasted, null).map((r) => r.path)).toEqual([
      "Projects/Client & Internal/Team A/Launch checklist",
    ]);

    // Suffix match with accents omitted & backticks
    expect(
      switcherResults(tree, [], "`Team A / de cuong / v2`", null).map(
        (r) => r.path,
      ),
    ).toEqual(["Projects/Client & Internal/Team A/Đề cương/V2"]);

    // Wikilink and .md forms
    expect(
      switcherResults(tree, [], "[[Work/Week 2/Mon]]", null).map((r) => r.path),
    ).toEqual(["Work/Week 2/Mon"]);
    expect(
      switcherResults(tree, [], "Work/Week 2.md", null).map((r) => r.path),
    ).toEqual(["Work/Week 2", "Work/Week 2/Mon"]);
  });

  it("finds pasted paths in searchPages while preserving single-word v1 behavior", () => {
    const pasted = "Projects / Client & Internal / Team A / Launch checklist";
    const res = searchPages(pages, pasted);
    expect(res).toHaveLength(1);
    expect(res[0].path).toBe(
      "Projects/Client & Internal/Team A/Launch checklist",
    );
    expect(res[0].titleMatch).toBe(true);

    // Ellipsis breadcrumb suffix picks the right V2, not Archive/V2
    const suffixRes = searchPages(pages, "… › Team A › De cuong › V2");
    expect(suffixRes.map((r) => r.path)).toEqual([
      "Projects/Client & Internal/Team A/Đề cương/V2",
    ]);

    // Exact full path ranks before children matching by prefix
    const prefixRes = searchPages(pages, "Work / Week 2");
    expect(prefixRes.map((r) => r.path)).toEqual([
      "Work/Week 2",
      "Work/Week 2/Mon",
    ]);

    // Plain single-word query still does NOT match parent folders (v1 contract)
    expect(searchPages(pages, "work")).toEqual([]);
  });
});
