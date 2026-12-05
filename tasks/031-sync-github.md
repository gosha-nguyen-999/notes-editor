# Task 031: Sync engine, part 2: GitHub client and the sync run

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Ctrl+S (the `sync` command) syncs the notes folder with the GitHub repo: one commit per sync, retried if another device pushed at the same time, downloads applied without ever overwriting a page changed meanwhile, and the sync state updated only after GitHub confirms. This is the first real sync. Automatic merging (032), conflict screens (033) and the status bar and triggers (034) come next. Task 030 must be merged first.

## Read first
- `tasks/030-sync-state.md` (the design table) and `src/core/sync-plan.ts`, `src/core/sync-store.ts`.
- `docs/DECISIONS.md`: "Sync", "Sync design", "How the app talks to GitHub".
- `src/core/account.ts` and the token storage from task 029.

## Core logic: `src/core/sync-run.ts`
Provider-agnostic. The tests rely on these exact names (see `tests/sync-run.test.ts`, which includes a fake GitHub):
```ts
export interface RemoteHead { commit: string; tree: string }
export interface TreeChange { path: string; sha: string | null }   // null deletes
export class RemoteError extends Error {
  constructor(kind: "offline" | "auth" | "rate-limited" | "not-found" | "other", message: string);
  kind: …;
}
export interface Remote {
  getHead(): Promise<RemoteHead | null>;            // null: the repo is empty
  getFiles(tree: string): Promise<ShaMap>;          // all blob paths in the tree
  getBlob(sha: string): Promise<string>;
  createBlob(text: string): Promise<string>;
  createTree(baseTree: string, changes: TreeChange[]): Promise<string>;
  createCommit(message: string, tree: string, parent: string): Promise<string>;
  updateRef(commit: string, expected: string): Promise<boolean>;   // false: the branch moved (not a fast-forward)
  createFirstFile(path: string, text: string, message: string): Promise<void>;  // empty repo only
}
export interface SyncStoreLike { load(branch); readBase(path); commit(state, changedBases) }  // SyncStore from 030 fits
export type MergeFn = (base: string, local: string, remote: string) => string | null;    // null = conflict
export interface SyncConflict { path: string; kind: "merge" | "add-add"; remoteSha: string; remoteText: string }  // GitHub's side, for task 033
export type SyncResult =
  | { ok: true; commit: string | null; message: string | null; uploaded: string[]; downloaded: string[];
      deletedLocal: string[]; merged: string[]; conflicts: SyncConflict[]; skipped: string[]; caseClashes: string[][] }
  | { ok: false; error: "damaged-state" | "mass-delete" | "offline" | "auth" | "rate-limited" | "not-found" | "busy" | "other"; message: string };
export const MAX_ATTEMPTS = 3;
export const MASS_DELETE_MIN = 10;
export function runSync(o: { fs: FileSystem; store: SyncStoreLike; remote: Remote; branch: string; merge: MergeFn; allowMassDelete?: boolean }): Promise<SyncResult>;
```

### How one sync works (follow this order; the tests check the safety rules)
1. Load the state; `null` → `damaged-state`, touching nothing.
2. `scanLocal`, then `getHead`.
   - **Empty repo with local notes**: `createFirstFile` with the first local path (sorted), then start again. The Git Data API refuses empty repos.
   - **Empty repo and no notes**: done.
3. Remote files:
   - if `state.commit === head.commit`, use `state.files` and skip reading the tree;
   - otherwise `getFiles(head.tree)`, keeping only synced paths.
4. Remove paths in `caseClashes(remote paths)` from all three views, so they are neither downloaded nor deleted. Report them.
5. `planSync`. **Mass-delete guard**: if the plan deletes at least `MASS_DELETE_MIN` pages on GitHub and more than half of the remote pages, return `mass-delete` ("This sync would delete 15 of 20 pages on GitHub, …") before writing anything, unless `allowMassDelete` is set. This catches a wrong or emptied notes folder. Then prepare everything **without changing local files yet**:
   - upload or `keep-local`: read the file now and upload a blob. The base becomes what was read.
   - `delete-remote`: a tree change with `sha: null`.
   - download or `keep-remote`: fetch the blob into memory.
   - `merge`: `merge(base text, local, remote)`. A result → upload it (unless it equals the remote) and write it locally later. `null` → a conflict. A missing base text is also a conflict, and so is a base text whose `gitBlobSha` differs from the base SHA (a crash between the base-copy writes and the state write, task 030), because merging against the wrong base can silently drop an edit. A test checks it.
   - `add-add`: a conflict (fetch the remote blob for `remoteText`). Conflicted paths change nothing anywhere and keep their old base.
6. If there are tree changes: `createTree(head.tree, …)` (unsynced files stay untouched), `createCommit` with `commitMessage`, then `updateRef(commit, head.commit)`. If it returns false, start again from step 1, at most `MAX_ATTEMPTS` times, then `busy`. Nothing local has changed yet, so a retry is always safe.
7. Only now change local files. Before writing or deleting a file, hash it again. If it differs from the scan, the user changed it during the sync: skip it (`skipped`) and keep its old base, so the next sync merges.
8. `store.commit(newState, changed base texts)`.
   - `newState.commit` is the head (or the new commit) **only when nothing was skipped, conflicted or case-clashed**. Otherwise it's `null`, because the shortcut in step 3 is valid only when `files` is exactly that commit's tree.
   - Without this rule, a conflicted page would look like a local edit at the next sync and overwrite the other device's text. A test checks it.
9. A thrown `RemoteError` becomes `{ ok: false, error: kind }`. Any other error becomes `other`. Neither changes the state.

## GitHub: `src/core/github-remote.ts`
`class GitHubRemote implements Remote`, built from `{ owner, repo, branch, token, fetch }`. Pass `fetch` in so tests can fake it.
- Headers: `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`.
- Calls:
  - `getHead`: `GET /repos/{o}/{r}/git/ref/heads/{branch}`, then `GET …/git/commits/{sha}` for the tree. A 409 ("Git Repository is empty") → `null`. A 404 while the repo isn't empty → `not-found` ("Branch … not found").
  - `getFiles`: `GET …/git/trees/{tree}?recursive=1`, blobs only. If `truncated`, throw `other` ("The repo is too large to sync").
  - `getBlob`: `GET …/git/blobs/{sha}`. Decode the base64 as UTF-8 with `TextDecoder`, not `atob` alone.
  - `createBlob`: `POST …/git/blobs` with `{content, encoding: "utf-8"}`.
  - `createTree`: `POST …/git/trees` with `base_tree` and entries `{path, mode: "100644", type: "blob", sha}`, where `sha: null` deletes.
  - `createCommit`: `POST …/git/commits`.
  - `updateRef`: `PATCH …/git/refs/heads/{branch}` with `{sha, force: false}`. A 422 → `false`.
  - `createFirstFile`: `PUT …/contents/{path}` with base64 of the UTF-8 bytes and `branch`. Check on a real empty repo that this creates the branch, and say so.
- Errors:
  - a network failure (a `TypeError` from fetch) → `offline`;
  - 401 → `auth` ("GitHub didn't accept the token. Update it in the account menu.");
  - 403 or 429 with `x-ratelimit-remaining: 0` → `rate-limited`;
  - other non-2xx → `other` with the status.
- Path segments in URLs are encoded with `encodeURIComponent`. Write your own tests in `tests/github-remote.test.ts` (allowed for this task) with a fake `fetch`: one per call above, plus the error mapping and UTF-8 round trip of "Ghi chú – 😀".

## In the app
- The `sync` command (Ctrl+S) in GitHub mode:
  1. flush pending saves (task 007);
  2. load the token;
  3. run `runSync` with `GitHubRemote`, the 030 `SyncStore` on the device folder, and a merge that always returns `null` (task 032 replaces it);
  4. afterwards reload the tree, and reload the open page if its file changed (the outside-edit path, keeping the cursor).
- Only one sync at a time. A second Ctrl+S while syncing does nothing.
- **Notes folder guard**:
  - On the first successful sync, write the current notes root's display path to `sync-root.txt` in the device folder.
  - Before every sync, compare it with the current root. If they differ (the user picked another folder in task 027), don't sync. Show: "The notes folder changed since the last sync. Sync is paused so nothing on GitHub gets deleted." Task 036 adds the way forward.
  - On Android the root never changes, so this never fires.
- **`mass-delete`**:
  - show a confirm dialog: "This sync would delete 15 of 20 pages on GitHub. Delete them?";
  - **Delete them** reruns with `allowMassDelete: true`;
  - **Cancel** leaves everything as it is.
- Show the result as a toast for now (task 034 adds the real status):
  - "Synced: 2 sent, 1 received";
  - "Nothing to sync";
  - "Synced, 1 page needs attention" (conflicts or skipped);
  - or the error message.
- In device-only mode Ctrl+S shows "Not connected to GitHub".
- No token, or `auth`: the toast offers **Update token** (task 029's screen).

## Checks
- Use a throwaway private repo and a fine-grained token. Don't use the user's real notes repo.
- No screenshots needed, but say in the PR what you did:
  - first upload into an empty repo;
  - a second "device" (a second app data folder, or the same app after deleting `sync-state.json` and `sync-base/` and pointing at an empty notes folder) downloading everything;
  - an edit on github.com arriving;
  - a page moved in the app showing as "Sync: 1 moved" on GitHub;
  - Ctrl+S twice quickly.

## Tests
- `tests/sync-run.test.ts`. Make it pass. Don't edit it.
- `tests/github-remote.test.ts`: yours.
- All other tests must still pass.

## Out of scope
- Real merging (032), conflict screens (033), automatic triggers, status, the sync log and closing (034), Android-specific behaviour (035), second-device choices (036).

## Done when
- [x] `npm test`, `npm run typecheck` and `npm run test:rust` pass.
- [x] The checks described in the pull request.
- [x] No new dependencies.
- [x] Pull request opened with the description from `AGENTS.md`.
