# Task 008: Create, rename and delete pages

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Let the user create pages (top level and sub-pages), rename them and delete them, from the tree on Windows and from the phone screens. Delete is permanent in this task, with a clear warning; the 30-day trash comes in task 009 and replaces it. "Move to…" comes in task 010. Task 007 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Notes and nested pages" (create, rename, delete, the warning), "Page names", "Navigation and search" (F2), "Shortcuts" (Alt+N, Alt+Shift+N).
- `src/core/pages.ts` (`createPage`, `rename`, `deletePage`, `PageError`), `src/core/autosave.ts`, `src/ui/`.

## Core logic: `src/core/page-paths.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
import type { TreeNode } from "./pages";

/** True if `path` is `ancestor` or a page below it. Whole names only: "Workshop" is not inside "Work". */
export function isSameOrInside(path: string, ancestor: string): boolean;

/** After `from` became `to` (rename or move): the new path of `path`, or `path` unchanged if not affected. */
export function remapPath(path: string, from: string, to: string): string;
export function remapPaths(paths: ReadonlySet<string>, from: string, to: string): Set<string>;

/** A new set without `ancestor` and the pages below it. */
export function dropInside(paths: ReadonlySet<string>, ancestor: string): Set<string>;

/** Number of pages below `path`, at every level. 0 if it isn't in the tree. */
export function countSubPages(tree: TreeNode[], path: string): number;

/** The message shown to the user for an error from PageStore. See the tests for the exact wording. */
export function pageErrorMessage(err: unknown): string;
```

## Rules for every action
- **Save first:** `await autosaver.flush()` before any create, rename or delete. If something is still unsaved after the flush (a save failed), don't run the action; show the save error instead.
- **After a rename:** reload the tree; update the open page, the keyboard selection and the expanded set with `remapPath` / `remapPaths`, so the same page stays open and the tree looks the same.
- **After a delete:** reload the tree; remove the deleted pages from the expanded set (`dropInside`); if the open page was the deleted page or below it, close it ("Choose a page"; on the phone, back to the tree).
- **After a create:** reload the tree, expand the parent, open the new page; on Windows put the cursor in the editor.
- Errors from `PageStore` are shown with `pageErrorMessage`. Never show note text.

## Screen spec (Windows, wide layout)
```
┌──────────────────────┬────────────
│ Notes Editor      +  │ Work › Week 2
│ ▸ Archive            │
│ ▾ Work           ⋯   │   ← ⋯ appears on the hovered or selected row
│   ▸ Week 2           │
│     [Week 3_______]  │   ← inline name box (new page or rename)
│      A page named "Week 3" already exists here.   (--error, --text-size-small)
│   home               │
└──────────────────────┴────────────
```
- **"+" in the sidebar header**: new top-level page.
- **Row menu** ("⋯" button on the hovered or keyboard-selected row, or right-click on a row): **New sub-page**, **Rename**, **Delete**. A small popup with `--bg`, `--border`, `--radius`; closes on Esc, on click outside, or after choosing.
- **Keys** (when the tree has focus): F2 renames the selected page; Delete deletes it (with the dialog). Anywhere in the app: Alt+N new top-level page; Alt+Shift+N new sub-page of the open page (or top level if none is open).
- **Name box** (create and rename): an input in the tree, at the row's place and indent (for a new page, as the parent's first child, expanding the parent). Placeholder "Page name". For rename it starts with the current name, all selected. Enter confirms, Esc cancels. Clicking elsewhere confirms if the box isn't empty, otherwise cancels. On an error the box stays open with the message below it, so the user can fix the name.
- **Delete dialog** (centred, over a dimmed page):
  ```
  Delete "Work"?
  Its 3 sub-pages will be deleted too.          ← only if it has sub-pages ("1 sub-page")
  This can't be undone yet.                     ← --text-muted; task 009 replaces this with the trash
                                [Cancel]  [Delete]
  ```
  Delete is styled with `--error`. Enter = Delete, Esc = Cancel. Focus starts on Cancel.

## Screen spec (phone, narrow layout)
- Tree screen header: "Notes Editor" and a "+" button (new top-level page).
- Long-press on a row opens the same menu (New sub-page, Rename, Delete) as a list at the bottom of the screen, rows `--row-height-touch` tall, with Cancel.
- Page screen top bar: a "⋯" button at the right with **New sub-page**, **Rename**, **Delete** for the open page.
- New page / rename: a small centred dialog with the name box, the error line, and Cancel / OK (instead of the inline box). OK on the keyboard's Enter.
- Delete: the same dialog as on Windows.

## Where
- `src/core/page-paths.ts`.
- `src/ui/`: components as you see fit (e.g. `RowMenu.tsx`, `NameBox.tsx`, `ConfirmDialog.tsx`). Use `theme.css` variables only; if you need a new one (e.g. a dim overlay colour), ask in the pull request.

## Screenshots
Sample tree from task 006 only.
- Windows: `windows-menu.png` (row menu open), `windows-name-error.png` (name box with the clash error), `windows-delete.png` (delete dialog for Work with its sub-pages count).
- Android emulator: `android-menu.png` (long-press menu), `android-new-page.png` (new page dialog).
- Check, no screenshot: rename Work while Week 2 is open and has just been edited: the edit is saved, Week 2 stays open under the new name, and Work stays expanded.

## Tests
- `tests/page-paths.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Trash (task 009), Move to… and drag and drop (task 010).
- Undo for page actions, multi-select, page icons.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/008/` and the rename check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
