# Task 060: Google Drive sync engine & Drive page history

Status: In review
<!-- To do → In progress → In review → Done -->

## Goal
Build the provider-agnostic **Google Drive sync engine** (`src/core/gdrive-sync.ts`) and **Drive page history source** so Google Drive works with our existing `planSync`, 3-way `mergeText`, mass-delete guard, conflict flow, binary `.assets/` sync, and Page History dialog — with zero UI changes yet (UI & native OAuth loopback come in Task 061).

## Read first
- `src/core/google-drive.ts` (`GoogleDriveClient`, `DriveConflictError`, `DriveFileMeta`, `WorkspaceTreeListing`).
- `src/core/sync-plan.ts` (`planSync`, `scanLocal`, `isSyncedPath`, `isPagePath`, `isBinarySyncedPath`, `caseClashes`, `gitBlobSha`, `gitBlobShaBytes`).
- `src/core/sync-run.ts` (`SyncResult`, `SyncConflict`, `MergeFn`, `MASS_DELETE_MIN`, `summarizeDeletingPages`).
- `src/core/page-history.ts` (`PageRevision`, `PageHistorySource`).

## Steps

### 1. Drive sync state & store (`src/core/gdrive-sync.ts`)
Pure TypeScript with zero DOM/React imports. `tests/gdrive-sync.test.ts` relies on these exact exports:
```ts
import type { FileSystem } from "./fs";
import type {
  DriveFileMeta,
  DriveRevisionMeta,
  WorkspaceTreeListing,
} from "./google-drive";
import type { PageHistorySource, PageRevision } from "./page-history";
import type { MergeFn, SyncResult } from "./sync-run";

export const DRIVE_SYNC_STATE_PATH = "gdrive-sync-state.json";

export interface DriveSyncedFileEntry {
  fileId: string;
  localSha: string;
  remoteVersion: string;
  remoteSig: string;
}

export interface DriveSyncState {
  version: 1;
  rootFolderId: string;
  files: Record<string, DriveSyncedFileEntry>;
}

export interface DriveSyncStoreLike {
  load(rootFolderId: string): Promise<DriveSyncState | null>;
  readBase(path: string): Promise<string | null>;
  commit(
    state: DriveSyncState,
    changedBases: Record<string, string | null>,
  ): Promise<void>;
}

/** Narrow client interface satisfied by `GoogleDriveClient` and easily mocked in tests. */
export interface DriveClientLike {
  listWorkspaceTree(rootFolderId: string): Promise<WorkspaceTreeListing>;
  ensureFolderPath(
    rootFolderId: string,
    folderPath: string,
    knownFolders?: Map<string, string>,
  ): Promise<string>;
  uploadFile(opts: {
    name: string;
    mimeType: string;
    content: Uint8Array;
    parentId?: string;
    appData?: boolean;
  }): Promise<DriveFileMeta>;
  downloadBytes(fileId: string): Promise<Uint8Array>;
  updateFileChecked(opts: {
    fileId: string;
    mimeType: string;
    content: Uint8Array;
    expectedVersion: string;
  }): Promise<DriveFileMeta>;
  trashFile(fileId: string): Promise<void>;
  listFileRevisions(fileId: string): Promise<DriveRevisionMeta[]>;
  downloadRevisionText(fileId: string, revisionId: string): Promise<string>;
}

export function emptyDriveSyncState(rootFolderId: string): DriveSyncState;
export function parseDriveSyncState(
  text: string | null,
  expectedRootFolderId: string,
): DriveSyncState | null;
export function serializeDriveSyncState(state: DriveSyncState): string;
export function driveRemoteSignature(meta: DriveFileMeta): string;

export class FileDriveSyncStore implements DriveSyncStoreLike {
  constructor(deviceFs: FileSystem, statePath?: string, basesDir?: string);
  load(rootFolderId: string): Promise<DriveSyncState | null>;
  readBase(path: string): Promise<string | null>;
  commit(
    state: DriveSyncState,
    changedBases: Record<string, string | null>,
  ): Promise<void>;
}

export function runDriveSync(opts: {
  fs: FileSystem;
  store: DriveSyncStoreLike;
  client: DriveClientLike;
  rootFolderId: string;
  merge: MergeFn;
  allowMassDelete?: boolean;
}): Promise<SyncResult>;

export function createDriveHistorySource(opts: {
  client: DriveClientLike;
  rootFolderId: string;
  /** Optional lookup from repoPath -> Drive fileId (e.g. from loaded DriveSyncState) before falling back to listing. */
  getFileId?: (repoPath: string) => Promise<string | null> | string | null;
}): PageHistorySource;
```

### 2. Exact `runDriveSync` behavior
1. **Load state:** `const loaded = await store.load(rootFolderId)`. If `null`, start from `emptyDriveSyncState(rootFolderId)`.
2. **Scan local & list remote:**
   - Scan local synced files via `scanLocal(fs)` (skipping binary files > `MAX_ATTACHMENT_BYTES`).
   - Fetch remote workspace listing via `client.listWorkspaceTree(rootFolderId)` and filter keys to `isSyncedPath(path)`.
   - Detect remote case-clashes via `caseClashes(Object.keys(remoteFiles))` and omit clashed paths from `planSync` (reporting them in `res.caseClashes`).
3. **Synthesize 3-way `ShaMap` views for `planSync(baseView, localView, remoteView)`:**
   - For every path `p` in `state.files`:
     - `baseView[p] = entry.localSha`
     - If `remoteFiles.has(p)`: `remoteView[p] = driveRemoteSignature(remoteMeta) === entry.remoteSig ? entry.localSha : "remote:" + driveRemoteSignature(remoteMeta)`
   - For every path `p` in `remoteFiles` NOT in `state.files`:
     - `remoteView[p] = "remote:" + driveRemoteSignature(remoteMeta)`
   - `localView` is the local `ShaMap` (minus case clashes).
4. **Mass-delete guard:**
   - Identical to GitHub `runSync`: count `remotePageCount` and `deletingPages` (`action === "delete-remote" && isPagePath(item.path)`, sorted without `.md`).
   - If `!allowMassDelete && deletingPages.length >= MASS_DELETE_MIN && deletingPages.length * 2 > remotePageCount`, return `{ ok: false, error: "mass-delete", message: ..., deletingPages, uploadingCount }` without touching any local or remote file.
5. **Execute plan safely (zero data loss):**
   - **`upload`:**
     - Read local bytes/text; if `remoteFiles.has(path)`, call `client.updateFileChecked({ fileId, mimeType, content, expectedVersion: remoteMeta.version ?? "1" })`. If `DriveConflictError` is thrown (another device updated Drive mid-sync), record `path` in `skipped` and do NOT overwrite or advance its base state!
     - If new on Drive, call `client.ensureFolderPath(rootFolderId, parentDir, listing.folders)` and `client.uploadFile({ name, mimeType, content, parentId })`.
     - Update `nextFiles[path]` and `changedBases[path]` (text files only) and push `path` to `uploaded`.
   - **`download`:**
     - Download bytes via `client.downloadBytes(remoteMeta.id)`.
     - Re-verify local file SHA hasn't changed while downloading; if it changed locally, push `path` to `skipped` and leave local file untouched!
     - Otherwise write locally (`writeBytes` for binary, `writeText` for text), update `nextFiles[path]` & `changedBases[path]`, push `path` to `downloaded`.
   - **`delete-remote`:**
     - Call `client.trashFile(remoteMeta.id)`, delete `nextFiles[path]`, set `changedBases[path] = null`.
   - **`delete-local`:**
     - Re-verify local SHA matches `entry.localSha` (skip if user edited it mid-sync); otherwise `fs.remove(path)`, delete `nextFiles[path]`, set `changedBases[path] = null`, push `path` to `deletedLocal`.
   - **`merge`:**
     - For binary files: cannot 3-way merge text → report as `{ path, kind: "merge", remoteSha: driveRemoteSignature(remoteMeta), remoteText: "" }` in `conflicts` (leaving local untouched).
     - For text files: read `baseText = await store.readBase(path)`, local text, and downloaded remote text. Run `merge(baseText ?? "", localText, remoteText)`:
       - If merged string is non-null: write merged locally (after re-checking local SHA), upload merged via `updateFileChecked` (if `DriveConflictError`, push to `skipped`), update `nextFiles[path]` & `changedBases[path]`, push to `merged`.
       - If `null` (conflict): push `{ path, kind: "merge", remoteSha: driveRemoteSignature(remoteMeta), remoteText }` to `conflicts` without overwriting local.
   - **`conflict-add-add` / `conflict-edit-delete` / `conflict-delete-edit`:**
     - Download remote text (for text files) and push `{ path, kind: "add-add" | "merge", remoteSha, remoteText }` to `conflicts` without overwriting local (never lose notes!).
6. **Commit state:** `await store.commit(nextState, changedBases)` and return `{ ok: true, commit: null, message: null, uploaded, downloaded, deletedLocal, merged, conflicts, skipped, caseClashes }`.
7. **Error mapping:** Catch auth/network/rate-limit errors cleanly (mapping HTTP 401 → `"auth"`, 429 → `"rate-limited"`, `TypeError`/network → `"offline"`, other → `"other"`), never leaking tokens.

### 3. Drive Page History (`createDriveHistorySource`)
- `listRevisions(repoPath, limit = 30)`:
  - Resolves `fileId` via `getFileId(repoPath)` (or falls back to `listWorkspaceTree(rootFolderId)`). If not found, returns `[]`.
  - Calls `client.listFileRevisions(fileId)`, reverses to newest-first, caps to `limit`, and maps each `DriveRevisionMeta` to `PageRevision`:
    - `id: rev.id`, `shortId: rev.id.slice(0, 7)`, `date: rev.modifiedTime`, `message: "Saved on Google Drive"`, `author: rev.lastModifyingUser?.displayName || rev.lastModifyingUser?.emailAddress || ""`.
- `readRevision(repoPath, revisionId)`:
  - Resolves `fileId` and returns `await client.downloadRevisionText(fileId, revisionId)` (or `null` if file not found).

## Screenshots
None (pure core sync engine — UI comes in Task 061).

## Tests
- `tests/gdrive-sync.test.ts`. Make it pass. Don't edit it.
- All existing Vitest, TypeScript, and Cargo tests must still pass.

## Out of scope
- Native OAuth loopback server & Welcome/Settings UI wiring (Task 061).
- Real Google Cloud credentials.

## Done when
- [x] `src/core/gdrive-sync.ts` implements `FileDriveSyncStore`, `runDriveSync`, and `createDriveHistorySource`.
- [x] All sync scenarios tested: first upload, download, 3-way clean merge, conflict preservation, optimistic `DriveConflictError` skip, local delete, remote delete, binary `.assets/` sync, mass-delete guard, and Drive page history.
- [x] `npm test`, `npm run typecheck`, `npm run build`, and `npm run test:rust` pass.
- [x] Pull request opened with the description from `AGENTS.md`.
