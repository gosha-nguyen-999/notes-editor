# Task 012: Quick switcher and recent pages

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Ctrl+P opens a box to jump to any page by typing part of its name. With nothing typed, it lists recent pages. On the phone it is the "Go to page" screen. Task 011 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Navigation and search" (quick switcher, recent pages list), "Shortcuts" (Ctrl+P).
- `src/core/fold.ts` (`foldText`, `matchesQuery`), `src/core/device-state.ts` (`places` is most recent first), `src/ui/MoveDialog.tsx` (a similar dialog), `src/ui/App.tsx`.

## Core logic: `src/core/switcher.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
import type { TreeNode } from "./pages";

export interface SwitcherItem {
  path: string;
  name: string;
  parentLabel: string; // parent names joined with " › ", "" for a top-level page
}

/** `recent`: page paths, most recent first. `current`: the open page, never listed.
 *  Blank query: the recent pages that still exist, in that order.
 *  Query: pages whose full label ("Work › Week 2") matches with matchesQuery, in three groups:
 *  name starts with the query, then name contains every word, then the rest (matched through parent names).
 *  Within a group: recent pages first (most recent first), then tree order. At most `limit` results. */
export function switcherResults(
  tree: TreeNode[],
  recent: string[],
  query: string,
  current: string | null,
  limit?: number, // default 50
): SwitcherItem[];
```

## Recent pages
- The recent list is `deviceState.places.map(p => p.path)`; no new storage.
- Opening a page now counts as a visit: call `rememberPlace` when a page opens (with its saved place, or `{cursor: 0, scrollTop: 0}`), so it moves to the front even if the cursor never moves.

## Screen spec (Windows, wide layout)
```
          ┌──────────────────────────────────────┐
          │ [Go to page_______________________]  │
          │  Week 10            Work             │  ← highlighted
          │  Week 1             Archive          │
          │  Mon                Work › Week 2    │  ← parentLabel in --text-muted, right side
          └──────────────────────────────────────┘
```
- **Ctrl+P** anywhere opens it (also when the editor has focus; it replaces CodeMirror's default for Ctrl+P if any). Pressing Ctrl+P again while open closes it.
- Near the top of the window (about 15% down), about 520 px wide, over a dimmed page like the 008 dialogs. No title, no buttons.
- The box has focus. Typing filters at once. ↑/↓ move the highlight (wrapping), Enter opens the highlighted page, Esc or a click outside closes it. Clicking a row opens that page. The highlight starts on the first row.
- Empty query and no recent pages: "Type to find a page." in `--text-muted`. Query with no results: "No matching pages."
- Opening a page: flush the autosave first (as in `openPage`), expand its parents in the tree, select it.

## Screen spec (phone, narrow layout)
- A search button (magnifier, drawn with CSS or an inline SVG; no icon library) in the tree screen header, left of "+". It opens a full-screen "Go to page" screen: a back button and the box in the top bar, results below with rows `--row-height-touch` tall, name above the parent label.
- The keyboard opens with it (this screen is for typing). Back closes it. Choosing a page opens the page screen; Back from there returns to the tree, not to the switcher.

## Screenshots
Sample tree from task 006 only; visit a few pages first.
- Windows: `windows-recent.png` (empty query with recent pages), `windows-query.png` (query "week").
- Android emulator: `android-switcher.png` (query "w", keyboard open).
- Check, no screenshot: with Week 2 open and just edited, Ctrl+P → home: the edit is saved; Ctrl+P again lists Week 2 first.

## Tests
- `tests/switcher.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Searching page text (task 013), creating a page from the switcher, commands in the switcher.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/012/` and the check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
