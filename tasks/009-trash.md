# Task 009: Trash

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Deleting a page moves it (with its sub-pages) to a trash it can be restored from for 30 days, instead of deleting it for good. This replaces task 008's permanent delete. Task 008 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 1, "Notes and nested pages" (the delete warning and **Trash**), and "Agent access" (`.trash/` is the app's folder).
- `tasks/008-create-rename-delete.md` ("Rules for every action") and its UI: `src/ui/App.tsx`, `ConfirmDialog.tsx`, `RowMenu.tsx`.
- `src/core/pages.ts` (`PageStore`, `PageError`), `src/core/page-paths.ts`, `src/core/fs.ts`.

## How the trash is stored
In the notes folder, one folder per deleted page:
```
.trash/
  2026-12-01T10-00-00-000Z-0/      ← the item's id (any letters, digits and "-")
    .item.json                     ← {"title","originalPath","deletedAt","subPageCount"}
    Work.md                        ← the page, under its own title
    Work/                          ← its folder (sub-pages and any other files), if it had one
```
- `deletedAt` is `now().toISOString()`. `.trash` starts with a dot, so the tree already ignores it. It is synced like the notes (later tasks), so restoring works on every device.
- Write `.item.json` first, then move the page. When `.trash/` becomes empty, remove it.
- A folder in `.trash/` with a missing or broken `.item.json`, or without the page inside, is skipped by `list` and left alone by `purgeExpired` (only `emptyTrash` removes it).

## Core logic: `src/core/trash.ts`
Pure TypeScript on top of `FileSystem`. The tests rely on these exact names:
```ts
export const TRASH_DAYS = 30;

export interface TrashItem {
  id: string;
  title: string;          // the page's name when it was deleted
  originalPath: string;   // e.g. "Work/Week 2"
  deletedAt: string;      // ISO time
  subPageCount: number;   // pages below it, at every level
}

export class Trash {
  constructor(fs: FileSystem, now?: () => Date); // now defaults to () => new Date()
  /** Moves the page, its sub-pages and every other file in its folder. Tidies the parent's folder like deletePage. PageError "not-found" if missing. */
  moveToTrash(path: string): Promise<TrashItem>;
  /** Newest first. */
  list(): Promise<TrashItem[]>;
  /** Back under the original parent, or the top level if that page no longer exists.
   *  If the name is taken (ignoring capitals): "Name (2)", "Name (3)"… Returns the restored path. */
  restore(id: string): Promise<string>;
  deleteForever(id: string): Promise<void>;
  /** Removes everything in .trash. */
  emptyTrash(): Promise<void>;
  /** Removes items deleted TRASH_DAYS or more days ago. Returns how many. */
  purgeExpired(): Promise<number>;
}

/** The grey line under an item: "3 sub-pages · from Work › Week 2 · 29 days left". See the tests. */
export function describeTrashItem(item: TrashItem, now: Date): string;
```
`restore` and `deleteForever` throw `PageError` "not-found" for an unknown id. Reuse `PageStore` and `names.ts` rather than copying their logic; small exported helpers added to `pages.ts` are fine if they don't change its behaviour. `PageStore.deletePage` stays as it is (permanent); the app no longer calls it.

## Rules
- Task 008's rules still apply: `await autosaver.flush()` first, and the same handling after a delete (reload, `dropInside`, close the open page if it was trashed).
- **On start** (after the tree loads) and **each time the trash view opens**: `purgeExpired()`. If it fails, carry on silently.
- **After a restore:** reload the tree, expand the restored page's parents, open it.
- Errors are shown with `pageErrorMessage`. Never show or log note text.

## Screen spec (Windows, wide layout)
```
┌──────────────────────┬──────────────────────────────────────────
│ Notes Editor      +  │ Trash                       [Empty trash]
│ ▸ Archive            │ Pages here are deleted for good after 30 days.
│ ▾ Work               │
│   ▸ Week 2           │ Week 3                  [Restore] [Delete forever]
│ home                 │ 1 sub-page · from Work · 29 days left
│                      │ Old notes               [Restore] [Delete forever]
│                      │ 12 days left
│ Trash  2             │
└──────────────────────┴──────────────────────────────────────────
                          ┌───────────────────────────────┐
                          │ Moved "Week 3" to the trash.  Undo │   ← toast
                          └───────────────────────────────┘
```
- **Delete** (row menu, Delete key, page "⋯" menu): a page **without** sub-pages goes straight to the trash, no dialog. A page **with** sub-pages shows the 008 dialog, now saying:
  ```
  Delete "Work"?
  Its 3 sub-pages will be moved to the trash too.
                                [Cancel]  [Delete]
  ```
  (drop the "This can't be undone yet." line). Either way, then show the toast.
- **Toast**: bottom centre, `--bg`, `--border`, `--radius`, for 6 seconds or until the next toast. "Undo" restores that item (same as Restore). New component, e.g. `src/ui/Toast.tsx`.
- **"Trash" row** at the bottom of the sidebar, always visible, with the number of items in `--text-muted` (no number when empty). Clicking it (flush first) shows the trash view in the main area instead of a page; the breadcrumb area shows "Trash". Choosing a page in the tree leaves the trash view.
- **Trash view**: rows show the title, with `describeTrashItem` below it in `--text-muted`, `--text-size-small`. Buttons **Restore** and **Delete forever**. Empty: "The trash is empty." in `--text-muted`, and Empty trash is disabled.
- **Delete forever** asks first: `Delete "Week 3" for good?` / `This can't be undone.` / [Cancel] [Delete forever] (styled with `--error`).
- **Empty trash** asks first: `Empty the trash?` / `2 pages will be deleted for good. This can't be undone.` ("1 page") / [Cancel] [Empty trash] (`--error`). The count is the number of items in the list.
- Dialog keys as in 008: Enter confirms, Esc cancels, focus starts on Cancel.

## Screen spec (phone, narrow layout)
- The tree screen has the same "Trash" row at the bottom of the list (`--row-height-touch`).
- It opens a trash screen with a back button and "Trash" in the top bar, "Empty trash" in the top bar's "⋯" menu, and the same rows; each row's Restore / Delete forever buttons sit under the text.
- Same toast, above the bottom edge. Same dialogs.

## Screenshots
Sample tree from task 006 only.
- Windows: `windows-trash.png` (trash view with 2 items, one with sub-pages from Work), `windows-toast.png` (right after deleting a page without sub-pages), `windows-empty-trash.png` (the Empty trash dialog).
- Android emulator: `android-trash.png` (trash screen).
- Check, no screenshot: delete Week 2 while it is open and just edited; Undo brings it back with the edit, and it opens again.

## Tests
- `tests/trash.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Opening or reading a page while it is in the trash.
- Sync of the trash (comes with the sync tasks: `.trash/` is ordinary files to sync).
- Move to… (task 010), multi-select, undo for anything other than delete.

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/009/` and the Undo check described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
