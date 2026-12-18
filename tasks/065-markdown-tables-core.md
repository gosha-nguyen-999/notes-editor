# Task 065: Markdown tables core (parse, serialize, edit & safe cell rendering)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build the pure TypeScript core (`src/editor/tables.ts`) for GFM Markdown tables so Task 066 can render and edit them as a jump-free, Notion-like table widget inside CodeMirror while keeping plain GFM Markdown in `.md` files.

## Read first
- `docs/DECISIONS.md` section 1 ("Only `<details>` and `<summary>` are rendered as HTML… All other HTML in a note is shown as plain text").
- `src/editor/toggles.ts` and `src/editor/images-editor.ts` (line scanning, fenced code skipping, 1-based line numbers, and `from`/`to` offset conventions).
- `src/editor/links.ts` (`hrefOf`, `isBlockedLink`) and `src/core/page-links.ts` (`findPageLinks`).

## Steps

### 1. Create `src/editor/tables.ts` (pure TypeScript, no DOM/CodeMirror-view imports)
Export the following types and functions:

#### Types
```ts
export type TableAlignment = "left" | "center" | "right" | null;

export interface MarkdownTableData {
  headers: string[];
  alignments: TableAlignment[];
  rows: string[][];
}

export interface MarkdownTable extends MarkdownTableData {
  /** Start character offset of the header line in the document. */
  from: number;
  /** End character offset of the last table line in the document (excluding trailing newline). */
  to: number;
  /** 1-based line number of the header line. */
  startLine: number;
  /** 1-based line number of the last table line. */
  endLine: number;
}
```

#### Parsing
1. `splitTableRow(line: string): string[]`
   - Splits a GFM table row on unescaped `|` characters that are outside inline backtick code spans (e.g. `` | `a | b` | c | `` → `["`a | b`", "c"]`).
   - Ignores one optional leading `|` and one optional unescaped trailing `|` (after trimming outer whitespace).
   - Trims whitespace around each cell and unescapes `\|` → `|`.
2. `parseTableSeparator(line: string): TableAlignment[] | null`
   - Must contain at least one `|` (so a plain `---` horizontal rule is never parsed as a table).
   - Splits cells via `splitTableRow(line)`; must yield at least 1 cell and every cell must match `/^:?-{1,}:?$/`.
   - Maps `:---:` → `"center"`, `:---` → `"left"`, `---:` → `"right"`, `---` → `null`.
3. `findTables(doc: string): MarkdownTable[]`
   - Skips fenced code blocks (` ``` ` and `~~~`, same rules as `src/editor/toggles.ts`).
   - Finds each GFM table where line `i` contains `|`, line `i + 1` is a valid separator row (`parseTableSeparator`), and `splitTableRow(lines[i]).length === alignments.length`.
   - Collects consecutive body rows starting at `i + 2` until a blank line, a fenced code line, a `<details>` / `<summary>` / `</details>` tag line, an ATX heading (`# `), a blockquote (`>`), a list marker (`- `, `* `, `+ `, `1. `), or a line without `|`.
   - Normalizes each body row to `headers.length` columns (padding short rows with `""`, trimming excess cells).
   - Handles `\r\n` and `\n` line endings cleanly; computes exact `from` / `to` character offsets (excluding trailing `\r` or `\n`) and 1-based `startLine` / `endLine`.
   - Works for tables inside `<details>` toggles and tables with 0 body rows (header + separator only).

#### Serialization & immutable edits
4. `serializeTable(table: MarkdownTableData): string`
   - Normalizes to `colCount = Math.max(1, table.headers.length)`.
   - Sanitizes every cell: replaces newlines (`\r\n`, `\r`, `\n`) with a single space, escapes unescaped `|` as `\|`, and trims leading/trailing whitespace.
   - Outputs `| h1 | h2 |`, separator row (`:---`, `:---:`, `---:`, or `---`), and each body row joined by `\n`.
5. `updateTableCell(table: MarkdownTableData, rowIndex: number, colIndex: number, value: string): MarkdownTableData`
   - `rowIndex === -1` updates `headers[colIndex]`; `rowIndex >= 0` updates `rows[rowIndex][colIndex]`.
   - Pure/immutable (never mutates input arrays). Out-of-bounds indices return a cloned copy unchanged.
6. `insertTableRow(table: MarkdownTableData, afterRowIndex: number): MarkdownTableData`
   - Inserts an empty row (`headers.length` empty strings) at `Math.max(0, Math.min(rows.length, afterRowIndex + 1))` (so `-1` inserts as the first body row).
7. `deleteTableRow(table: MarkdownTableData, rowIndex: number): MarkdownTableData`
   - Removes body row `rowIndex` when in bounds; leaves headers intact.
8. `insertTableColumn(table: MarkdownTableData, afterColIndex: number): MarkdownTableData`
   - Inserts `""` into `headers`, `null` into `alignments`, and `""` into every body row at `Math.max(0, Math.min(headers.length, afterColIndex + 1))`.
9. `deleteTableColumn(table: MarkdownTableData, colIndex: number): MarkdownTableData`
   - Removes column `colIndex` from `headers`, `alignments`, and every body row when `headers.length > 1` and `colIndex` is in bounds; keeps at least 1 column.
10. `createStarterTable(cols?: number, rows?: number): string`
    - Defaults to `cols = 2, rows = 2` (clamped to `>= 1`).
    - Returns a serialized GFM table with headers `Column 1`, `Column 2`, … and `rows` empty body rows.

#### Safe inline cell HTML rendering (for read-mode cells in Task 066)
11. `renderTableCellHtml(cellText: string): string`
    - Escapes all raw HTML characters (`&`, `<`, `>`, `"`) so raw HTML like `<script>` or `<img onerror=...>` is NEVER rendered as HTML.
    - Supports inline formatting cleanly:
      - Inline code `` `code` `` → `<code>...</code>` (no nested Markdown formatting inside code spans).
      - Web/mailto links `[label](url)` → `<a href="..." data-table-link="...">label</a>` ONLY when `!isBlockedLink(url)` (using `hrefOf(url)` and `isBlockedLink(url)` from `src/editor/links.ts`; blocked schemes like `javascript:` stay plain escaped text).
      - Page links `[[target|label]]` / `[[target]]` (via `findPageLinks`) → `<span class="table-page-link" data-page-target="...">displayText</span>`.
      - Bold `**text**` → `<strong>text</strong>`, italic `*text*` → `<em>text</em>`, strikethrough `~~text~~` → `<del>text</del>`.

## Screenshots
None (pure core logic; UI widget and screenshots come in Task 066).

## Tests
- `tests/tables.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- CodeMirror table widget, CSS styling, and `/table` slash menu item (Task 066).
- Copy-as-formatted HTML tables or Notion HTML table importer changes.

## Done when
- [x] `src/editor/tables.ts` implements all exported types and functions cleanly with zero new dependencies.
- [x] `tests/tables.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
