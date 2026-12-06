# Task 039: Duplicate page

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Let the user duplicate a page, with all its sub-pages, next to the original. This is the first V2 task, the first half of V2 feature 1. Copying a page out as formatted text comes in task 040.

## Read first
- `docs/DECISIONS.md`:
  - section 2, "V2", feature 1;
  - section 1, "Notes and nested pages" (children in `X/` beside `X.md`, folder-only pages, files other than .md left alone) and "Page names" (255-byte limit, trimming at a whole character, NFC, capitals clash).
- `tasks/008-create-rename-delete.md` ("Rules for every action") and `tasks/010-move-to.md` (where the menu items sit).
- `src/core/pages.ts`, `src/core/names.ts`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`.

## Core logic
Pure TypeScript. The tests rely on these exact names.

`src/core/names.ts`:
```ts
/** The name for a copy of `name` among `siblings`: "<name> copy", then "<name> copy 2", "<name> copy 3", …
 *  (the first free one). Taken means findClash finds it (capitals and NFC ignored).
 *  If the result would be over MAX_NAME_BYTES, `name` is trimmed at a whole grapheme and its trailing dots
 *  and spaces removed, never the suffix. The result always passes cleanPageName unchanged. */
export function copyName(name: string, siblings: string[]): string;
```

`src/core/pages.ts`, a new `PageStore` method:
```ts
/** Copies the page and every page below it next to the original, under copyName. Returns the copy's path. */
async duplicate(path: string): Promise<string>;
```
- Copies `X.md` and every `.md` file under `X/`, keeping the structure and the exact text. Names starting with `.` and files other than `.md` are skipped (images come with V2 feature 4, which will extend this).
- A folder-only page (the page itself or one below it) gets an empty `.md` in the copy, so the copy only has normal pages.
- **Read everything first, then write.** If any read fails, throw and write nothing. Don't use `readMany`: it hides read errors.
- A missing page (or `""`) throws `PageError` `"not-found"`.

## Rules
- Task 008's rules apply: `await autosaver.flush()` first, so the copy includes the latest edit. Errors are shown with `pageErrorMessage`.
- **After a duplicate:** like a create. Reload the tree, expand the parent, select and open the copy. Don't open a name box: the user renames it if they want.
- Fold and toggle state is per page on this device. The copy starts from the file's defaults.
- The copy syncs like any new pages. No sync changes are needed.

## Screen spec
- A new menu item **Duplicate** between Rename and Move to…, in every place that has Move to…:
  - the row menu ("⋯" and right-click);
  - the page "⋯" menu;
  - the phone's long-press menu and page "⋯" menu.
- No shortcut, no dialog, no toast.

## Screenshots
Sample tree from task 006 only.
- Windows: `windows-menu.png` (row menu with Duplicate) and `windows-after.png` (after duplicating Work: "Work copy" open and selected, with its sub-pages, next to Work).
- Android emulator: `android-menu.png` (long-press menu with Duplicate).
- Check, no screenshot: open Week 2, type, then duplicate it at once. "Week 2 copy" has the edit.

## Tests
- `tests/duplicate.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Copying images and other attachments (V2 feature 4).
- Copying a page out as formatted text (task 040).
- Choosing the name or the place of the copy, duplicating several pages at once, a shortcut, undo.
- Changing `[[links]]` inside the copy (V2 feature 2 decides that).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/039/` and the duplicate check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
