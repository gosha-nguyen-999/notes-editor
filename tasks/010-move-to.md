# Task 010: Move to…

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Let the user move a page (with its sub-pages) under another page or to the top level, by picking the destination from a searchable list. Task 009 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Notes and nested pages" (create, rename, move), "Navigation and search" (accent-insensitive matching), the Android menu (page actions include Move to).
- `tasks/008-create-rename-delete.md` ("Rules for every action"), `src/core/pages.ts` (`move`, `PageError` "clash" / "into-itself"), `src/core/page-paths.ts`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`.

## Core logic
Pure TypeScript. The tests rely on these exact names.

`src/core/fold.ts` (search tasks 012 and 013 will reuse it):
```ts
/** For matching: NFC, lower case, Vietnamese (and other) accent marks removed, đ/Đ → d. */
export function foldText(text: string): string;
/** True if every word of `query` (split on spaces) appears somewhere in `text`, after foldText on both. A blank query matches. */
export function matchesQuery(text: string, query: string): boolean;
```

`src/core/move-targets.ts`:
```ts
import type { TreeNode } from "./pages";

export interface MoveTarget {
  path: string;     // "" for the top level
  label: string;    // "Top level", or the names from the top joined with " › "
  depth: number;    // 0 for the top level and top-level pages
  current: boolean; // true for the page's current parent (or the top level)
}

/** Places `moving` can go: "Top level" first, then every page in tree order, without `moving` and the pages below it.
 *  With a query, only targets whose label matches (matchesQuery), still in that order. */
export function moveTargets(tree: TreeNode[], moving: string, query: string): MoveTarget[];
```

## Rules
- Task 008's rules apply: `await autosaver.flush()` first; errors from `PageStore` shown with `pageErrorMessage`.
- **After a move:** like a rename. Reload the tree; update the open page, the selection and the expanded set with `remapPath` / `remapPaths` (from = old path, to = new path), and expand the new parent so the page is visible. The open page stays open, with its editor state, as with rename in 008.
- A target marked `current` is shown but can't be chosen (moving there changes nothing).

## Screen spec (Windows, wide layout)
```
          ┌──────────────────────────────────────┐
          │ Move "Week 2" to…                    │
          │ [Search pages_____________________]  │
          │  Top level                           │
          │  Archive                             │
          │    Old                               │
          │  home                                │
          │  Work                    (current)   │  ← --text-muted, not clickable
          │    Week 10                           │  ← highlighted row
          │ A page named "Week 2" already exists here.   (--error, only after a failed move)
          │                              [Cancel]│
          └──────────────────────────────────────┘
```
- Opened from the row menu, the page "⋯" menu, and the right-click menu: a new item **Move to…** between Rename and Delete. Shortcut: none in v1.
- Centred dialog over the dimmed page, like the 008 dialogs, about 420 px wide; the list scrolls inside it (at most about 60% of the window height).
- Without a query, rows are indented by `depth` and show the page's name only. With a query, rows show the full `label` without indent, so the user can tell same-named pages apart.
- The search box has focus when it opens. Typing filters at once. ↑/↓ move the highlight (skipping the current row), Enter moves to the highlighted row, Esc cancels. Clicking a row moves there. The highlight starts on the first row that isn't current.
- No rows: "No matching pages." in `--text-muted`.
- On an error (e.g. a clash), the dialog stays open with the message under the list.

## Screen spec (phone, narrow layout)
- **Move to…** in the long-press menu and in the page screen's "⋯" menu.
- The same dialog, full width with a small margin, rows `--row-height-touch` tall. The keyboard does not open by itself; tapping the search box opens it.

## Screenshots
Sample tree from task 006 only.
- Windows: `windows-move.png` (dialog for Week 2, no query), `windows-move-search.png` (query "old"), `windows-move-clash.png` (create a top-level "Week 2" first, then try moving Work › Week 2 to the top level).
- Android emulator: `android-move.png`.
- Check, no screenshot: open Week 2, type, then move it to Archive at once: the edit is saved, Week 2 stays open as Archive › Week 2, and Archive is expanded.

## Tests
- `tests/move-targets.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Drag and drop in the tree.
- Moving several pages at once, keyboard shortcut for Move to…, recent destinations.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/010/` and the move check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
