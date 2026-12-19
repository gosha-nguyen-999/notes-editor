# Task 067: Notion-style floating table menu (`⋯` button & right-click context menu)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Remove the always-visible static action bar under tables and replace it with a clean Notion-style floating menu (`.row-menu` on desktop, `.bottom-sheet` on narrow/phone screens, matching `ToggleMenu.tsx`) triggered by:
1. A subtle floating `⋯` button at the top-right corner of the table (hidden while idle; shown only on hover or while editing a cell).
2. Right-clicking (`contextmenu`) any cell (`<th>` or `<td>`) in the table, targeting that exact row and column.

## Read first
- `src/editor/tables.ts` and `src/editor/tables-extension.ts`.
- `src/ui/ToggleMenu.tsx` and `src/ui/RowMenu.tsx` (exact popup + narrow bottom-sheet pattern, Escape/outside-click handling, viewport clamping).
- `src/ui/Editor.tsx` (how `toggleMenu` / `<ToggleMenu />` is wired and closed on scroll).
- `src/ui/App.css` (`.md-toggle-menu-btn`, `.row-menu`, `.row-menu-item`, `.bottom-sheet`, `.cm-table-*`).
- `src/ui/theme.css` (allowed CSS custom properties — do not invent new colors, fonts, or sizes).

## Steps

### 1. Replace static action bar with `⋯` trigger, right-click handler, and menu action helpers in `src/editor/tables-extension.ts`
Export the following types and functions:
```ts
export type TableMenuAction =
  | "insert-row-above"
  | "insert-row-below"
  | "delete-row"
  | "insert-col-left"
  | "insert-col-right"
  | "delete-col"
  | "delete-table";

export interface TableMenuRequest {
  tableFrom: number;
  /** Target row (`-1` for header, `0..rowCount-1` for body row, `null` when opened without a specific cell). */
  row: number | null;
  /** Target column (`0..colCount-1`, or `null` when opened without a specific cell). */
  col: number | null;
  rowCount: number;
  colCount: number;
  anchor: { x: number; y: number };
}
```
- Extend `TableUiHandlers`:
  ```ts
  export interface TableUiHandlers {
    onOpenLink: (href: string) => void;
    onOpenPageLink: (target: string) => void;
    onOpenMenu?: (req: TableMenuRequest) => void;
  }
  ```
- Export pure helper `applyTableMenuAction(data: MarkdownTableData, action: Exclude<TableMenuAction, "delete-table">, row: number | null, col: number | null): { data: MarkdownTableData; focus: { row: number; col: number } | null }`:
  - `"insert-row-above"`: when `row !== null && row >= 0`, inserts an empty row before `row` (`insertTableRow(data, row - 1)`) and returns `focus: { row, col: col ?? 0 }`; otherwise (header or `null`) returns `{ data, focus: null }` (no-op).
  - `"insert-row-below"`:
    - `row !== null && row >= 0` → `insertTableRow(data, row)`, `focus: { row: row + 1, col: col ?? 0 }`.
    - `row === -1` → `insertTableRow(data, -1)` (first body row), `focus: { row: 0, col: col ?? 0 }`.
    - `row === null` → `insertTableRow(data, data.rows.length - 1)` (append at end), `focus: { row: data.rows.length, col: 0 }`.
  - `"delete-row"`:
    - When `data.rows.length === 0` or `row === -1`, returns `{ data, focus: null }` (never deletes header).
    - Otherwise deletes `row ?? data.rows.length - 1` via `deleteTableRow` and returns `focus: null`.
  - `"insert-col-left"`:
    - `targetCol = col ?? 0`; calls `insertTableColumn(data, targetCol - 1)`, returns `focus: { row: row ?? -1, col: targetCol }`.
  - `"insert-col-right"`:
    - `targetCol = col ?? data.headers.length - 1`; calls `insertTableColumn(data, targetCol)`, returns `focus: { row: row ?? -1, col: targetCol + 1 }`.
  - `"delete-col"`:
    - When `data.headers.length <= 1`, returns `{ data, focus: null }` (always keeps ≥ 1 column).
    - Otherwise deletes `col ?? data.headers.length - 1` via `deleteTableColumn`, returns `focus: null`.
- Export `runTableMenuAction(view: EditorView, tableFrom: number, action: TableMenuAction, row: number | null, col: number | null): void`:
  - Finds the table in `view.state.field(tablesField, false)` matching `table.from === tableFrom`.
  - For `"delete-table"`, deletes the table block (including one adjacent newline cleanly) with `isolateHistory.of("full")` and focuses `view`.
  - For all other actions, runs `applyTableMenuAction`, computes `tableEditChange`, sets `pendingFocusByView` if `focus` is non-null, and dispatches with `userEvent: "input"` and `annotations: isolateHistory.of("full")`.
- Update `TableWidgetController`:
  - Remove the always-visible `.cm-table-actions` row and its 5 inline buttons.
  - Add a subtle floating `⋯` button (`.cm-table-menu-btn`, `type="button"`, `tabIndex = -1`, `aria-label="Table actions"`, `title="Table actions"`, `textContent = "⋯"`) inside `.cm-table-wrap`.
    - On `mousedown`: `e.preventDefault(); e.stopPropagation();` so clicking `⋯` preserves `this.activeCell` and pending edits.
    - On `click`: capture `activeCell` (`row`/`col`, or `null` if not editing), commit any pending cell edit first (`this.commitActiveCell(null, false)`), then call `tableUiHandlers.get(this.view)?.onOpenMenu?.({ tableFrom: this.table.from, row, col, rowCount: this.table.rows.length, colCount: this.table.headers.length, anchor: { x: rect.right, y: rect.bottom + 4 } })`.
  - On each cell (`<th>` and `<td>`), add a `contextmenu` listener:
    - `e.preventDefault(); e.stopPropagation();`
    - Commit any pending edit in the currently active cell (`this.commitActiveCell(null, false)`) without discarding edits.
    - Call `tableUiHandlers.get(this.view)?.onOpenMenu?.({ tableFrom: this.table.from, row, col, rowCount: this.table.rows.length, colCount: this.table.headers.length, anchor: { x: e.clientX, y: e.clientY } })`.
  - Toggle class `is-editing` on `.cm-table-wrap` whenever cell edit mode starts/ends.

### 2. Create `src/ui/TableMenu.tsx`
Model directly on `src/ui/ToggleMenu.tsx` and `src/ui/RowMenu.tsx`:
- Renders a floating `.row-menu.table-menu` (`role="menu"`, `aria-label="Table actions"`) clamped to the viewport on wide screens, and a `.bottom-sheet` inside `.modal-backdrop.sheet-backdrop` when `narrow` is true.
- Closes on `Escape` and outside `pointerdown`.
- Menu items (grouped with a thin `.row-menu-sep` / `.sheet-divider` between row, column, and table sections):
  - `Insert row above` (disabled when `row === null || row < 0`)
  - `Insert row below`
  - `Delete row` (disabled when `rowCount === 0 || row === -1`)
  - *(divider)*
  - `Insert column left`
  - `Insert column right`
  - `Delete column` (disabled when `colCount <= 1`)
  - *(divider)*
  - `Delete table` (`.is-danger`)

### 3. Wire `<TableMenu />` in `src/ui/Editor.tsx`
- Add `[tableMenu, setTableMenu] = useState<TableMenuRequest | null>(null)` state.
- Pass `onOpenMenu: (req) => { setToggleMenu(null); setLinkPopup(null); setPageLinkPopup(null); setSlashMenu(null); setTableMenu(req); }` into `registerTableUiHandlers`.
- Clear `setTableMenu(null)` on scroll, page switch, and unmount.
- Render `<TableMenu ... />` when `tableMenu` is non-null, invoking `runTableMenuAction(view, tableMenu.tableFrom, action, tableMenu.row, tableMenu.col)` and closing the menu.

### 4. Update CSS in `src/ui/App.css`
- Remove the old static `.cm-table-actions` / `.cm-table-action-btn` styles.
- Set `position: relative;` on `.cm-table-wrap`.
- Style `.cm-table-menu-btn` as a compact floating `⋯` button at the top-right corner of `.cm-table-wrap` (`position: absolute; top: 4px; right: 4px; z-index: 5;`), using `theme.css` variables:
  - Hidden by default (`opacity: 0; pointer-events: none;`), revealed on `.cm-table-wrap:hover .cm-table-menu-btn`, `.cm-table-wrap:focus-within .cm-table-menu-btn`, `.cm-table-wrap.is-editing .cm-table-menu-btn`, and `.cm-table-menu-btn:focus-visible`.
  - Clean subtle surface (`background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius); color: var(--text-muted);`) with `--bg-hover` / `--text` on hover.
- Add `.row-menu-sep` (1px `--border` divider inside `.row-menu`) and disabled styling for `.row-menu-item:disabled` / `.sheet-item:disabled` (if not already present).

## Screenshots
Open the app on sample/test notes (never any real notes repo or private notes) and save screenshots in `tasks/screenshots/067/`:
1. `table-idle.png` — table at rest (not hovered, not editing): clean table with NO visible buttons or action bar.
2. `table-hover-dots.png` — table hovered/editing showing the subtle floating `⋯` button at the top-right corner.
3. `table-context-menu.png` — floating table menu open (via `⋯` click or right-click on a cell) showing row/column/delete actions.

## Tests
- `tests/table-floating-menu.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Column alignment toggle items or drag-to-reorder rows/columns.

## Done when
- [x] Static `.cm-table-actions` bar removed; tables show zero buttons when idle.
- [x] Subtle floating `⋯` button appears on hover / cell edit, and right-clicking any cell opens the floating menu for that cell.
- [x] `src/editor/tables-extension.ts` exports `applyTableMenuAction`, `runTableMenuAction`, `TableMenuAction`, and `TableMenuRequest`.
- [x] `src/ui/TableMenu.tsx` renders the floating menu (desktop popup + narrow bottom sheet) and is wired in `src/ui/Editor.tsx`.
- [x] `tests/table-floating-menu.test.ts` passes (without editing it).
- [ ] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Screenshots saved in `tasks/screenshots/067/`.
- [x] Pull request opened with the description from `AGENTS.md`.
