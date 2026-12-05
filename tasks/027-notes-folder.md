# Task 027: Windows: choose the notes folder; long-path warning

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
On Windows the notes live in a real folder the user picks, not inside the app's data folder. The choice is remembered on this device. Pages whose full file path is longer than 259 characters still work, since long paths are already supported, but the app warns that other Windows programs may not open them. Android is unchanged. Task 026 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Notes and nested pages" (Windows: real files in a folder the user picks; **Long paths**), "Settings" (device-only values).
- `src-tauri/src/lib.rs` (`FsRoots`), `src-tauri/src/notes_fs.rs` (long-path prefixes), `src/platform/index.ts`, `src/ui/App.tsx` (start-up and reload).

## Core logic: `src/core/long-paths.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
export const WINDOWS_MAX_PATH = 259;
/** UTF-16 length of root + "\" + rel, dropping separators at the end of root and the start of rel. */
export function windowsPathLength(root: string, rel: string): number;
export function isLongWindowsPath(root: string, rel: string): boolean;   // > WINDOWS_MAX_PATH
/** The ones over the limit, longest first, then by path. */
export function longPaths(root: string, rels: string[]): { path: string; length: number }[];
/** Hides \\?\ and \\?\UNC\ for display. */
export function displayRoot(root: string): string;
```

## Rust
- A device config file `config.json` in the app data folder holds `{ "notesRoot": "<absolute path>" }`. Read it at start-up. If it is missing or its folder no longer exists, the notes root is unset.
- `FsRoots.notes` becomes swappable (for example a `RwLock<Option<NotesFs>>`). While it's unset, notes commands fail with a clear "No notes folder chosen" error.
- New commands:
  - `get_notes_root() -> Option<String>`: the display path.
  - `set_notes_root(path: String) -> Result<String, String>`: validates, saves `config.json`, swaps the root and returns the display path. Validation, each with a plain message:
    - the path is absolute and an existing folder;
    - it isn't a drive root (`C:\`);
    - it isn't inside the app's data folder;
    - the app can create and delete a test file in it;
    - it doesn't contain `.git` as a file (a folder is fine; an existing notes repo checkout is a valid choice).
- Rust unit tests for the validation, using temp folders: a valid folder, a missing one, a file, a drive root, a folder inside the app data folder, and a relative path.
- Migration: if the old built-in notes folder (`<app data>/notes`) has pages and no root is set yet, offer to use it ("Keep using the current notes folder" opens the picker at that path). Never move or delete files.
- The folder picker uses `tauri-plugin-dialog` (allowed for this task, desktop only). On Android the notes root stays the app-private folder, set automatically, and the picker never shows.

## In the app
- **First start on Windows (no root)**: a simple screen, "Choose where your notes live", with **Choose folder…** and a line explaining that notes are plain .md files in that folder. Task 029 will fold this into the welcome screen; keep it as a small component that can be reused.
- **Change it later**: a "Notes folder…" item in the sidebar's top menu (or the ⋯ by the app name), showing the current path with **Change…**. After a change, everything reloads from the new folder: tree, last page and device state. Folds and peeks stay keyed by path, which is fine.
- **Long-path warning**:
  - After creating, renaming or moving a page whose file path, or any path under it, goes over the limit, show a toast: "This page's file path is 274 characters. Other Windows programs may not open it."
  - At start-up, if `longPaths` finds any, show one toast naming the count.
  - The page still saves normally.

## Screenshots
- Windows: `windows-choose-folder.png` (first start), `windows-notes-folder.png` (the change dialog), `windows-long-path.png` (the warning toast).
- Check, no screenshot:
  - Pick a folder that already has `.md` files: they appear in the tree.
  - A path over 260 characters saves and reloads.
  - Restart remembers the folder.
  - Rename the chosen folder outside the app and restart: the choose screen shows again.
- Android emulator: say that nothing changed (the notes still open as before).

## Tests
- `tests/long-paths.test.ts`. Make it pass. Don't edit it.
- New Rust tests for `set_notes_root` validation.
- All other tests must still pass.

## Out of scope
- Watching the folder for changes while the app is focused (outside edits are picked up on focus, as now), multiple notes folders, GitHub setup (task 029).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/027/` and the checks described in the pull request.
- [x] No new dependencies except `tauri-plugin-dialog`.
- [x] Pull request opened with the description from `AGENTS.md`.
