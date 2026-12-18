import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { MarkdownTableData } from "../src/editor/tables";
import { applyTableMenuAction } from "../src/editor/tables-extension";

const root = resolve(import.meta.dirname, "..");

describe("applyTableMenuAction (Task 067)", () => {
  const sample: MarkdownTableData = {
    headers: ["Week", "Topic"],
    alignments: ["left", "right"],
    rows: [
      ["1", "Fractions"],
      ["2", "Algebra"],
    ],
  };

  it("inserts rows above and below the targeted cell cleanly", () => {
    const above = applyTableMenuAction(sample, "insert-row-above", 1, 0);
    expect(above.data.rows).toEqual([
      ["1", "Fractions"],
      ["", ""],
      ["2", "Algebra"],
    ]);
    expect(above.focus).toEqual({ row: 1, col: 0 });

    // Insert row above on header or null is a no-op
    expect(applyTableMenuAction(sample, "insert-row-above", -1, 0)).toEqual({
      data: sample,
      focus: null,
    });
    expect(applyTableMenuAction(sample, "insert-row-above", null, null)).toEqual({
      data: sample,
      focus: null,
    });

    // Insert row below body row 0
    const belowBody = applyTableMenuAction(sample, "insert-row-below", 0, 1);
    expect(belowBody.data.rows).toEqual([
      ["1", "Fractions"],
      ["", ""],
      ["2", "Algebra"],
    ]);
    expect(belowBody.focus).toEqual({ row: 1, col: 1 });

    // Insert row below header (-1) inserts as first body row
    const belowHeader = applyTableMenuAction(sample, "insert-row-below", -1, 0);
    expect(belowHeader.data.rows[0]).toEqual(["", ""]);
    expect(belowHeader.focus).toEqual({ row: 0, col: 0 });

    // Insert row below with null appends at the end
    const appendEnd = applyTableMenuAction(sample, "insert-row-below", null, null);
    expect(appendEnd.data.rows).toHaveLength(3);
    expect(appendEnd.data.rows[2]).toEqual(["", ""]);
    expect(appendEnd.focus).toEqual({ row: 2, col: 0 });
  });

  it("deletes rows safely without touching headers", () => {
    const delRow0 = applyTableMenuAction(sample, "delete-row", 0, 0);
    expect(delRow0.data.rows).toEqual([["2", "Algebra"]]);
    expect(delRow0.focus).toBeNull();

    // Deleting header row (-1) is a no-op
    expect(applyTableMenuAction(sample, "delete-row", -1, 0)).toEqual({
      data: sample,
      focus: null,
    });

    // Deleting when null removes the last body row
    const delLast = applyTableMenuAction(sample, "delete-row", null, null);
    expect(delLast.data.rows).toEqual([["1", "Fractions"]]);
  });

  it("inserts columns left/right and deletes columns while keeping at least 1 column", () => {
    const colLeft = applyTableMenuAction(sample, "insert-col-left", 0, 1);
    expect(colLeft.data.headers).toEqual(["Week", "", "Topic"]);
    expect(colLeft.data.alignments).toEqual(["left", null, "right"]);
    expect(colLeft.focus).toEqual({ row: 0, col: 1 });

    const colRight = applyTableMenuAction(sample, "insert-col-right", -1, 0);
    expect(colRight.data.headers).toEqual(["Week", "", "Topic"]);
    expect(colRight.focus).toEqual({ row: -1, col: 1 });

    const delCol = applyTableMenuAction(sample, "delete-col", 0, 0);
    expect(delCol.data.headers).toEqual(["Topic"]);
    expect(delCol.data.rows).toEqual([["Fractions"], ["Algebra"]]);

    // Never deletes the last remaining column
    const keepOne = applyTableMenuAction(delCol.data, "delete-col", 0, 0);
    expect(keepOne.data.headers).toEqual(["Topic"]);
    expect(keepOne.focus).toBeNull();
  });
});

describe("Floating ⋯ trigger & right-click menu wiring (Task 067)", () => {
  it("hides .cm-table-menu-btn by default, shows it on hover/editing, and removes the always-visible bar", () => {
    const css = readFileSync(resolve(root, "src/ui/App.css"), "utf8");
    const wrapMatch = /\.cm-table-wrap\s*\{[^}]*\}/.exec(css);
    expect(wrapMatch?.[0]).toContain("position: relative");

    const btnMatch = /\.cm-table-menu-btn\s*\{[^}]*\}/.exec(css);
    expect(btnMatch).not.toBeNull();
    expect(btnMatch![0]).toContain("position: absolute");
    expect(btnMatch![0]).toContain("opacity: 0");
    expect(btnMatch![0]).toContain("pointer-events: none");

    expect(css).toContain(".cm-table-wrap:hover .cm-table-menu-btn");
    expect(css).toContain(".cm-table-wrap.is-editing .cm-table-menu-btn");
    expect(css).not.toMatch(/\.cm-table-actions\s*\{/);
  });

  it("handles contextmenu on cells and renders the floating ⋯ button in tables-extension.ts", () => {
    const src = readFileSync(
      resolve(root, "src/editor/tables-extension.ts"),
      "utf8",
    );
    expect(src).toContain("cm-table-menu-btn");
    expect(src).toContain('"contextmenu"');
    expect(src).toContain("onOpenMenu");
  });
});
