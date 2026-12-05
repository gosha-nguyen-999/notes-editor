# Task 006: Page tree and page view

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
The first real screen: the page tree in a sidebar, with a breadcrumb and the open page's text beside it. On a narrow screen (the phone), the tree and the page take turns filling the screen. Pages are only viewed in this task. Editing comes in task 007; create, rename, move and delete come in task 008. Task 005 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Notes and nested pages" (sidebar, breadcrumb, Android), "Navigation and search" (keyboard navigation of the tree), "Users and platforms" (light mode); section 3, "Interface workflow" and "Platform-layer rule".
- `src/ui/theme.css`: the shared style file. Use its variables for every font, size, spacing and colour. Don't add new ones; if one is missing, ask in the pull request.
- `src/core/pages.ts` (`PageStore`, `TreeNode`) and `src/platform/index.ts` (`notesFileSystem`).

## Core logic: `src/core/tree-view.ts`
Pure TypeScript, so it's tested without a screen. The tests rely on these exact names:
```ts
import type { TreeNode } from "./pages";

export interface Row { path: string; name: string; depth: number; hasChildren: boolean; expanded: boolean }

/** The rows the tree shows, top to bottom. Children appear only when their parent and every ancestor are expanded. */
export function visibleRows(tree: TreeNode[], expanded: ReadonlySet<string>): Row[];

/** One part per level: "Work/Week 2" → [{name: "Work", path: "Work"}, {name: "Week 2", path: "Work/Week 2"}]. "" → []. */
export function breadcrumb(path: string): { name: string; path: string }[];

/** A new set with every parent of `path` expanded (not `path` itself). */
export function expandTo(path: string, expanded: ReadonlySet<string>): Set<string>;

export type NavKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End";

/** Keyboard movement in the tree. Always returns a new `expanded` set. */
export function navigateTree(
  tree: TreeNode[], expanded: ReadonlySet<string>, selected: string | null, key: NavKey,
): { selected: string | null; expanded: Set<string> };
```
Keys (the usual tree behaviour):
- Up / Down: previous / next visible row; stay put at the ends. With nothing selected (or a selection that isn't visible), Down and Home go to the first row, Up and End to the last.
- Right: on a collapsed page with children, expand it. On an expanded page, go to its first child. Otherwise nothing.
- Left: on an expanded page, collapse it. Otherwise go to its parent; at the top level, nothing.

## Screen spec

**Wide layout (700px and wider: Windows)**
```
┌──────────────────────┬──────────────────────────────────────────┐
│ Notes Editor         │ Work › Week 2                            │
│                      │──────────────────────────────────────────│
│ ▸ Archive            │ # Week 2                                 │
│ ▾ Work               │                                          │
│   ▸ Week 2   (open)  │ - [ ] Plan the sprint                    │
│     Week 10          │ - [x] Book the room                      │
│   home               │                                          │
│                      │                                          │
└──────────────────────┴──────────────────────────────────────────┘
  sidebar: --sidebar-width,      page area: the rest
  --bg-sidebar, right --border
```
- **Sidebar:** the app name at the top (`--text-size-small`, `--text-muted`), then the tree. It scrolls on its own if long.
- **Tree rows:** height `--row-height`, indented `--indent` per level. A ▸ / ▾ arrow on pages with children; pages without children get the same space blank, so names line up. Clicking the arrow expands or collapses. Clicking the name opens the page. Long names end with "…" on one line. `--bg-hover` on hover. The open page's row has `--bg-selected`. The keyboard selection, when it differs from the open page, gets a 1px `--accent` outline.
- **Keyboard:** when the tree has focus, the arrow keys, Home and End use `navigateTree`. Enter opens the selected page. Clicking a row also gives the tree focus and selects that row.
- **Breadcrumb:** above the page, `--text-muted`, parts separated by " › ". Each part except the last is clickable and opens that page. The last part (the open page) is `--text`.
- **Page area:** the page's text as plain, read-only text, in `--font-mono`, keeping line breaks and wrapping long lines, with `--space-6` padding. Scrolls on its own. (CodeMirror replaces it in task 007.)
- **Nothing open:** the page area shows "Choose a page" in `--text-muted`, centred.
- **No pages at all:** the tree shows "No pages yet" in `--text-muted`.
- **Error** loading the tree or a page: one line in `--error` in the area that failed ("Couldn't load the pages." / "Couldn't open this page."), and the details in the console. Never show note text in an error.

**Narrow layout (below 700px: the phone)**
```
 Tree screen                     Page screen
┌────────────────────────┐      ┌────────────────────────┐
│ Notes Editor           │      │ ‹  Work › Week 2       │
│────────────────────────│      │────────────────────────│
│ ▸ Archive              │      │ # Week 2               │
│ ▾ Work                 │ tap  │                        │
│   ▸ Week 2             │ ───▶ │ - [ ] Plan the sprint  │
│     Week 10            │      │                        │
│   home                 │ ◀─── │                        │
└────────────────────────┘ back └────────────────────────┘
```
- One screen at a time. The tree screen is the whole width, rows `--row-height-touch` tall. Tapping a name opens the page screen; tapping the arrow expands or collapses.
- The page screen has a top bar with a "‹" back button and the breadcrumb. Back, or Android's back gesture, returns to the tree. Tapping a breadcrumb part opens that page.
- Long breadcrumbs: show only the last part with a "…" in front; tapping "…" shows the full breadcrumb.
- Android back gesture: open the page screen with `history.pushState` and go back to the tree on `popstate`. Check on the emulator that back returns to the tree and doesn't close the app. If it closes the app, say so in the pull request; don't add a plugin.

**Both layouts**
- On start: `fixMissingPages()`, then `listTree()`. Nothing is open and nothing is expanded at first. (Reopening the last page comes later.)
- Opening a page also expands its parents in the tree (`expandTo`).
- When the window gets focus again, reload the tree and the open page (changes made by other programs). Keep what's expanded and open; if the open page is gone, show "Choose a page".
- Remove the temporary "N pages" line from task 005.

## Where
- `src/core/tree-view.ts`: the logic above.
- `src/ui/`: components as you see fit (e.g. `App.tsx`, `PageTree.tsx`, `Breadcrumb.tsx`, `PageView.tsx`) and their CSS. Import `theme.css` once in `main.tsx`. Remove CSS that `theme.css` now covers.
- The interface reaches files only through `PageStore` and `notesFileSystem()`.

## Screenshots
Use this sample tree, never real notes. Create it in the notes folder (`%APPDATA%\com.noteseditor.app\notes` on Windows) by hand or with a throwaway script that isn't committed: `Archive/Old.md`, `home.md`, `Work.md`, `Work/Week 2.md`, `Work/Week 10.md`, with a few lines of made-up text, e.g. a heading and two checkboxes in `Week 2.md`.
- Windows: `windows-tree.png` (Work expanded, Week 2 open) and `windows-keyboard.png` (keyboard selection on a different row than the open page).
- Android emulator: `android-tree.png` and `android-page.png` (Week 2 open).

## Tests
- `tests/tree-view.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Editing, saving, create / rename / move / delete, Ctrl+P, search, recent pages.
- Remembering expanded pages or the last open page between runs.
- Resizing the sidebar, dark mode, any setting.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/006/` as listed above.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
