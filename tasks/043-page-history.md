# Task 043: Page history (read-only, from GitHub commits)

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Let the user view the read-only commit history of any page from their GitHub notes repo inside the app, read past revisions, and copy text out of an older revision. This is V2 feature 3. Task 042 must be merged first.

## Read first
- `docs/DECISIONS.md`: section 2, "V2", feature 3 ("Page history inside the app: read-only, from the GitHub commits").
- `src/core/github-remote.ts` (`GitHubRemote`, `decodeBase64Utf8`, `RemoteError`), `src/core/sync-run.ts` (`RemoteError`), `src/ui/SyncLogDialog.tsx`, `src/ui/RowMenu.tsx`, `src/ui/App.tsx`.

## Core logic

Pure TypeScript in `src/core/page-history.ts` (no DOM, runs in Node tests). The tests rely on these exact names:
```ts
export interface PageRevision {
  id: string;       // commit SHA (or provider revision ID)
  shortId: string;  // first 7 characters of id
  date: string;     // ISO timestamp
  message: string;  // first line of the commit message, trimmed
  author: string;   // author name, falling back to login or ""
}

export interface PageHistorySource {
  listRevisions(repoPath: string, limit?: number): Promise<PageRevision[]>;
  readRevision(repoPath: string, revisionId: string): Promise<string | null>;
}

/** Parses GitHub's GET /repos/{owner}/{repo}/commits JSON array into PageRevision[] (newest first as returned).
 *  Skips non-object items or items missing a non-empty string `sha`.
 *  Uses `commit.committer?.date || commit.author?.date || ""`, first line of `commit.message`,
 *  and `commit.author?.name || author?.login || ""`. */
export function parseCommitList(raw: unknown): PageRevision[];

/** User-facing error message for a failure while loading page history or a revision. Never leaks tokens. */
export function formatHistoryError(err: unknown): string;
```

Extend `GitHubRemote` in `src/core/github-remote.ts` so it implements `PageHistorySource`:
```ts
async listRevisions(repoPath: string, limit?: number): Promise<PageRevision[]>;
async readRevision(repoPath: string, revisionId: string): Promise<string | null>;
```
- **`listRevisions(repoPath, limit = 30)`:**
  - Clamps `limit` to `1..100` (default `30`).
  - Calls `GET /commits?sha=${encodeURIComponent(this.branch)}&path=${encodeURIComponent(repoPath)}&per_page=${clamped}`.
  - On HTTP `404` or `409` (empty repo or missing path), returns `[]`.
  - On other non-OK responses, calls `this.throwForStatus(res)` (preserving `"auth"`, `"rate-limited"`, `"other"` `RemoteError` kinds).
  - Returns `parseCommitList(await res.json())`.
- **`readRevision(repoPath, revisionId)`:**
  - Calls `GET /contents/${encodeSegments(repoPath)}?ref=${encodeURIComponent(revisionId)}`.
  - On HTTP `404`, returns `null`.
  - On other non-OK responses, calls `this.throwForStatus(res)`.
  - Parses JSON `{ content?: string; encoding?: string; sha?: string }`:
    - If `encoding === "base64"` and `typeof content === "string"` and `content.length > 0`, returns `decodeBase64Utf8(content)`.
    - Otherwise, if `typeof sha === "string"` and `sha.length > 0`, falls back to `this.getBlob(sha)` (handles empty files and files > 1 MB where Contents API omits `content`).
    - Otherwise returns `""`.
- Never log the GitHub token anywhere.

## Screen spec
- **RowMenu (`src/ui/RowMenu.tsx`):** add **History** between **Copy as formatted text** and **Move to…** (wide popup and phone bottom sheet).
- **Page History dialog (`src/ui/PageHistoryDialog.tsx`):**
  ```
  ┌──────────────────────────────────────────────────────────┐
  │ History — Week 2                                      ×  │
  ├──────────────────────┬───────────────────────────────────┤
  │ Dec 12, 14:20        │  [Copy text]                      │
  │ Sync from Desktop    │                                   │
  │ a1b2c3d  (selected)  │  # Week 2                         │
  │                      │                                   │
  │ Dec 11, 09:05        │  - [x] Plan the sprint            │
  │ Sync from Phone      │  - [ ] Book the room              │
  │ 9f8e7d6              │                                   │
  └──────────────────────┴───────────────────────────────────┘
  ```
  - Wide layout: centred modal dialog (~760 px wide, max 80% height), two panes side by side (revision list on the left, read-only revision content on the right).
  - Narrow layout (phone): full-width modal with the revision list stacked above the read-only content pane (or tap a revision to view it with a Back link).
  - **Device-only mode** (`account.mode !== "github"`): shows `"Connect a GitHub repo to view page history."` in `--text-muted` without making network calls.
  - **GitHub mode:** loads `listRevisions(mdPath(path))` using the stored token (`loadToken`), auto-selects the newest revision and loads its text via `readRevision(mdPath(path), rev.id)`. Cache loaded revisions in memory while the dialog is open so re-selecting a revision doesn't re-fetch.
  - **Empty history** (e.g. a brand-new unsynced page): `"No synced history for this page yet."` in `--text-muted`.
  - **Errors** (offline, expired token, rate limit): show `formatHistoryError(err)` with a **Retry** button.
  - **Copy text** button in the revision pane: copies the selected revision's raw markdown text with `copyText` and shows `showNoticeToast("Copied revision text.")`.
  - Strictly **read-only**: no Restore/Revert button, no editing inside the preview. `Esc` or clicking the backdrop closes the dialog.

## Screenshots
Sample tree / test fixtures only (never a real notes repo or token).
- Windows:
  - `windows-menu.png` (row menu showing **History** between **Copy as formatted text** and **Move to…**);
  - `windows-history-device.png` (dialog in device-only mode showing `"Connect a GitHub repo to view page history."`);
  - `windows-history.png` (dialog showing multiple revisions on the left and the selected revision's read-only text + **Copy text** on the right, using mocked/test-repo revisions).
- Android emulator: `android-history.png` (history dialog on phone).

## Tests
- `tests/page-history.test.ts`. Make it pass. Don't edit it.
- All other tests must still pass.

## Out of scope
- Restoring or reverting to an old revision (read-only in V2).
- Diff view between revisions, following renames across git history (`--follow`), pagination beyond the first page of commits.
- Google Drive revision history (comes with V2 feature 7).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] Screenshots in `tasks/screenshots/043/` and the checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
