# Task 033: Conflict screen: keep mine / take theirs / keep both

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
When sync can't merge a page (the same lines changed on two devices, or the same new page made on both), the page is marked and the user chooses **Keep mine**, **Take theirs** or **Keep both** on that page, after seeing the other version. Nothing is lost whichever they pick. Task 032 must be merged first.

## Read first
- `docs/DECISIONS.md`: "Sync" (**Page conflicts**, **Structural conflicts**, Status).
- `src/core/sync-run.ts` (`SyncConflict` now carries `remoteSha` and `remoteText`), `src/core/sync-store.ts`, the sync wiring from tasks 031 and 032.

## Core logic: `src/core/conflicts.ts`
Pure TypeScript. The tests rely on these exact names:
```ts
export interface StoredConflict { path: string; kind: "merge" | "add-add"; remoteSha: string; remoteText: string; detectedAt: string }
export type ConflictChoice = "mine" | "theirs" | "both";
export function conflictStamp(d: Date): string;                      // "2026-12-06 0905", local time
/** "<parent>/<Title> (conflict <stamp>).md", with " (2)", " (3)"… if taken (ignoring capitals). */
export function conflictCopyPath(path: string, now: Date, existing: string[]): string;
export interface Resolution { writes: { path: string; text: string }[]; base: { path: string; sha: string; text: string } }
/** In every case the base for `path` becomes GitHub's version, so the next sync sees only this device's change:
 *  mine → no writes (the next sync uploads mine); theirs → write theirs over the page; both → write theirs to the copy path. */
export function resolveConflict(c: StoredConflict, choice: ConflictChoice, now: Date, existing: string[]): Resolution;
/** The latest sync's conflicts, sorted by path, keeping detectedAt for paths already listed. */
export function updateConflicts(old: StoredConflict[], fromSync: SyncConflict[], now: Date): StoredConflict[];
export function parseConflicts(text: string | null): StoredConflict[];   // broken → []
export function serializeConflicts(cs: StoredConflict[]): string;
```

## Storage and applying a choice
- `conflicts.json` in the device folder. After every successful sync, replace it with `updateConflicts(old, result.conflicts, now)`. It works offline: the other side's text is stored.
- **Applying a resolution**:
  1. Flush the page's pending save.
  2. Make the writes through the page store, so a new conflict copy is a normal page under the same parent.
  3. Update the base for `path` with `SyncStore`: set `files[path] = base.sha` and the base text. Keep `commit: null`, which it already is while a conflict exists.
  4. Remove the entry from `conflicts.json`.
  5. Start a sync.
  - If the page was edited again after the conflict appeared, "mine" means the current text.
- Add `SyncStore.setBase(path, sha, text)` (or reuse `commit` with the loaded state) and test it in your own `tests/sync-store.test.ts`.

## Screens
- **Page tree**: a small ⚠ (in `--danger`, or the theme's warning colour) after the title of each page in conflict.
- **Conflict list**: from the sync toast ("1 page needs attention" → **Show**), and later from the status (task 034). A small dialog lists the pages ("Work / Plan · changed on both devices" or "· created on both devices") and opens one on click.
- **On a conflicted page**: a banner above the editor:
  ```
  ⚠ This page was also changed on another device.     [Compare]  [Keep mine]  [Take theirs]  [Keep both]
  ```
  - **Compare** opens a read-only panel below the banner, or beside the editor on wide windows, with the other version. Lines that differ from this device's text are highlighted with a simple line diff (`--accent-soft` background). Close it with ×.
  - **Take theirs** asks first ("Your version of this page will be replaced. Keep both instead?"), because it's the only choice that overwrites text here. The other two act at once and show a toast; Keep both names the copy.
  - The user can keep editing the page while the banner shows.
- Structural cases from task 030 (`keep-local` / `keep-remote`) need no choice; both copies already exist. They appear in the sync log in task 034, not here.
- **Phone**: the banner wraps onto two lines; the buttons are at least 44 px tall.

## Screenshots
- Windows: `windows-conflict-banner.png` (banner plus ⚠ in the tree), `windows-conflict-compare.png` (compare open), `windows-conflict-list.png`.
- Android emulator: `android-conflict-banner.png`.
- Check, no screenshot:
  - with two devices on a throwaway repo, make a same-line conflict, then try each choice;
  - after each choice and a sync on both devices, both have the same text: mine, theirs, or the original plus a conflict copy;
  - make a same-new-page conflict (`add-add`) and choose Keep both.

## Tests
- `tests/conflicts.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Merging inside the compare view, word-level highlighting, the status bar and sync log (034).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/033/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
