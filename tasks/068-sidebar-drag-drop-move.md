# Task 068: Sidebar drag-and-drop to move/reparent notes

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Let desktop users drag any page in the left sidebar and drop it onto another page (to move it under that page as a sub-page) or onto the top-level root drop target (to move a nested page back to top level), reusing the existing safe `Move to…` pipeline (`store.move`, `[[Page links]]` remapping, favorites/recent/fold/peek remapping, and collision/long-path checks).

## Read first
- `src/core/move-targets.ts` (`moveTargets`, `isSameOrInside`, `splitPath`).
- `src/ui/PageTree.tsx` (`PageTreeProps`, `tree-list`, `renderSectionRow`, `PAGES` tree rows).
- `src/ui/App.tsx` (`handleMove` around line 3499, `showNoticeToast`, `pageErrorMessage`).
- `src/ui/theme.css` (allowed CSS custom properties — do not invent new colors, fonts, or sizes).

## Steps

### 1. Add pure drop validation helper in `src/core/move-targets.ts`
Export:
```ts
export function canDropPage(
  sourcePath: string,
  targetParentPath: string,
): boolean
```
- Returns `false` when:
  - `sourcePath.trim() === ""`
  - `targetParentPath !== ""` and `isSameOrInside(targetParentPath, sourcePath)` (cannot drop onto itself or any descendant)
  - `splitPath(sourcePath).parent === targetParentPath` (already directly under that parent — no-op)
- Returns `true` otherwise (including sibling/prefix-similar names like `"Work"` → `"Workshop"` and nested pages dropped onto `""` top level).

### 2. Add sidebar drag-and-drop in `src/ui/PageTree.tsx`
- Add optional prop to `PageTreeProps`:
  ```ts
  onMovePage?: (sourcePath: string, targetParentPath: string) => void | Promise<void>;
  ```
- Export or define constant `PAGE_DRAG_MIME = "application/x-notes-editor-page"` so drags never trigger the editor's `"Files"` drop handler.
- On desktop (`!narrow && Boolean(onMovePage) && inlineEdit === null`):
  - Make page rows in the `PAGES` tree (and `Favorites` / `Recent` section rows) draggable (`draggable={canDragRow}`). Keep inline rename/create rows and narrow/touch layout non-draggable (`draggable={false}`).
  - Track `draggingPath` (state + ref so `dragOver` can check validity synchronously) and `dropTargetPath: string | null` (`""` for top level, or a target page path).
  - On `dragStart`:
    - Record `draggingPath` in state and ref.
    - Call `e.dataTransfer.setData("application/x-notes-editor-page", row.path)` and `e.dataTransfer.effectAllowed = "move"`.
  - On `dragOver` on any page row (`targetPath`):
    - Check `canDropPage(dragging, targetPath)`.
    - If valid: `e.preventDefault(); e.dataTransfer.dropEffect = "move";` and set `dropTargetPath` to `targetPath`.
    - If the hovered target row in `PAGES` has children and is collapsed, schedule a ~600 ms timer to call `onToggleExpand(targetPath)` so users can hover-expand a parent and drop into a deeper child (clear the timer when leaving that row or ending the drag).
    - If invalid: do not call `e.preventDefault()` and clear `dropTargetPath` if it was this row.
  - **Top-level drop target** (only active when `draggingPath !== null && canDropPage(draggingPath, "")`):
    - Allow dropping onto the `"Pages"` section header (`.sidebar-section-label`) and onto a subtle `.tree-root-drop-zone` strip at the bottom of `.tree-list` (e.g. `"Drop here to move to top level"`, visible only while dragging a nested page).
    - Highlight with `.is-drop-target` when hovered during drag.
  - On `drop` (row or top-level target):
    - `e.preventDefault(); e.stopPropagation();`
    - Resolve `source = draggingPathRef.current || e.dataTransfer.getData("application/x-notes-editor-page")`.
    - Clear all drag state and timers.
    - If `source && canDropPage(source, targetParentPath)`, call `void onMovePage?.(source, targetParentPath)`.
  - On `dragEnd`: clear all drag state and auto-expand timers cleanly.
  - Apply `.is-dragging` on the row being dragged and `.is-drop-target` on the active valid target row / top-level zone.

### 3. Wire `onMovePage` in `src/ui/App.tsx`
- Extract the core move logic from `handleMove` into a shared helper `movePageToParent(moving: string, newParent: string)` so both the `Move to…` dialog and sidebar drag-and-drop run the exact same safe pipeline (`flushBeforeAction` → `store.move` → update tree, `expanded`, `selectedPath`, `openPath`, `navHistory`, `deviceState`, `favorites`, `foldState`, `peekState` → `refreshOpenPageFromDisk` → `warnIfLongPath` → `notifyStructuralChange`).
- Add `handleDropMove(moving: string, newParent: string)`:
  - Guard against concurrent moves (`moveBusyRef`), check `canDropPage(moving, newParent)`.
  - Run `movePageToParent(moving, newParent)`.
  - On error (e.g. name collision at target), show `showNoticeToast(pageErrorMessage(err))`.
- Pass `onMovePage={handleDropMove}` to `<PageTree />`.

### 4. Style drag states in `src/ui/App.css`
- Use only `src/ui/theme.css` variables:
  - `.tree-row.is-dragging { opacity: 0.45; }`
  - `.tree-row.is-drop-target` with `--bg-selected` background and `inset 0 0 0 2px var(--accent)` outline.
  - `.sidebar-section-label.is-drop-target` and `.tree-root-drop-zone` (subtle dashed `--border`, switching to `--accent` + `--bg-selected` when `.is-drop-target`).

## Screenshots
Open the app on sample/test notes (never any real notes repo or private notes) and save screenshots in `tasks/screenshots/068/`:
1. `drag-hover-target.png` — dragging a page over another page in the sidebar showing the `.is-dragging` source and `.is-drop-target` highlight (and root drop zone if dragging a nested page).
2. `after-drop-reparented.png` — sidebar after dropping, showing the page nested under its new parent cleanly.

## Tests
- `tests/sidebar-drag-drop.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`npm test`), TypeScript (`npm run typecheck`), build (`npm run build`), and Cargo (`npm run test:rust`) checks must pass.

## Out of scope
- Custom manual sort order between sibling pages (pages remain naturally sorted by name per `docs/DECISIONS.md`).
- Dragging editor text/blocks into the sidebar.
- Touch/Android drag-and-drop (Android keeps long-press → `Move to…`).

## Done when
- [x] `canDropPage` exported from `src/core/move-targets.ts`.
- [x] `src/ui/PageTree.tsx` supports dragging pages onto valid target pages (with hover auto-expand) and onto the top-level drop zone.
- [x] `src/ui/App.tsx` wires `onMovePage` through the shared safe `movePageToParent` pipeline with toast error reporting.
- [x] `src/ui/App.css` styles `.is-dragging`, `.is-drop-target`, and `.tree-root-drop-zone` using `theme.css` variables.
- [x] `tests/sidebar-drag-drop.test.ts` passes (without editing it).
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Screenshots saved in `tasks/screenshots/068/`.
- [x] Pull request opened with the description from `AGENTS.md`.
