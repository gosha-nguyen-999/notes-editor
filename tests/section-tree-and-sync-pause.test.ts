import { describe, expect, it } from "vitest";
import { flattenSectionTree } from "../src/core/favorites";
import { shouldPauseAutoSync } from "../src/core/sync-status";
import type { TreeNode } from "../src/core/pages";
import type { SyncResult } from "../src/core/sync-run";

const node = (path: string, children: TreeNode[] = []): TreeNode => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  hasFile: true,
  children,
});

describe("flattenSectionTree", () => {
  const tree: TreeNode[] = [
    node("Work", [
      node("Work/Interview", [
        node("Work/Interview/V2", [node("Work/Interview/V2/Notes")]),
      ]),
      node("Work/Project", [node("Work/Project/V2")]),
    ]),
    node("Home"),
  ];

  it("emits collapsed roots with hasChildren and parent disambiguators for duplicate titles", () => {
    const rows = flattenSectionTree(
      ["Work/Interview/V2", "Work/Project/V2", "Home", "Missing"],
      tree,
      new Set(),
    );

    expect(rows).toEqual([
      {
        key: "Work/Interview/V2::Work/Interview/V2",
        rootPath: "Work/Interview/V2",
        path: "Work/Interview/V2",
        name: "V2",
        depth: 0,
        hasChildren: true,
        expanded: false,
        disambiguator: "Interview",
      },
      {
        key: "Work/Project/V2::Work/Project/V2",
        rootPath: "Work/Project/V2",
        path: "Work/Project/V2",
        name: "V2",
        depth: 0,
        hasChildren: false,
        expanded: false,
        disambiguator: "Project",
      },
      {
        key: "Home::Home",
        rootPath: "Home",
        path: "Home",
        name: "Home",
        depth: 0,
        hasChildren: false,
        expanded: false,
        disambiguator: null,
      },
    ]);
  });

  it("expands nested sub-pages recursively using section-scoped keys", () => {
    const expanded = new Set([
      "Work::Work",
      "Work::Work/Interview",
      "Work::Work/Interview/V2",
    ]);
    const rows = flattenSectionTree(["Work"], tree, expanded);

    expect(rows.map((r) => ({ path: r.path, depth: r.depth, expanded: r.expanded }))).toEqual([
      { path: "Work", depth: 0, expanded: true },
      { path: "Work/Interview", depth: 1, expanded: true },
      { path: "Work/Interview/V2", depth: 2, expanded: true },
      { path: "Work/Interview/V2/Notes", depth: 3, expanded: false },
      { path: "Work/Project", depth: 1, expanded: false },
    ]);
    // Children never get root disambiguators
    expect(rows.every((r) => r.disambiguator === null)).toBe(true);
  });

  it("deduplicates repeated rootPaths while preserving order", () => {
    const rows = flattenSectionTree(["Home", "Home"], tree, new Set());
    expect(rows).toHaveLength(1);
    expect(rows[0].path).toBe("Home");
  });
});

describe("shouldPauseAutoSync", () => {
  it("returns true for auth and mass-delete errors so auto-sync stops nagging", () => {
    expect(
      shouldPauseAutoSync({
        ok: false,
        error: "mass-delete",
        message: "This sync would delete 143 of 215 pages on GitHub. Delete them?",
      }),
    ).toBe(true);

    expect(
      shouldPauseAutoSync({
        ok: false,
        error: "auth",
        message: "Token expired",
      }),
    ).toBe(true);
  });

  it("returns false for successful syncs and transient errors", () => {
    const okResult: SyncResult = {
      ok: true,
      commit: "abc",
      message: null,
      uploaded: [],
      downloaded: [],
      deletedLocal: [],
      merged: [],
      conflicts: [],
      skipped: [],
      caseClashes: [],
    };
    expect(shouldPauseAutoSync(okResult)).toBe(false);
    expect(
      shouldPauseAutoSync({ ok: false, error: "offline", message: "Offline" }),
    ).toBe(false);
    expect(
      shouldPauseAutoSync({ ok: false, error: "rate-limited", message: "Slow down" }),
    ).toBe(false);
    expect(
      shouldPauseAutoSync({ ok: false, error: "busy", message: "Busy" }),
    ).toBe(false);
  });
});
