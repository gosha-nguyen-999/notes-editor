# Task 066: Editable Markdown table widget & `/table` slash command

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Render GFM Markdown tables in the editor as jump-free, Notion-like editable tables (Option A — raw `| --- |` pipes never pop in or out on cursor movement or click) and add a `/table` slash command to insert a starter table. Plain GFM Markdown remains the on-disk format.

## Read first
- `src/editor/tables.ts` (all types and functions built in Task 065).
- `src/editor/text-menu.ts` and `src/ui/SlashMenu.tsx` (slash commands).
- `src/editor/toggles-extension.ts` (`toggleField`, `isOpen`, `isolateHistory`, `WeakMap` UI handler registration).
- `src/editor/images-extension.ts` (`StateField` + `Decoration.replace` + `EditorView.atomicRanges` pattern).
- `src/ui/Editor.tsx` (extension order, `register*UiHandlers`, `handleOpenExternalLink`, `onOpenPageLinkRef`).
- `src/ui/theme.css` (allowed CSS custom properties — do not invent new colors, fonts, or sizes).

## Steps

### 1. Add `/table` slash command (`src/editor/text-menu.ts`)
- Add `"table"` to `SlashCommandId`.
- Add a command entry to `SLASH_COMMANDS`:
  - `id: "table"`
  - `label: "Table"`
  - `description: "Insert an editable Markdown table"`
  - `keywords: ["grid", "columns", "rows", "spreadsheet", "tab"]`
- In `applySlashCommand(s, trigger, "table")`:
  - Uses `createStarterTable()` from `./tables`.
  - Strips `trigger.from..trigger.to`, then inserts the starter table on its own block line(s) (matching `insertImageBlock` spacing):
    - Prepends `"\n"` if `before.length > 0 && !before.endsWith("\n")`.
    - Appends `"\n"` if `!after.startsWith("\n")`.
    - Places the cursor on the line immediately after the table (`before.length + (needLeading ? 1 : 0) + body.length + 1`).

### 2. Create `src/editor/tables-extension.ts`
Build the CodeMirror 6 extension and its pure helpers using `src/editor/tables.ts` (zero new dependencies):

#### Exported types & pure helpers
1. `TableUiHandlers` and `registerTableUiHandlers(view: EditorView, handlers: TableUiHandlers | null): void`
   ```ts
   export interface TableUiHandlers {
     onOpenLink: (href: string) => void;
     onOpenPageLink: (target: string) => void;
   }
   ```
   Store per-`EditorView` handlers in a `WeakMap` (same pattern as `links-extension.ts` / `page-links-extension.ts`).
2. `tableReplacementSpecs(state: EditorState): MarkdownTable[]`
   - Calls `findTables(state.doc.toString())`.
   - Always includes tables regardless of cursor position (jump-free Option A).
   - If `toggleField` is present on `state` (`state.field(toggleField, false)`), filters out any table inside a closed `<details>` toggle (including toggles hidden by a closed ancestor toggle, using `isOpen` from `./toggles`) so block replace decorations never overlap closed toggle decorations.
3. `nextTableCell(rowCount: number, colCount: number, row: number, col: number, direction: "next" | "prev" | "down"): TableCellTarget | null`
   ```ts
   export interface TableCellTarget {
     row: number;
     col: number;
     appendRow?: boolean;
   }
   ```
   - `row === -1` is the header row; `0..rowCount - 1` are body rows.
   - `"next"` (`Tab`): moves to `(row, col + 1)`; wraps to `(row + 1, 0)` at end of a row; at the very last cell (last column of last body row, or last header column when `rowCount === 0`), returns `{ row: row + 1, col: 0, appendRow: true }`.
   - `"prev"` (`Shift+Tab`): moves to `(row, col - 1)`; wraps to `(row - 1, colCount - 1)` at col 0; returns `null` at `(-1, 0)`.
   - `"down"` (`Enter`): moves to `(row + 1, col)` when `row + 1 < rowCount`, otherwise returns `null`.
4. `tableEditChange(doc: string, table: MarkdownTable, nextData: MarkdownTableData): { from: number; to: number; insert: string } | null`
   - Serializes `nextData` via `serializeTable(nextData)`.
   - Returns `null` if the serialized string already equals `doc.slice(table.from, table.to)`; otherwise returns `{ from: table.from, to: table.to, insert }`.
5. `tablesField` (`StateField`) and `tablesExtension(): Extension`
   - Uses a `StateField` (required by CodeMirror 6 for multi-line `Decoration.replace({ widget, block: true })`).
   - Rebuilds decorations when `tr.docChanged` OR when `tr.state.field(toggleField, false) !== tr.startState.field(toggleField, false)`.
   - Provides both `EditorView.decorations.from(f, (v) => v.decorations)` and `EditorView.atomicRanges.of((view) => view.state.field(f).decorations)` so cursor movement skips cleanly over the table block instead of trapping inside hidden pipes.

#### `MarkdownTableWidget` (`WidgetType`)
- Renders a clean Notion-like HTML table inside `<div class="cm-table-wrap">` → `<div class="cm-table-scroll">` → `<table class="cm-table">` (`<thead>` with `<th>` for headers, `<tbody>` with `<td>` for body rows).
- Implements `eq()`, `updateDOM()` (updates in place when possible to prevent scroll/layout flicker), and `ignoreEvent(): true` (so clicks, typing, Tab, Enter, Backspace, and paste inside the table never get hijacked by CodeMirror).
- **Read mode (default for every cell):**
  - Renders cell contents with `renderTableCellHtml(cellText)` inside `.cm-table-cell-view` (empty cells keep a non-collapsing min-height so they remain easy to click/tap).
  - Applies column `alignments[c]` via `style.textAlign` when `"left" | "center" | "right"`.
  - Clicking `<a data-table-link>` calls `handlers.onOpenLink(href)` (`preventDefault` + `stopPropagation`) without entering edit mode.
  - Clicking `<span class="table-page-link" data-page-target>` calls `handlers.onOpenPageLink(target)` (`preventDefault` + `stopPropagation`) without entering edit mode.
  - Clicking anywhere else in a cell enters single-cell edit mode for `(row, col)`.
- **Single-cell edit mode:**
  - Only the clicked cell switches to an inline auto-sizing `<textarea rows="1" class="cm-table-cell-input">` containing the cell's raw Markdown text (all other cells stay rendered as HTML; no layout jump).
  - Committing a cell edit only dispatches a CodeMirror transaction if the cell text actually changed (`value !== originalValue`), so clicking in and leaving unchanged does not dirty the note or add a no-op undo step.
  - Every table transaction uses `userEvent: "input"` and `annotations: isolateHistory.of("full")` so `Ctrl+Z` cleanly undoes each edit or structural action.
  - Keyboard inside an active cell:
    - `Tab`: commits cell; uses `nextTableCell(..., "next")`. If `appendRow` is true, also appends a row (`insertTableRow`) in the same update and focuses `(target.row, target.col)` after dispatch.
    - `Shift+Tab`: commits cell; moves to `nextTableCell(..., "prev")`.
    - `Enter`: commits cell (`preventDefault`); moves to `nextTableCell(..., "down")` if non-null, otherwise exits edit mode.
    - `Escape`: cancels edit (reverts without dispatching) and exits edit mode.
    - `blur`: commits cell if changed and exits edit mode (careful not to double-commit after `Tab`/`Enter`/`Escape`, and use `mousedown` `e.preventDefault()` on action buttons so clicking action buttons knows the active row/column cleanly).
- **Compact table actions bar (`.cm-table-actions`) below the table:**
  - Lightweight muted buttons that work on both desktop and touch screens:
    - `+ Row` (inserts row after active body row, or at end of table; focuses new row's first cell).
    - `+ Column` (inserts column after active column, or at end; focuses new header cell).
    - `− Row` (deletes active body row, or last body row; disabled when `rows.length === 0`).
    - `− Column` (deletes active column, or last column; disabled when `headers.length <= 1`).
    - `Delete table` (removes the table from the document in one undoable transaction).

### 3. Wire into `src/ui/Editor.tsx`
- Add `tablesExtension()` to the extensions list in `createState` **after** `toggleBlocksExtension()` so `tablesField` reads the updated `toggleField` state in the same transaction.
- Call `registerTableUiHandlers(view, { onOpenLink: (href) => void handleOpenExternalLink(href), onOpenPageLink: (target) => onOpenPageLinkRef.current?.(target) })` on mount, and `registerTableUiHandlers(view, null)` on unmount.

### 4. Style tables in `src/ui/App.css`
- Use only existing CSS custom properties from `src/ui/theme.css`.
- Style `.cm-table-wrap`, `.cm-table-scroll`, `.cm-table`, `th`, `td`, `.cm-table-cell-editing`, `.cm-table-cell-view`, `.cm-table-cell-input`, inline `code`, `a[data-table-link]`, `.table-page-link`, and `.cm-table-actions` / `.cm-table-action-btn` cleanly (subtle borders, `--bg-sidebar` header tint, `--accent` active cell highlight, horizontal scroll on narrow screens).

## Screenshots
Open the app on sample/test notes (never any real notes repo or private notes) and save screenshots in `tasks/screenshots/066/`:
1. `table-rendered.png` — a rendered Notion-like table with inline formatting (`**bold**`, `*italic*`, `` `code` ``, link, `[[Page link]]`, and left/center/right alignment) and no raw `|` pipes visible.
2. `table-cell-editing.png` — editing one cell inline while the rest of the table stays cleanly rendered.
3. `slash-table.png` — the `/` slash menu showing the `Table` command.

## Tests
- `tests/tables-extension.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Column alignment toggle buttons or drag-to-reorder rows/columns.
- Copy-as-formatted HTML `<table>` export or Notion HTML table importer changes.
- Editing raw table Markdown source directly.

## Done when
- [x] `/table` slash command added in `src/editor/text-menu.ts`.
- [x] `src/editor/tables-extension.ts` implements the jump-free editable table widget, toggle awareness, keyboard navigation, and table actions cleanly with zero new dependencies.
- [x] `src/ui/Editor.tsx` wires `tablesExtension()` and `registerTableUiHandlers`.
- [x] `src/ui/App.css` styles the table widget using `src/ui/theme.css` variables.
- [x] `tests/tables-extension.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Screenshots saved in `tasks/screenshots/066/`.
- [x] Pull request opened with the description from `AGENTS.md`.
