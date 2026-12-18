# Task 067: Floating table action menu (hide when idle)

Status: To do
<!-- To do → In progress → In review → Done -->

## Goal
Turn the table action bar (`+ Row`, `+ Column`, `− Row`, `− Column`, `Delete table`) into a compact floating menu pill (matching `.selection-menu`) that stays completely hidden while reading a note and only appears when hovering the table or editing a cell — without shifting document layout.

## Read first
- `src/editor/tables-extension.ts` (`TableWidgetController`).
- `src/ui/App.css` (`.selection-menu` around line 4235 and `.cm-table-*` around line 4380).
- `src/ui/theme.css` (allowed CSS custom properties — do not invent new colors, fonts, or sizes).

## Steps

### 1. Update `src/editor/tables-extension.ts`
- Keep `.cm-table-wrap` as the positioning container and `.cm-table-actions` as the floating menu element inside it (`role="toolbar"`, `aria-label="Table actions"`).
- Insert a thin separator `<span class="cm-table-action-sep" aria-hidden="true"></span>` between `− Column` and `Delete table` inside `.cm-table-actions`.
- Toggle the class `is-editing` on `this.root` (`.cm-table-wrap`) whenever cell edit mode is entered or exited (`enterEditMode`, `cancelActiveCell`, `commitActiveCell`, `dispatchTableTransform`, `handleDeleteTable`, and `update()` when `contentChanged` clears `activeCell`).

### 2. Style `.cm-table-actions` as a floating overlay in `src/ui/App.css`
- Set `position: relative;` on `.cm-table-wrap`.
- Style `.cm-table-actions` as a compact floating pill matching `.selection-menu`:
  - `position: absolute; top: calc(100% + 4px); left: 0; z-index: 25;` (takes zero vertical space when hidden; never shifts text below the table and never clips at the top of the page).
  - `display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px; max-width: 100%;`
  - `padding: 3px 4px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); box-shadow: 0 6px 20px color-mix(in srgb, var(--text) 14%, transparent);`
  - Hidden by default: `opacity: 0; pointer-events: none; transform: translateY(-2px); transition: opacity 120ms ease, transform 120ms ease;`
  - Visible on hover or while editing:
    ```css
    .cm-table-wrap:hover .cm-table-actions,
    .cm-table-wrap:focus-within .cm-table-actions,
    .cm-table-wrap.is-editing .cm-table-actions {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0);
    }
    ```
  - Add an invisible hover bridge (`.cm-table-actions::before { content: ""; position: absolute; left: 0; right: 0; top: -6px; height: 6px; }`) so moving the cursor from the bottom edge of the table down onto the floating menu never drops `:hover`.
- Style `.cm-table-action-btn` cleanly as ghost pill buttons (matching `.selection-menu-btn`: `border: none; background: transparent; border-radius: 5px;`), with `.cm-table-action-sep` (`width: 1px; height: 18px; margin: 0 2px; background: var(--border);`), and subtle `--error` hover tint on `.cm-table-action-danger`.
- Remove any always-visible bottom spacing or `margin-left: auto` meant for a full-width static bar.

## Screenshots
Open the app on sample/test notes (never any real notes repo or private notes) and save screenshots in `tasks/screenshots/067/`:
1. `table-idle.png` — table at rest (not hovered, not editing): clean table with NO action bar visible below it.
2. `table-floating-menu.png` — table while editing a cell (or hovered): floating pill menu visible cleanly below the table without shifting surrounding text.

## Tests
- `tests/table-floating-menu.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- New table actions (alignment picker, column resizing, drag-to-reorder).

## Done when
- [ ] `.cm-table-actions` is a floating pill menu hidden when idle and shown on hover / cell edit without layout shift.
- [ ] `src/editor/tables-extension.ts` adds `.cm-table-action-sep` and toggles `is-editing` on `.cm-table-wrap`.
- [ ] `tests/table-floating-menu.test.ts` passes (without editing it).
- [ ] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [ ] Screenshots saved in `tasks/screenshots/067/`.
- [ ] Pull request opened with the description from `AGENTS.md`.
