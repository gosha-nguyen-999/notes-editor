# Task 055: Mass-delete confirmation details (folder summary, uploading count & page list)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Never ask the user to confirm deleting dozens or hundreds of pages on GitHub blindly:
1. Return the exact sorted list of page paths that would be deleted (`deletingPages`) and the number of pages being uploaded in the same sync (`uploadingCount`) when `runSync` hits the `mass-delete` guard.
2. Show a clear **folder summary**, **uploading count** (when > 0, e.g. when a folder was renamed/moved/re-imported), and a **scrollable list of the exact page paths** right inside the **"Delete pages on GitHub?"** dialog so the user can verify every page before clicking **Delete them** or **Cancel**.

## Read first
- `src/core/sync-run.ts` (`SyncResult`, mass-delete guard around line 378–396) and `tests/sync-run.test.ts`.
- `src/ui/ConfirmDialog.tsx`, `src/ui/App.tsx` (`confirmState.kind === "mass-delete"`), and `src/ui/App.css`.

## Steps

### 1. Return mass-delete details & folder summary helper (`src/core/sync-run.ts`)
- Extend the `ok: false` branch of `SyncResult` with two optional fields (populated on `error: "mass-delete"`):
  ```ts
  deletingPages?: string[];
  uploadingCount?: number;
  ```
  - `deletingPages`: sorted array of page paths (without `.md` suffix, e.g. `"Imported from Notion/Work/V2"`, `"Home"`) corresponding to `plan.filter((item) => item.action === "delete-remote" && isPagePath(item.path))`.
  - `uploadingCount`: count of `plan.filter((item) => item.action === "upload" && isPagePath(item.path)).length`.
- Export a pure summary helper (tested by `tests/mass-delete-details.test.ts`):
  ```ts
  export interface FolderDeleteSummary {
    /** Top-level folder name, or "(Top level)" for root pages without a "/". */
    folder: string;
    count: number;
  }

  export function summarizeDeletingPages(
    deletingPages: readonly string[],
  ): FolderDeleteSummary[];
  ```
  - Groups `deletingPages` by their first path segment (`path.slice(0, slash)` if `path.includes("/")`, else `"(Top level)"`).
  - Returns groups sorted by `count` descending, then `folder` ascending (`comparePlain`).

### 2. Show folder summary, uploading count & scrollable page list in the dialog (`src/ui/ConfirmDialog.tsx`, `src/ui/App.tsx`, `src/ui/App.css`)
- In `src/ui/App.tsx`:
  - Store `deletingPages: string[]` and `uploadingCount: number` in `confirmState` for `kind: "mass-delete"`.
  - Pass an optional `details?: ReactNode` prop to `ConfirmDialog` (so other confirm dialogs stay unchanged).
- In `ConfirmDialog.tsx` / `App.tsx` / `App.css`:
  - Render `details` between `body` and `muted` when provided.
  - For `mass-delete`, render a compact, readable preview block:
    - If `uploadingCount > 0`: a clear info line (e.g. `Also uploading ${uploadingCount} new or updated page(s) in this sync.`).
    - **Folder summary chips/lines** from `summarizeDeletingPages(deletingPages)` (e.g. `Imported from Notion — 205 pages`, `Work — 3 pages`).
    - **Scrollable page list** (`max-height: 200px`, `overflow-y: auto`, monospace/clean compact font, bordered light surface) listing every path in `deletingPages` (showing all items, or a clear virtualized/capped list if > 500 with `… and N more`).
  - Ensure the dialog stays cleanly centered and usable on both desktop (`max-width: 520px` when `details` is present) and mobile/narrow viewports.

## Screenshots
Save in `tasks/screenshots/055/` (using synthetic test notes only):
1. Desktop: **"Delete pages on GitHub?"** dialog open with synthetic pages (e.g. 15 pages across 2 folders + uploading count), showing the folder summary, uploading count line, scrollable list of exact page paths, and the Cancel/Delete them buttons.

## Tests
- `tests/mass-delete-details.test.ts`. Make it pass. Don't edit it.
- All existing Vitest (`tests/sync-run.test.ts`, etc.), TypeScript, and Cargo tests must still pass.

## Out of scope
- Changing the mass-delete threshold (`MASS_DELETE_MIN = 10` and `> 50%`).
- Release builds.

## Done when
- [x] `runSync` populates `deletingPages` (sorted, without `.md`) and `uploadingCount` on `mass-delete`, and `summarizeDeletingPages` is exported from `src/core/sync-run.ts`.
- [x] `ConfirmDialog` displays the folder summary, uploading count (when > 0), and scrollable page list for `mass-delete`.
- [x] Screenshot saved in `tasks/screenshots/055/`.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
