import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  applySlashCommand,
  filterSlashCommands,
  SLASH_COMMANDS,
} from "../src/editor/text-menu";
import {
  createStarterTable,
  findTables,
  insertTableColumn,
  insertTableRow,
  updateTableCell,
} from "../src/editor/tables";
import {
  nextTableCell,
  tableEditChange,
  tableReplacementSpecs,
  tablesExtension,
} from "../src/editor/tables-extension";
import {
  toggleBlocksExtension,
  togglePeekEffect,
} from "../src/editor/toggles-extension";

describe("/table slash command", () => {
  it("lists and filters the Table slash command", () => {
    expect(SLASH_COMMANDS.some((c) => c.id === "table")).toBe(true);
    expect(filterSlashCommands("table")[0]?.id).toBe("table");
    expect(filterSlashCommands("grid").map((c) => c.id)).toContain("table");
  });

  it("inserts a valid starter table at start of line, mid-line, and before an existing newline", () => {
    const starter = createStarterTable();

    const empty = applySlashCommand(
      { doc: "/table", from: 6, to: 6 },
      { from: 0, to: 6, query: "table" },
      "table",
    );
    expect(empty.doc).toBe(`${starter}\n`);
    expect(empty.from).toBe(starter.length + 1);
    expect(empty.to).toBe(empty.from);
    expect(findTables(empty.doc)).toHaveLength(1);

    const midLine = applySlashCommand(
      { doc: "Plan /table", from: 11, to: 11 },
      { from: 5, to: 11, query: "table" },
      "table",
    );
    expect(midLine.doc).toBe(`Plan \n${starter}\n`);
    expect(midLine.from).toBe(`Plan \n${starter}\n`.length);
    expect(findTables(midLine.doc)).toHaveLength(1);

    const beforeNl = applySlashCommand(
      { doc: "Top\n/table\nBottom", from: 10, to: 10 },
      { from: 4, to: 10, query: "table" },
      "table",
    );
    expect(beforeNl.doc).toBe(`Top\n${starter}\nBottom`);
    expect(beforeNl.from).toBe(`Top\n${starter}\n`.length);
    expect(findTables(beforeNl.doc)).toHaveLength(1);
  });
});

describe("tableReplacementSpecs & tablesExtension (jump-free Option A)", () => {
  it("always replaces visible GFM tables even when the cursor is inside them, and skips fenced code", () => {
    const doc = [
      "# Notes",
      "",
      "| Week | Topic |",
      "| :--- | ---: |",
      "| 1 | Fractions |",
      "",
      "```md",
      "| Not | A Table |",
      "| --- | --- |",
      "| x | y |",
      "```",
    ].join("\n");

    const insideTable = doc.indexOf("Fractions") + 2;
    const state = EditorState.create({
      doc,
      selection: { anchor: insideTable },
      extensions: [tablesExtension()],
    });

    const specs = tableReplacementSpecs(state);
    expect(specs).toHaveLength(1);
    expect(specs[0].headers).toEqual(["Week", "Topic"]);
    expect(specs[0].rows).toEqual([["1", "Fractions"]]);
    expect(doc.slice(specs[0].from, specs[0].to)).toBe(
      ["| Week | Topic |", "| :--- | ---: |", "| 1 | Fractions |"].join("\n"),
    );
  });

  it("hides tables inside closed <details> toggles and shows them when opened", () => {
    const doc = [
      "<details>",
      "<summary>Closed schedule</summary>",
      "| Day | Task |",
      "| --- | --- |",
      "| Mon | Read |",
      "</details>",
      "",
      "<details open>",
      "<summary>Open schedule</summary>",
      "| Day | Task |",
      "| --- | --- |",
      "| Tue | Write |",
      "</details>",
    ].join("\n");

    const state = EditorState.create({
      doc,
      extensions: [toggleBlocksExtension(), tablesExtension()],
    });

    // Only the table inside the open toggle is replaced
    const initialSpecs = tableReplacementSpecs(state);
    expect(initialSpecs).toHaveLength(1);
    expect(initialSpecs[0].rows).toEqual([["Tue", "Write"]]);

    // Peek-opening the closed toggle (summary on line 2) reveals its table widget
    const opened = state.update({ effects: togglePeekEffect.of(2) }).state;
    const openedSpecs = tableReplacementSpecs(opened);
    expect(openedSpecs).toHaveLength(2);
    expect(openedSpecs[0].rows).toEqual([["Mon", "Read"]]);
    expect(openedSpecs[1].rows).toEqual([["Tue", "Write"]]);
  });
});

describe("nextTableCell keyboard navigation", () => {
  it("handles Tab (next) including wrapping and appending a row at the last cell", () => {
    expect(nextTableCell(2, 2, -1, 0, "next")).toEqual({ row: -1, col: 1 });
    expect(nextTableCell(2, 2, -1, 1, "next")).toEqual({ row: 0, col: 0 });
    expect(nextTableCell(2, 2, 0, 1, "next")).toEqual({ row: 1, col: 0 });
    expect(nextTableCell(2, 2, 1, 1, "next")).toEqual({
      row: 2,
      col: 0,
      appendRow: true,
    });
    // Header-only table (0 body rows): Tab from last header cell appends row 0
    expect(nextTableCell(0, 2, -1, 1, "next")).toEqual({
      row: 0,
      col: 0,
      appendRow: true,
    });
  });

  it("handles Shift+Tab (prev) and Enter (down) cleanly at boundaries", () => {
    expect(nextTableCell(2, 2, -1, 0, "prev")).toBeNull();
    expect(nextTableCell(2, 2, 0, 0, "prev")).toEqual({ row: -1, col: 1 });
    expect(nextTableCell(2, 2, 1, 0, "prev")).toEqual({ row: 0, col: 1 });

    expect(nextTableCell(2, 2, -1, 1, "down")).toEqual({ row: 0, col: 1 });
    expect(nextTableCell(2, 2, 0, 1, "down")).toEqual({ row: 1, col: 1 });
    expect(nextTableCell(2, 2, 1, 1, "down")).toBeNull();
    expect(nextTableCell(0, 2, -1, 0, "down")).toBeNull();
  });
});

describe("tableEditChange", () => {
  it("produces minimal table-range changes and returns null when serialized table is unchanged", () => {
    const doc = [
      "Before",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "After",
    ].join("\n");

    const state = EditorState.create({
      doc,
      extensions: [tablesExtension()],
    });
    const [table] = tableReplacementSpecs(state);
    expect(table).toBeDefined();

    // Unchanged table -> null
    expect(tableEditChange(doc, table, table)).toBeNull();

    // Cell update + row/column edits only touch the table slice
    const edited = insertTableColumn(
      insertTableRow(updateTableCell(table, 0, 1, "Updated"), 0),
      1,
    );
    const change = tableEditChange(doc, table, edited);
    expect(change).not.toBeNull();

    const nextState = state.update({ changes: change! }).state;
    const nextDoc = nextState.doc.toString();
    expect(nextDoc.startsWith("Before\n\n")).toBe(true);
    expect(nextDoc.endsWith("\n\nAfter")).toBe(true);

    const nextSpecs = tableReplacementSpecs(nextState);
    expect(nextSpecs).toHaveLength(1);
    expect(nextSpecs[0].headers).toEqual(["A", "B", ""]);
    expect(nextSpecs[0].rows).toEqual([
      ["1", "Updated", ""],
      ["", "", ""],
    ]);
  });
});
