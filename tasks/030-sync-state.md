# Task 030: Sync engine, part 1: sync state and change detection

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
The pure, provider-agnostic heart of sync: which files are synced, how the app remembers what it last synced, and, given the last-synced state, this device's files and GitHub's files, what each file needs (upload, download, merge, conflict…). Nothing talks to GitHub yet (task 031). This task also closes a gap: trash items arrive through sync, so their `.item.json` must be checked. Task 029 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Sync" (no note is lost, one commit per sync, structural conflicts), "Sync design" (last synced commit, a SHA per file, base copies), "Notes and nested pages" (non-.md files are ignored and untouched).
- `src/core/fs.ts`, `src/core/trash.ts`, `src/core/names.ts`.

## Design (this is the agreed design of delete, rename and move sync)
- **Synced files**:
  - every `.md` file outside dot folders;
  - everything under `.trash/<id>/` (so the trash is the same on every device);
  - `.json` files under `.notes-editor/` (settings, device entries).
  - Everything else (images, `.github/`, `.git/`, other dot folders) is never read, uploaded, downloaded or deleted by sync.
- **Three views per file**, each a git blob SHA:
  - **base**: what this device last synced (`SyncState.files`);
  - **local**: the file on this device now (`scanLocal`);
  - **remote**: the file in GitHub's tree at the branch head.
- **Renames and moves are a delete plus an add.** There is no rename tracking in the state. Moving page A with children to Z/A is a delete of every old path and an add of every new one, all in one commit (task 031). The rules below then make every structural case safe:

  | base | local | remote | action | why |
  |---|---|---|---|---|
  | B | B | B | (nothing) | |
  | B | L | B | `upload` | edited, added or deleted only here; a delete is `delete-remote` |
  | B | B | R | `download` | edited, added or deleted only there; a delete is `delete-local` |
  | B | L | R | `merge` | edited on both sides (task 032) |
  | any | X | X | `same` | both sides ended up identical, including both deleted; only the base is updated |
  | – | L | R | `add-add` | the same new path made on both sides (task 033 keeps both) |
  | B | L | – | `keep-local` | edited here, deleted or moved there: upload ours again |
  | B | – | R | `keep-remote` | deleted or moved here, edited there: download theirs again |

  - So "renamed here, edited there" gives `upload New` plus `keep-remote Old`: both copies survive and nothing is dropped. That is the "keep both" rule for structural conflicts. Task 033 will show the user such pairs.
- **Base copies**: besides the SHAs, the device keeps the text of each synced file as last synced. Merges (task 032) need it. They live in the device folder under `sync-base/<path>`. The SHAs are in `sync-state.json`, also in the device folder. Both are written only after a sync is confirmed by GitHub (task 031). This task adds a small store class for them (see below).
- **Damaged state**: if `sync-state.json` can't be read, sync stops with an error ("Sync data is damaged; …") instead of guessing. Guessing could delete notes. Task 034 shows it; a "Reset sync data" action (task 036) will rebuild it safely.
- **Case**: Windows file names ignore capitals, so two remote paths that differ only in capitals can't both be downloaded. `caseClashes` finds them; task 031 skips such files with a sync-log entry and never deletes either.

## Core logic: `src/core/sync-plan.ts`
The tests rely on these exact names:
```ts
export type ShaMap = Record<string, string>;        // path → 40-hex git blob SHA
export function isSyncedPath(path: string): boolean;
export function isPagePath(path: string): boolean;  // synced and not under a dot folder
export type SyncActionKind = "upload" | "delete-remote" | "download" | "delete-local" | "merge" | "add-add" | "keep-local" | "keep-remote" | "same";
export interface SyncAction { path: string; action: SyncActionKind }
/** One action per synced path that changed anywhere, sorted by path (plain string order). */
export function planSync(base: ShaMap, local: ShaMap, remote: ShaMap): SyncAction[];
/** "Sync: 1 edited, 1 moved, 1 added, 1 deleted": pages only, counting what this device sends.
 *  A deleted page plus an added page with the deleted page's base SHA counts as one move. Other files only: "Sync: other changes". */
export function commitMessage(plan: SyncAction[], base: ShaMap, local: ShaMap): string;
export function gitBlobSha(text: string): Promise<string>;   // SHA-1 of "blob <utf8 length>\0" + utf8 bytes (Web Crypto)
export function caseClashes(paths: string[]): string[][];
export interface SyncState { version: 1; branch: string; commit: string | null; files: ShaMap }
export function emptySyncState(branch: string): SyncState;
/** null file → empty; another branch → empty; damaged → null. */
export function parseSyncState(text: string | null, branch: string): SyncState | null;
export function serializeSyncState(s: SyncState): string;
export function scanLocal(fs: FileSystem): Promise<ShaMap>;   // skips .git
```

## Also in this task
- `src/core/sync-store.ts`: `class SyncStore { constructor(deviceFs: FileSystem) }` with:
  - `load(branch): Promise<SyncState | null>`;
  - `readBase(path): Promise<string | null>`;
  - `commit(newState, changedBases: Record<string, string | null>)`: `null` deletes a base copy.
  - `commit` writes the base copies first and `sync-state.json` last, so a crash in between leaves the old state, which is safe because the next sync just redoes the work.
  - Write your own tests for it in a new file `tests/sync-store.test.ts` (allowed for this task) using `MemoryFileSystem`.
- **Trash check** (`src/core/trash.ts`): an item is valid only if its `title` is a valid page name (`cleanPageName(title)` is ok and returns exactly `title`), and every part of `originalPath` is too, with the last part equal to `title`. Invalid items are not listed and can't be restored. See `tests/trash-synced.test.ts`.
- No UI in this task.

## Tests
- `tests/sync-plan.test.ts` and `tests/trash-synced.test.ts`. Make them pass. Don't edit them.
- `tests/sync-store.test.ts`: yours.
- All other tests must still pass.

## Out of scope
- GitHub calls and commits (031), merging (032), conflict screens (033), triggers and status (034).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md` (no screenshots: no UI).
