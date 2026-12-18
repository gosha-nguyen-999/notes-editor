import { describe, expect, it } from "vitest";
import {
  createStarterTable,
  deleteTableColumn,
  deleteTableRow,
  findTables,
  insertTableColumn,
  insertTableRow,
  parseTableSeparator,
  renderTableCellHtml,
  serializeTable,
  splitTableRow,
  updateTableCell,
  type MarkdownTableData,
} from "../src/editor/tables";

describe("splitTableRow & parseTableSeparator", () => {
  it("splits standard, compact, escaped-pipe, and code-span pipe rows", () => {
    expect(splitTableRow("| Week | Maths | Science | Output |")).toEqual([
      "Week",
      "Maths",
      "Science",
      "Output",
    ]);
    expect(splitTableRow("Alpha | Beta | Gamma")).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
    ]);
    expect(splitTableRow("| A \\| B | `x | y` | plain |")).toEqual([
      "A | B",
      "`x | y`",
      "plain",
    ]);
  });

  it("parses alignments and rejects plain horizontal rules", () => {
    expect(parseTableSeparator("|---|---|---|")).toEqual([null, null, null]);
    expect(parseTableSeparator("| :--- | :---: | ---: | --- |")).toEqual([
      "left",
      "center",
      "right",
      null,
    ]);
    expect(parseTableSeparator("---")).toBeNull();
    expect(parseTableSeparator("not | a | separator")).toBeNull();
  });
});

describe("findTables", () => {
  it("parses a GFM table with exact offsets, line numbers, alignments, and row padding", () => {
    const doc = [
      "# Plan",
      "",
      "| Week | Maths | Output |",
      "| :--- | :---: | ---: |",
      "| 1 | Fractions | Glossary |",
      "| 2 | Algebra |",
      "",
      "After table",
    ].join("\n");

    const tables = findTables(doc);
    expect(tables).toHaveLength(1);
    const t = tables[0];
    expect(t.startLine).toBe(3);
    expect(t.endLine).toBe(6);
    expect(doc.slice(t.from, t.to)).toBe(
      [
        "| Week | Maths | Output |",
        "| :--- | :---: | ---: |",
        "| 1 | Fractions | Glossary |",
        "| 2 | Algebra |",
      ].join("\n"),
    );
    expect(t.headers).toEqual(["Week", "Maths", "Output"]);
    expect(t.alignments).toEqual(["left", "center", "right"]);
    expect(t.rows).toEqual([
      ["1", "Fractions", "Glossary"],
      ["2", "Algebra", ""],
    ]);
  });

  it("skips fenced code blocks, supports tables inside <details> toggles, and ignores non-tables", () => {
    const doc = [
      "```md",
      "| Fake | Table |",
      "|---|---|",
      "| 1 | 2 |",
      "```",
      "",
      "---",
      "",
      "<details>",
      "<summary>Schedule</summary>",
      "| Day | Topic |",
      "|---|---|",
      "| Mon | Intro |",
      "</details>",
    ].join("\n");

    const tables = findTables(doc);
    expect(tables).toHaveLength(1);
    expect(tables[0].startLine).toBe(11);
    expect(tables[0].endLine).toBe(13);
    expect(tables[0].headers).toEqual(["Day", "Topic"]);
    expect(tables[0].rows).toEqual([["Mon", "Intro"]]);
  });

  it("supports header-only tables (0 body rows) and multiple tables in one doc", () => {
    const doc = [
      "| A | B |",
      "|---|---|",
      "",
      "| C | D |",
      "|---:|:---|",
      "| 1 | 2 |",
    ].join("\n");

    const tables = findTables(doc);
    expect(tables).toHaveLength(2);
    expect(tables[0].rows).toEqual([]);
    expect(tables[1].headers).toEqual(["C", "D"]);
    expect(tables[1].alignments).toEqual(["right", "left"]);
  });
});

describe("serializeTable & immutable edit operations", () => {
  const sample: MarkdownTableData = {
    headers: ["Name", "Notes"],
    alignments: ["left", "right"],
    rows: [
      ["Item 1", "A | B"],
      ["Item 2", "Line 1\nLine 2"],
    ],
  };

  it("serializes cleanly, escapes pipes and newlines, and round-trips through findTables", () => {
    const md = serializeTable(sample);
    expect(md).toBe(
      [
        "| Name | Notes |",
        "| :--- | ---: |",
        "| Item 1 | A \\| B |",
        "| Item 2 | Line 1 Line 2 |",
      ].join("\n"),
    );

    const parsed = findTables(md);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].headers).toEqual(["Name", "Notes"]);
    expect(parsed[0].alignments).toEqual(["left", "right"]);
    expect(parsed[0].rows).toEqual([
      ["Item 1", "A | B"],
      ["Item 2", "Line 1 Line 2"],
    ]);
  });

  it("updates cells, inserts/deletes rows and columns immutably, and keeps at least 1 column", () => {
    const updatedHeader = updateTableCell(sample, -1, 0, "Title");
    expect(updatedHeader.headers).toEqual(["Title", "Notes"]);
    expect(sample.headers).toEqual(["Name", "Notes"]); // immutable

    const updatedCell = updateTableCell(updatedHeader, 1, 1, "Done");
    expect(updatedCell.rows[1]).toEqual(["Item 2", "Done"]);

    const withRow = insertTableRow(updatedCell, -1);
    expect(withRow.rows).toHaveLength(3);
    expect(withRow.rows[0]).toEqual(["", ""]);

    const afterDeleteRow = deleteTableRow(withRow, 0);
    expect(afterDeleteRow.rows).toHaveLength(2);
    expect(afterDeleteRow.rows[0][0]).toBe("Item 1");

    const withCol = insertTableColumn(afterDeleteRow, 0);
    expect(withCol.headers).toEqual(["Title", "", "Notes"]);
    expect(withCol.alignments).toEqual(["left", null, "right"]);
    expect(withCol.rows[0]).toEqual(["Item 1", "", "A | B"]);

    const afterDelCol = deleteTableColumn(withCol, 1);
    expect(afterDelCol.headers).toEqual(["Title", "Notes"]);
    expect(afterDelCol.alignments).toEqual(["left", "right"]);

    // Never deletes the last remaining column
    const oneCol = deleteTableColumn(afterDelCol, 1);
    expect(oneCol.headers).toEqual(["Title"]);
    const stillOneCol = deleteTableColumn(oneCol, 0);
    expect(stillOneCol.headers).toEqual(["Title"]);
  });

  it("creates a valid starter table for /table insertion", () => {
    const starter = createStarterTable();
    const parsed = findTables(starter);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].headers).toEqual(["Column 1", "Column 2"]);
    expect(parsed[0].rows).toEqual([
      ["", ""],
      ["", ""],
    ]);
  });
});

describe("renderTableCellHtml", () => {
  it("renders inline bold, italic, strikethrough, code, safe links, and page links", () => {
    const html = renderTableCellHtml(
      "**Bold** *italic* ~~old~~ `a *b* <c>` [Docs](https://example.com) [[Work/Plan|Plan]]",
    );
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<del>old</del>");
    expect(html).toContain("<code>a *b* &lt;c&gt;</code>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain(">Docs</a>");
    expect(html).toContain('data-page-target="Work/Plan"');
    expect(html).toContain(">Plan</span>");
  });

  it("escapes raw HTML and blocks unsafe link schemes", () => {
    const xss = renderTableCellHtml(
      '<script>alert(1)</script> <img src=x onerror=alert(1)> [bad](javascript:alert(1))',
    );
    expect(xss).not.toContain("<script>");
    expect(xss).not.toContain("<img");
    expect(xss).not.toContain("<a ");
    expect(xss).not.toContain("href=");
    expect(xss).toContain("&lt;script&gt;");
  });
});
